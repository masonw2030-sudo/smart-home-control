"""End-to-end browser checks with a loopback Home Assistant controller."""
import json, os, sys, tempfile, threading
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from playwright.sync_api import sync_playwright
from websockets.sync.server import serve
import server

def check_planner_keyboard(page):
    # Use the offline plan so these edits cannot affect the dashboard fixture.
    page.goto((Path(__file__).resolve().parents[1]/'index.html').as_uri())
    page.wait_for_selector('#floors .entry')
    for name in ('Study','Hall'):
        page.click('#addRoom')
        page.fill('#name',name)
        page.click('#actions .primary')
    page.click('#addFloor')
    page.click('#actions .primary')

    def activate(selector,key):
        control=page.locator(selector)
        control.press(key)
        assert control.evaluate('el => el === document.activeElement'), (width,selector)

    for width in (1360,375):
        page.set_viewport_size({'width':width,'height':812})
        activate('#stack','Enter')
        assert page.get_attribute('#stack','aria-pressed')=='true'
        assert page.get_attribute('[data-mode=orbit]','aria-pressed')=='true'
        activate('#floors .entry:last-child button:first-child','Space')
        assert page.locator('#floors [aria-current=true]').all_text_contents()==['Ground floor']
        assert page.get_attribute('#single','aria-pressed')=='true'
        assert page.get_attribute('#stack','aria-pressed')=='false'
        for name in ('Study','Hall'):
            activate(f'#rooms button:has-text("{name}")','Enter')
            assert page.locator('#rooms [aria-current=true]').count()==1
            assert page.locator('#rooms [aria-current=true]').inner_text().startswith(name)
            assert page.locator('[data-mode][aria-pressed=true]').count()==1
            assert page.get_attribute('[data-mode=select]','aria-pressed')=='true'
        page.keyboard.press('Escape')
        assert page.locator('#rooms [aria-current=true]').count()==0
        assert page.locator('#rooms button:focus').inner_text().startswith('Hall')
        activate('#floors .entry:first-child button:first-child','Enter')
        assert page.locator('#rooms .entry').count()==0
    page.set_viewport_size({'width':1360,'height':900})

commands=[]
def controller(ws):
    def send(**msg):ws.send(json.dumps(msg))
    send(type='auth_required')
    assert json.loads(ws.recv())['access_token']=='test-controller'
    send(type='auth_ok')
    lamp={'entity_id':'light.desk','state':'off','attributes':{'friendly_name':'Reading light','brightness':150}}
    power={'entity_id':'sensor.power','state':'320','attributes':{'friendly_name':'Meter','unit_of_measurement':'W'}}
    players=[{'entity_id':'media_player.'+x,'state':'idle','attributes':{'friendly_name':x,'device_class':'speaker','symbol':'speaker',
              'supported_features':524288+4+16384+2048,'volume_level':.34,'source_list':['HDMI 1','Video app']}} for x in ['Den','Hall']]
    for raw in ws:
        req=json.loads(raw);kind=req['type'];result=None
        if kind=='ping':
            send(type='pong',id=req['id']);continue
        if kind=='get_states':result=[lamp,power,*players]
        if kind=='config/entity_registry/list_for_display':result={'entities':[{'ei':'light.desk','di':'one','pl':'matter'}]}
        if kind=='config/device_registry/list':result=[{'id':'one','manufacturer':'Test lights','model':'LED'}]
        if kind=='call_service':
            commands.append(req['service'])
            if req['service']=='turn_on':lamp['state']='on'
            if req['service']=='turn_off':lamp['state']='off'
        send(type='result',id=req['id'],result=result,success=True)

with tempfile.TemporaryDirectory() as tmp,server.create_server(Path(tmp),0) as app,serve(controller,'127.0.0.1',0) as hub,sync_playwright() as play:
    for svc in [app,hub]:threading.Thread(target=svc.serve_forever,daemon=True).start()
    engine=os.getenv('FORMA_ENGINE','chromium')
    browser=getattr(play,engine).launch()
    page=browser.new_page(viewport={'width':1360,'height':900})
    page.set_default_timeout(12000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('dialog',lambda d:d.accept())
    click=page.click
    def screen(name):
        Path('previews').mkdir(exist_ok=True)
        page.wait_for_timeout(350)
        page.screenshot(animations='disabled',path='previews/'+name+'.png',full_page=True)
    def section(title):click('#homeViews button:text-is("'+title+'")')
    try:
        check_planner_keyboard(page)
        page.goto(f'http://localhost:{app.server_port}/')
        page.wait_for_selector('#guest')
        assert page.evaluate('getComputedStyle(document.getElementById("guest")).fontSize')=='13px'
        screen('signin23')
        click('#switch');page.fill('#username','dashboard');page.fill('#password','temporary-test-login');click('#signin .primary')
        click('[data-tab=overview]');screen('home-empty')
        click('#homeBody button:text-is("Add device")');click('dialog .manual')
        page.fill('#url',f'http://127.0.0.1:{hub.socket.getsockname()[1]}')
        page.fill('#token','test-controller');page.uncheck('#monitor');click('#actions .primary')
        page.wait_for_selector('#cards article')
        click('#cards article:first-child .card-top button')
        click('[data-tab=overview]')
        page.wait_for_selector('.h-device:has-text("Reading light")')
        click('button:text-is("Edit dashboard")')
        click('#homeBody .h-chips button:text-is("Power now")')
        click('[data-widget=favourites] button:text-is("Full width")')
        click('#homeBody button:text-is("Done")');screen('home')
        section('Network');page.wait_for_selector('.h-branch:has-text("Test lights")');screen('network')
        click('#homeBody button:text-is("Matter")');page.wait_for_selector('#matterDevices .h-device');click('#close')
        section('Insights');click('#homeBody button:text-is("Track reading")');page.select_option('#trackChoice','sensor.power');click('#actions .primary')
        page.evaluate("""() => {const d=byId.get('sensor.power'); d.state='640';formaHome.update()}""")
        click('#homeViews button:text-is("Insights")')
        page.wait_for_selector('.h-chart canvas');click('#homeBody button:text-is("Monthly")');screen('energy')
        # A new controller may expose an identical entity ID. Keep both charts selectable.
        page.evaluate('''() => {
          const d=byId.get('sensor.power');
          d.source='second';
          sources.set('second',{provider:'Second hub',items:[d]});
        }''')
        click('#homeBody button:text-is("Track reading")');page.select_option('#trackChoice','sensor.power');click('#actions .primary')
        assert page.input_value('#meterChoice')=='1'
        page.select_option('#meterChoice','0')
        assert 'Paused' in page.locator('#homeBody').inner_text()
        page.evaluate("() => {byId.get('sensor.power').source='ha';sources.delete('second')}")
        section('Routines');click('#homeBody button:text-is("New scene")')
        page.fill('#ruleName','Evening');page.select_option('#steps select:first-child','light.desk')
        page.select_option('#steps select:nth-child(2)','turn_on');click('#actions .primary')
        click('button:text-is("Run now")');page.wait_for_selector('#toast:has-text("1 of 1")')
        assert commands==['turn_on']
        click('#homeBody button:text-is("New automation")')
        page.fill('#ruleName','High draw');page.select_option('#triggerKind','state')
        page.select_option('#whenRule .h-stack > label select','sensor.power')
        page.select_option('#whenRule .h-stack .row select','above')
        page.fill('#whenRule .h-stack input','800')
        page.select_option('#steps select:first-child','light.desk');page.select_option('#steps select:nth-child(2)','turn_off')
        screen('routine');click('#actions .primary');click('button:text-is("Enable")')
        page.evaluate("""() => {byId.get('sensor.power').state='900';formaHome.update();formaHome.update()}""")
        page.wait_for_selector('#toast:has-text("High draw")')
        assert commands==['turn_on','turn_off'],commands
        # Preview, including a refresh and a monitor-only connection, must
        # never dispatch services. Editing an active rule also disarms it.
        def routine(name,action):
            page.locator('#homeBody .h-rule').filter(has_text=name).get_by_role('button',name=action,exact=True).click()
        def preview(text):
            page.wait_for_selector('#routinePreview')
            assert text in page.inner_text('#routinePreview'),page.inner_text('#routinePreview')
        routine('Evening','Preview')
        preview('Ready')
        page.evaluate("sources.get('ha').monitor=true")
        click('#actions button:text-is("Refresh preview")')
        preview('Controls are read-only')
        click('#close')
        routine('Evening','Run now')
        page.wait_for_selector('#toast:has-text("0 of 1")')
        page.evaluate("sources.get('ha').monitor=false")
        routine('High draw','Edit')
        assert page.input_value('#ruleHold')=='0'
        page.select_option('#ruleHold','10')
        click('#actions .primary')
        routine('High draw','Enable')
        # Deliver an entire sequence inside a single 150 ms repaint batch.
        # The false sample at 9s must invalidate the first pending crossing.
        page.evaluate("""() => {
          const RealDate=Date;
          let t=Date.now();
          const send=value=>socket.onmessage({data:JSON.stringify({type:'event',event:{data:{
            entity_id:'sensor.power',new_state:{entity_id:'sensor.power',state:value,attributes:{friendly_name:'Meter',unit_of_measurement:'W'}}
          }}})});
          try {
            window.Date=class extends RealDate{
              constructor(...args){super(...(args.length?args:[t]))}
              static now(){return t}
            };
            send('400');formaHome.update();send('900');formaHome.update();
            for(let i=0;i<9;i++){t+=1000;formaHome.update()}
            send('600');send('950');formaHome.update();
            t+=2000;formaHome.update();
          } finally { window.Date=RealDate }
        }""")
        routine('High draw','Pause')
        routine('High draw','Preview')
        preview('10 seconds')
        click('#close')
        click('#homeBody button:text-is("New automation")')
        page.fill('#ruleName','Work mornings')
        page.fill('#whenRule input[type=time]','07:30')
        page.select_option('#steps select:first-child','light.desk')
        page.select_option('#ruleCondition','light.desk')
        page.fill('#guardRule input','on')
        click('#whenRule button:text-is("Weekends")')
        for day in ('Saturday','Sunday'):
            page.locator('#ruleDays [aria-label="'+day+'"]').press('Space')
        click('#actions .primary')
        page.wait_for_selector('#error:has-text("repeat day")')
        click('#whenRule button:text-is("Weekdays")')
        assert page.locator('#ruleDays [aria-pressed=true]').count()==5
        page.set_viewport_size({'width':375,'height':812})
        assert page.locator('dialog').evaluate('el=>el.scrollWidth<=el.clientWidth')
        screen('routine-days')
        click('#actions .primary')
        routine('Work mornings','Preview')
        preview('Weekdays at 07:30')
        preview('Condition not met')
        preview('Next scheduled time')
        screen('routine-preview')
        click('#close')
        routine('Work mornings','Edit')
        assert page.locator('#ruleDays [aria-pressed=true]').count()==5
        click('#close')
        # Another schedule requests the opposite action on Mondays only.
        click('#homeBody button:text-is("New automation")')
        page.fill('#ruleName','Monday shutdown')
        page.fill('#whenRule input[type=time]','07:30')
        click('#whenRule button:text-is("Weekdays")')
        for day in ('Tuesday','Wednesday','Thursday','Friday'):
            page.locator('#ruleDays [aria-label="'+day+'"]').click()
        page.select_option('#steps select:first-child','light.desk')
        page.select_option('#steps select:nth-child(2)','turn_off')
        click('#actions .primary')
        routine('Work mornings','Preview')
        # The theme uppercases h2 via CSS. Match the visible heading independently of casing.
        page.wait_for_selector('#routinePreview h2:has-text("Schedule conflicts")')
        preview('Monday shutdown · Mon at 07:30')
        assert page.locator('dialog').evaluate('el=>el.scrollWidth<=el.clientWidth')
        click('#close')
        page.set_viewport_size({'width':1360,'height':900})
        assert commands==['turn_on','turn_off'],commands
        section('Media');page.locator('#homeBody button:text-is("Group")').first.click()
        page.check('#groupMembers input');click('#actions .primary');page.wait_for_selector('dialog',state='hidden')
        assert commands[-1]=='join'
        page.locator('#homeBody button:text-is("Video app")').first.click()
        page.wait_for_timeout(400);assert commands[-1]=='select_source'
        section('Security');screen('security23')
        page.select_option('#visitorAccess','monitor')
        page.evaluate("() => formaHome.render()")
        assert page.input_value('#visitorAccess')=='monitor'
        click('button:text-is("Save guest access")')
        page.wait_for_selector('#toast:has-text("Guest access saved")')
        page.set_viewport_size({'width':375,'height':812})
        for name in ['Security','Network','Media','Insights','Routines','Overview']:
            section(name)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),name
        assert page.evaluate('Array.from(document.querySelectorAll("#homeViews button")).every(b=>b.getBoundingClientRect().right<=innerWidth)')
        page.wait_for_selector('#toast',state='hidden')
        screen('home-mobile')
        page.wait_for_selector('text=Saved on device',state='attached')
        page.reload();click('[data-tab=overview]');section('Routines')
        page.wait_for_selector('text=Evening');page.wait_for_selector('button:text-is("Enable")')
        page.wait_for_selector('.h-rule:has-text("Weekdays at 07:30")')
        page.wait_for_selector('.h-rule:has-text("for 10 seconds")')
        assert page.locator('#homeBody button:text-is("Pause")').count()==0
        routine('Work mornings','Preview')
        preview('Condition device unavailable')
        preview('Reconnect the original device')
        click('#close')
        assert not errors,errors
    finally:
        print('Browser errors',errors)
        browser.close();app.shutdown();hub.shutdown();app.db.close()
