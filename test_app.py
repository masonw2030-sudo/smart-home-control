"""End-to-end checks using only a loopback WebSocket and temporary browser profile."""
import json
import os
from pathlib import Path
import threading
import time
from playwright.sync_api import sync_playwright, Error
from websockets.sync.server import serve
import tempfile
from server import create_server
from bridges import Source
from vendor import Vendor
from test_connections import samsung_fixture
import io
import wave


def wait_for_command(page):
    page.evaluate("""() => new Promise((done,fail)=>{
        let attempts=0;
        function check(){
          if(!busy.size)done();
          else if(attempts++>250)fail(Error('Command timed out'));
          else setTimeout(check,20)
        }
        check()
    })""")


def silent_audio():
    data=io.BytesIO()
    with wave.open(data,'wb') as f:
        f.setparams((1,2,8000,0,'NONE',''))
        f.writeframes(bytes(160000))
    return data.getvalue()
from unittest.mock import patch


CHECK_PANELS = """() => {
  const mock={items:[],provider:'Home Assistant',name:'Browser fixture',monitor:false};
  sources.set('ha',mock);
  let count=0;
  for(const p of typeLibrary.values()){
    let kind=p.domains[0];
    if(p.face==='utility')kind=p.focus.split(' ')[0];
    const d={entity_id:kind+'.sample',state:'on',source:'ha',attributes:{friendly_name:p.title,device_class:'blind',
      supported_features:16777215,source_list:['TV','HDMI'],source:'TV',sound_mode_list:['Music','Movie'],volume_level:0.26,
      brightness:124,supported_color_modes:['rgb','color_temp'],rgb_color:[40,80,100],effect_list:['Normal','Glow'],
      current_temperature:23,temperature:22,min_temp:15,max_temp:32,hvac_modes:['heat','cool','auto'],fan_modes:['auto'],
      preset_modes:['sleep','breeze','normal'],percentage:43,humidity:56,min_humidity:25,max_humidity:80,current_humidity:53,
      current_position:50,options:['Test','Weekend'],min:0,max:100,step:1,readings:[['Stage','Active']],actions:[]}};
    if(kind==='sensor'||kind==='number')d.state='42';
    if(kind==='timer')d.state='idle';
    if(kind==='vacuum')d.state='cleaning';
    if(!fitsType(d,p)||!Object.hasOwn(paths,p.icon))throw Error('Missing configuration for '+p.key);
    mock.items=[d];prefs[d.entity_id]={deviceType:p.key};combine();showPanel(d);
    if(!$('panelMain')||!$('panelMain').textContent.includes(p.title)||!document.querySelector('.panel-body').children.length)
      throw Error('Empty panel for '+p.key);
    if(document.querySelector('.physical [data-key="ok"]') && kind!=='remote')throw Error('Unbound direction key');
    if(p.face==='lighting'){
      mock.monitor=true;refreshPanel(true);
      if($('panelMain').querySelector('.panel-presets,.toggle'))throw Error('Monitor can send');
      mock.monitor=false;
    }
    count++;
    dialog.close();delete prefs[d.entity_id];
  }
  sources.delete('ha');combine();
  if(count!==typeLibrary.size)throw Error('Missing controls');
}"""


BLUETOOTH = """() => {
  const sensor = window.testSensor = new EventTarget();
  let charge = 85;
  sensor.id = "bluetooth-test-only";
  sensor.name = "Outdoor sensor";
  sensor.gatt = {
    connected:false,
    async connect(){this.connected=true;return this},
    disconnect(){this.connected=false;sensor.dispatchEvent(new Event('gattserverdisconnected'))},
    async getPrimaryService(service){
      if(![0x181a,0x180f].includes(service))throw Error('Unpermitted service');
      return {
        async getCharacteristic(uuid){
          if(![0x2a19,0x2a6e,0x2a6f].includes(uuid))throw Error("Missing characteristic");
          return {properties:{read:true}, async readValue(){
            const data=new DataView(new ArrayBuffer(uuid===0x2a19?1:2));
            if(uuid===0x2a19)data.setUint8(0,--charge);
            else if(uuid===0x2a6e)data.setInt16(0,-125,true);
            else if(uuid===0x2a6f)data.setUint16(0,4515,true);
            else throw Error('Unexpected characteristic');
            return data;
          }};
        }
      };
    }
  };
  Object.defineProperty(navigator,'bluetooth',{configurable:true,value:{
    async requestDevice(options){
      if(!options.acceptAllDevices || options.optionalServices.length!==3)throw Error('Missing device discovery');
      return sensor;
    }
  }});
}"""


def check_room_position(browser):
    # A separate offline context keeps the existing plan and guest tests independent.
    page = browser.new_page(viewport={"width": 375, "height": 812})
    page.set_default_timeout(9000)
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    click = page.click
    try:
        page.goto(Path("index.html").resolve().as_uri())
        page.wait_for_selector("#floors .entry")
        for name in ["Study", "Hall"]:
            click("#addRoom")
            page.fill("#name", name)
            page.select_option("#finish", "Boards")
            click("#actions .primary")
            page.wait_for_selector("dialog", state="hidden")
        click("#addFloor")
        page.check("#copyRooms")
        click("#actions .primary")
        click("#floors .entry:last-child button:first-child")
        click("#rooms .entry:first-child button:first-child")
        saved = 'localStorage.getItem("forma.plan.v1")'
        before = page.evaluate(saved)
        history = page.evaluate("historyBack.length")
        assert before and len(json.loads(before)["floors"]) == 2

        click("#positionRoom")
        assert page.evaluate("document.activeElement.dataset.move") == "up"
        assert page.is_disabled("#actions .primary")
        assert page.input_value("#positionStep") == "5"
        page.keyboard.press("ArrowRight")
        assert "Overlaps Hall" in page.inner_text("#positionHint")
        assert page.is_disabled("#actions .primary")
        assert page.locator("#positionPlan rect.blocked").count() == 1
        assert page.locator("#positionPlan").evaluate("el => getComputedStyle(el).backgroundColor") == "rgb(27, 24, 21)"
        assert page.locator("#positionHint").evaluate("el => getComputedStyle(el).color") == "rgb(255, 154, 165)"
        assert page.evaluate(saved) == before
        if os.getenv("FORMA_SCREENSHOTS"):
            page.screenshot(animations="disabled", path="previews/room-position-mobile.png")
        click('#actions button:text-is("Cancel")')
        page.wait_for_selector("#positionRoom:focus")
        assert page.evaluate(saved) == before
        assert page.evaluate("JSON.stringify(home)") == before

        click("#positionRoom")
        page.keyboard.press("ArrowUp")
        page.keyboard.press("Escape")
        page.wait_for_selector("dialog", state="hidden")
        assert page.evaluate(saved) == before
        assert page.evaluate("historyBack.length") == history

        click("#positionRoom")
        # The step picker owns its keyboard navigation. No movement while changing it.
        page.focus("#positionStep")
        page.keyboard.press("ArrowUp")
        assert page.is_disabled("#actions .primary")
        page.select_option("#positionStep", "1")
        click('[data-move="left"]')
        click('[aria-label="Reset position"]')
        assert page.is_disabled("#actions .primary")
        click('[data-move="left"]')
        page.select_option("#positionStep", "10")
        page.press('[data-move="up"]', "ArrowUp")
        assert page.evaluate(saved) == before
        assert page.evaluate("JSON.stringify(home)") == before
        for width in (320, 375, 1280):
            page.set_viewport_size({"width": width, "height": 800})
            assert page.locator("dialog").evaluate("d => d.scrollWidth <= d.clientWidth")
        if os.getenv("FORMA_SCREENSHOTS"):
            page.screenshot(animations="disabled", path="previews/room-position.png")
        click("#actions .primary")
        page.wait_for_selector("#positionRoom:focus")
        expected = json.loads(before)
        expected["floors"][0]["rooms"][0].update(x=-0.1, y=-1)
        assert json.loads(page.evaluate(saved)) == expected
        assert page.evaluate("historyBack.length") == history + 1
        click("#undo")
        assert page.evaluate(saved) == before
        click("#redo")
        assert json.loads(page.evaluate(saved)) == expected
        page.reload()
        page.wait_for_selector("#floors .entry")
        assert page.evaluate("home") == expected
        assert not errors, errors
    finally:
        page.close()


def exercise():
    commands = []
    errors = []

    def handler(ws):
        def send(**msg):
            ws.send(json.dumps(msg))

        send(type="auth_required")
        assert json.loads(ws.recv()) == {"type": "auth", "access_token": "test-only"}
        send(type="auth_ok")
        light = dict(entity_id="light.test", state="off", attributes={"brightness": 127})
        sensors = [dict(entity_id=f"sensor.reading_{n}",state=str(n),attributes={}) for n in range(2000)]
        sensors[-2]=dict(entity_id="cover.screen",state="open",attributes={"device_class":"blind","supported_features":15,"current_position":75})
        sensors[-3]=dict(entity_id="vacuum.cleaner",state="cleaning",attributes={"supported_features":28})
        sensors[-4]=dict(entity_id="media_player.tv",state="on",attributes={"source":"HDMI 1","source_list":["HDMI 1","HDMI 2"],"supported_features":2048})
        first_snapshot = True
        for message in ws:
            request = json.loads(message)
            result = None
            if request["type"] == "ping":
                send(type="pong", id=request["id"])
                continue
            if request["type"] == "get_states":
                if first_snapshot:
                    # A real-time update arriving before the older snapshot must win.
                    send(type="event",id=1,event={"data":{"entity_id":"sensor.test","old_state":None,
                         "new_state":dict(entity_id="sensor.test",state="42",attributes={})}})
                    first_snapshot=False
                result = [light, dict(entity_id="sensor.test", state="3", attributes={}),*sensors]
            if request["type"] == "call_service":
                commands.append(request)
                light["state"] = "on"
            send(type="result", id=request["id"], success=True, result=result)

    with serve(handler, "127.0.0.1", 0) as server, sync_playwright() as p:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        engine = os.getenv("FORMA_ENGINE", "chromium")
        browser = getattr(p, engine).launch(
            executable_path=os.getenv("CHROMIUM") if engine == "chromium" else None
        )
        check_room_position(browser)
        context = browser.new_context(viewport={"width": 1340, "height": 820})
        page = context.new_page()
        page.on("pageerror", lambda exc: (errors.append(str(exc)),print("UI error",exc)))
        page.on("dialog", lambda dialog: dialog.accept())
        page.set_default_timeout(9000)
        page.goto(Path("index.html").resolve().as_uri())
        page.wait_for_selector("#floors .entry")
        click = page.click

        def capture(name):
            if os.getenv("FORMA_SCREENSHOTS"):
                page.screenshot(animations="disabled", path=f"previews/{name}.png", full_page=not page.locator("dialog[open]").count())

        def check_surface(selector, sizes):
            for width, height, screenshot in sizes:
                page.set_viewport_size({"width": width, "height": height})
                problems = page.locator(selector).evaluate("""root => {
                    const visible = [...root.querySelectorAll('button, input, select, summary')]
                        .filter(el => el.getClientRects().length);
                    const invalid = visible.filter(el => {
                        const r = el.getBoundingClientRect();
                        return r.left < 0 || r.right > innerWidth || r.width < 44 || r.height < 44;
                    }).map(el => el.outerHTML.slice(0, 100));
                    if (root.scrollWidth > root.clientWidth) invalid.push("content overflow");
                    if (document.documentElement.scrollWidth > innerWidth) invalid.push("page overflow");
                    if (getComputedStyle(root).colorScheme !== "dark") invalid.push("missing dark surface");
                    return invalid;
                }""")
                assert not problems, (selector, width, problems)
                if screenshot:
                    capture(screenshot)

        capture("empty")
        assert page.locator("#rooms .entry").count() == 0
        click("#top")
        page.mouse.move(670, 330)
        page.mouse.down()
        page.mouse.move(860, 485, steps=6)
        page.mouse.up()
        page.fill("#name", "Studio")
        page.select_option("#finish", "Boards")
        click("#palette [title=Sand]")
        click("#actions .primary")
        click("#addRoom")
        page.fill("#name", "Hall")
        page.select_option("#finish", "Tiles")
        page.fill("#x", "-1")
        click("#actions .primary")
        assert "overlap" in page.inner_text("#error")
        page.fill("#x", "2")
        click("#actions .primary")
        click("#addFloor")
        page.check("#copyRooms")
        click("#actions .primary")
        assert page.locator("#rooms .entry").count() == 2
        click("#undo")
        click("#addFloor")
        click("#actions .primary")
        click("#addRoom")
        page.fill("#name", "Loft")
        click("#actions .primary")
        click("#undo")
        assert page.locator("#rooms .entry").count() == 0
        click("#redo")
        click("#custom")
        page.fill("#houseName", "Garden house")
        page.select_option("#gap", "2")
        page.select_option("#spacing", ".1")
        page.select_option("#walls", "Glass")
        click("#accents [title=Teal]")
        capture("preferences")
        click("#actions .primary")
        click("#gridToggle")
        page.reload()
        page.wait_for_selector("#floors .entry")
        assert not page.is_visible('body.booting')
        assert page.locator("#floors .entry").count() == 2
        assert page.inner_text("#homeTitle") == "Garden house"
        assert page.get_attribute("#gridToggle", "aria-pressed") == "false"
        click("#gridToggle")
        click("#stack")
        capture("levels")
        page.mouse.move(650, 340)
        page.mouse.down()
        page.mouse.move(840, 430, steps=5)
        page.mouse.up()
        click("#single")
        click("#floors .entry:last-child button:first-child")
        click("#rooms .entry:first-child button:first-child")
        assert page.locator("#rooms .entry.active").evaluate("""entry => {
            const small = entry.querySelector("button:first-child small");
            return getComputedStyle(small).color === "rgb(37, 25, 15)" &&
                getComputedStyle(entry).backgroundColor === "rgb(237, 201, 156)";
        }""")
        click("#custom")
        click("#accents [title=Blue]")
        page.select_option("#walls", "Full")
        click("#actions .primary")
        click("#reset")
        assert page.locator("aside .entry.active").first.evaluate(
            "el => getComputedStyle(el).backgroundColor === 'rgb(237, 201, 156)' && getComputedStyle(el).color === 'rgb(37, 25, 15)'")
        assert page.locator("#rooms .entry.active small").evaluate(
            "el => getComputedStyle(el).color === 'rgb(37, 25, 15)'")
        assert page.locator("#toast").evaluate(
            "el => getComputedStyle(el).backgroundColor === 'rgb(237, 201, 156)' && getComputedStyle(el).color === 'rgb(37, 25, 15)'")
        assert page.locator("nav button.active").evaluate(
            "el => getComputedStyle(el).backgroundColor === 'rgb(237, 201, 156)'")
        assert page.locator("#connect").evaluate(
            "el => getComputedStyle(el).backgroundColor === 'rgb(237, 201, 156)'")
        capture("plan")
        click("#backup")
        with page.expect_download() as export:
            click("#export")
        plan = json.loads(export.value.path().read_text())
        assert len(plan["floors"]) == 2
        assert plan["floors"][0]["rooms"][0]["name"] == "Studio"
        assert plan["view"]["snap"] == 0.1
        assert plan["floors"][0]["rooms"][0]["finish"] == "Boards"
        plan["floors"][0]["rooms"][0]["name"] = "Renamed"
        page.set_input_files("#file", {"name": "layout.json", "mimeType": "application/json",
                                      "buffer": json.dumps(plan).encode()})
        page.wait_for_selector("#rooms button:has-text('Renamed')")
        click("#undo")
        page.wait_for_selector("#rooms button:has-text('Studio')")
        click("#connect")
        click("dialog .manual")
        page.fill("#url", "http://127.0.0.1:"+str(server.socket.getsockname()[1]))
        page.fill("#token", "test-only")
        assert page.is_checked("#monitor")
        page.uncheck("#monitor")
        click("#actions .primary")
        page.wait_for_selector("#cards article")
        page.wait_for_selector('#reviewCount')
        assert page.locator('#reviewList .choice').count()==32
        page.fill('#reviewSearch','reading_1999')
        click('#reviewList .choice')
        click('#identityOptions [data-type=sensor]')
        page.wait_for_selector('#reviewCount')
        click('#actions button:text-is("Done")')
        assert len(commands) == 0
        assert page.locator("#cards article").count() == 60
        assert "2002" in page.inner_text("#count")
        assert "42" in page.locator("#cards article").nth(1).inner_text()
        start = page.evaluate("performance.now()")
        page.fill("#search", "reading_1999")
        page.wait_for_selector("#cards article:has-text('reading_1999')")
        assert page.locator("#cards article").count() == 1
        print("Filter 2002, Playwright and browser elapsed ms:",round(page.evaluate("performance.now()")-start))
        page.fill("#search", "")
        page.locator("#cards article select").first.select_option(index=1)
        click("#cards button:text-is(\"Turn on\")")
        page.wait_for_selector("#cards button:text-is(\"Turn off\")")
        assert commands[0]["service_data"] == {"entity_id": "light.test"}
        page.locator('#cards input[type=range]').press("ArrowRight")
        page.wait_for_function("() => !document.querySelector('input[type=range]').disabled")
        assert commands[-1]["service_data"]["brightness_pct"] == 51
        assert "test-only" not in page.evaluate("JSON.stringify(localStorage)")
        for query,label,service in [('cover.screen','Close','close_cover'),('vacuum.cleaner','Dock','return_to_base')]:
            page.fill('#search',query)
            click('#cards button:text-is("'+label+'")')
            wait_for_command(page)
            assert commands[-1]["service"]==service
        page.fill('#search','media_player.tv')
        page.select_option('#cards .control-option select','HDMI 2')
        click('#cards .control-option button')
        wait_for_command(page)
        assert commands[-1]["service_data"]=={"source":"HDMI 2","entity_id":"media_player.tv"}
        click('[data-tab="plan"]')
        page.wait_for_selector("#selection article")
        assert page.locator("#selection article strong").inner_text() == "light.test"
        click('[data-tab="devices"]')
        page.fill("#search", "sensor.test")
        assert page.locator("#cards article").count() == 1
        click("#cards article button")
        click("#stars")
        page.fill("#search", "")
        assert page.locator("#cards article").count() == 1
        click('[data-tab="activity"]')
        assert "accepted" in page.inner_text("#events")
        click("#connect")
        click("#links .danger")
        assert page.locator("article").count() == 0
        page.set_viewport_size({"width": 375, "height": 800})
        click('[data-tab="plan"]')
        assert page.evaluate("document.body.scrollWidth<=innerWidth")
        capture("mobile")
        assert not errors, errors
        with tempfile.TemporaryDirectory() as temp:
            # One changed file, served from a local release fixture only.
            import updates
            app = create_server(Path(temp), 0, online=True)
            downloads=[]
            def release(host,path,limit):
                files=app.updates.base.copy()
                files['style.css']+=b'\n:root{--test-patch:installed}'
                if host=='api.github.com':
                    metadata=dict(version='2.5.0',engine=updates.ENGINE,source='3'*40,files=updates.describe(files))
                    return json.dumps(dict(tag_name='v2.5.0',body=updates.MARKER+json.dumps(metadata)+updates.END)).encode()
                downloads.append(path)
                return files[path.rsplit('/',1)[1]]
            app.updates.fetch=release
            threading.Thread(target=app.serve_forever, daemon=True).start()
            try:
                page.goto(f"http://localhost:{app.server_port}/")
                page.wait_for_selector('#checkUpdates:has-text("Update available")')
                page.wait_for_selector("#loading",state="detached")
                assert not page.is_visible('body.booting')
                # Real welcome form against the isolated account and release fixture.
                for width, height, shot in [(320, 640, "login-compact"), (375, 800, "mobile-login"),
                                            (768, 1024, "login-tablet"), (1340, 820, "login")]:
                    page.set_viewport_size({"width": width, "height": height})
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
                    assert page.evaluate("""() => [...document.querySelectorAll(
                        '#signin button, #signin .remember-main, #guest, #username, #password'
                    )].filter(el => el.getClientRects().length).every(el => {
                        const r = el.getBoundingClientRect();
                        return r.height >= 44 && r.width >= 44 && r.left >= 0 && r.right <= innerWidth;
                    })"""), width
                    capture(shot)
                assert page.get_attribute("#guest", "aria-describedby") == "guestNote"
                page.focus("#username")
                page.keyboard.press("Tab")
                assert page.evaluate("""() => {
                    const el = document.activeElement, style = getComputedStyle(el);
                    return el.id === 'password' && style.outlineStyle !== 'none' &&
                           parseFloat(style.outlineWidth) >= 2;
                }""")
                click("#reveal")
                assert page.get_attribute("#password", "type") == "text"
                click("#switch")
                assert page.get_attribute("#password", "type") == "password"
                assert page.get_attribute("#password", "autocomplete") == "new-password"
                page.set_viewport_size({"width": 320, "height": 640})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                page.emulate_media(reduced_motion="reduce")
                assert page.locator(".cover .layers").evaluate("el => getComputedStyle(el).animationName === 'none'")
                capture("register-compact")
                click("#switch")
                assert page.get_attribute("#password", "autocomplete") == "current-password"
                click("#checkUpdates")
                page.wait_for_selector("#versionPanel[open]")
                click("#exitUpdate")
                page.wait_for_selector("#versionPanel", state="detached")
                page.emulate_media(reduced_motion="no-preference")
                page.set_viewport_size({"width": 1340, "height": 820})
                # Hold the session response until the real startup screen has painted.
                held=[]
                page.route('**/api/guest',lambda route:held.append(route))
                with page.expect_request('**/api/guest'):
                    click("#guest")
                page.wait_for_selector('body.booting .launch-mark img')
                assert page.is_hidden('#profile')
                page.evaluate("""async() => {
                  const img=document.querySelector('.launch-mark img');
                  await img.decode();
                  for(const animation of document.getAnimations()){
                    animation.pause(); animation.currentTime=680;
                  }
                }""")
                if os.getenv("FORMA_SCREENSHOTS"):
                    page.screenshot(path="previews/launch.png")
                    page.set_viewport_size({"width":375,"height":812})
                    page.screenshot(path="previews/mobile-launch.png")
                    page.set_viewport_size({"width":1340,"height":820})
                # Even at the end of the minimum display time the real session is still pending.
                page.evaluate("() => new Promise(done => setTimeout(done,Math.max(0,700-performance.now())))")
                assert page.is_visible('body.booting #loading') and page.is_hidden('#profile')
                assert len(held)==1
                held.pop().continue_()
                page.unroute('**/api/guest')
                page.wait_for_selector(".providers button")
                page.wait_for_selector('#loading',state='detached')
                print('Boot screen waits for the home session and clears on readiness')
                assert page.inner_text("#profile")=="Guest"
                assert page.context.cookies()==[]
                # Manual selection never creates a device or starts discovery on its own.
                click('.catalogue-start')
                count=page.locator('#typeResults [data-type]').count()
                assert count>=50
                print("Manual profiles",count)
                capture('catalogue')
                page.fill('#findType','washing machine')
                assert page.locator('#typeResults [data-type]').count()==1
                click('#typeResults [data-type=washer]')
                assert page.locator('.target-list button').count()==0
                click('#close')
                assert page.evaluate('!sources.size')
                page.evaluate(CHECK_PANELS)
                # One paired control channel, with no physical network or vendor account.
                import television
                from unittest.mock import Mock
                closed=threading.Event()
                tv=Mock()
                tv.close.side_effect=closed.set
                tv.state.name='OPEN'
                def pair(remote):
                    remote.socket=tv
                with patch.object(television,'certificate',return_value=('dummy','a'*64)), patch.object(television.Remote,'pair',pair):
                    click('.short-type[data-type=tv]')
                    click('dialog button:has-text("Samsung TV over Wi-Fi")')
                    page.fill('#tvIP','192.168.1.86')
                    page.fill('#tvName','Living room')
                    click('#actions .primary')
                    page.wait_for_selector('#tvTarget')
                    click('#actions .primary')
                    click('#identityOptions [data-type=tv]')
                    page.wait_for_selector('.dpad')
                    assert tv.send.call_count==0
                    capture('remote')
                    page.set_viewport_size({"width":375,"height":850})
                    assert page.evaluate("document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth")
                    capture('mobile-remote')
                    click('.dpad [data-key=ok]')
                    wait_for_command(page)
                    assert json.loads(tv.send.call_args.args[0])['params']['DataOfCmd']=='KEY_ENTER'
                    page.evaluate('''() => {
                        for(const key of ['up','down','left','right','ok'])
                          document.querySelector('.dpad [data-key='+key+']').click();
                    }''')
                    wait_for_command(page)
                    page.keyboard.press('ArrowLeft')
                    page.keyboard.press('Enter')
                    wait_for_command(page)
                    assert [json.loads(c.args[0])['params']['DataOfCmd'] for c in tv.send.call_args_list]==[
                        'KEY_ENTER','KEY_UP','KEY_DOWN','KEY_LEFT','KEY_RIGHT','KEY_ENTER','KEY_LEFT','KEY_ENTER']
                    page.set_viewport_size({"width":1340,"height":820})
                    click('#close')
                    click('#connect')
                    click('#links .danger')
                assert closed.wait(2) and tv.close.call_count==1
                network=[dict(provider='route',name='My MacBook Air',label='AirPlay',symbol='speaker',address='192.168.1.7'),
                         dict(provider='wled',name='Bench light',label='Lighting',symbol='light',address='192.168.1.9')]
                from bridges import DeviceError
                with patch('nearby.discover',return_value=network), patch('bridges.identify',side_effect=DeviceError('No supported API recognised.')):
                    click('[data-choice="wifi"]')
                    page.wait_for_selector('#nearby button')
                    assert page.locator('#nearby button').count()==1 and page.inner_text('#nearby')=='Bench light'
                    assert page.locator('#nearby svg,#nearby small').count()==0
                    click('dialog button:text-is("Enter an address")')
                    page.fill('#address','192.168.1.99')
                    click('#actions .primary')
                    page.wait_for_selector('#fields .catalogue-start')
                    assert page.inner_text('#title')=='What is this device?' and page.evaluate('!sources.size')
                    click('#close')
                with patch('nearby.discover',return_value=network), patch.object(Source,'request',return_value={'on':True,'bri':148}):
                    click('[data-choice="wifi"]')
                    click('#nearby button')
                    assert page.is_checked('#monitor')
                    click('#actions .primary')
                    page.wait_for_selector('#identityName:has-text("Bench light")')
                    click('#identityOptions [data-type=strip]')
                    page.wait_for_selector('#devicePanel')
                    click('#close')
                    page.wait_for_selector('#cards article:has-text("Bench light")')
                    click('#cards .edit-device')
                    page.select_option('#deviceProfile','strip')
                    page.fill('#deviceAlias','Study light')
                    click('#glyphs button[value=light]')
                    click('#tints button[value=gold]')
                    click('#actions .primary')
                    page.wait_for_selector('#cards article[data-hue=gold]:has-text("Study light")')
                    click('#cards .open-panel')
                    assert page.evaluate("deviceType(entities[0])")=='strip'
                    assert page.locator('#panelMain .preset-swatch').count()==0
                    click('#close')
                    click('#connect')
                    click('#links .danger')
                # Connect and control an actual relay protocol through the Wi-Fi result.
                relays={'switch:0':{'output':False}}
                writes=[]
                def shelly(path,body=None,**kw):
                    if path=='/rpc/Shelly.GetStatus':
                        return relays
                    assert path=='/rpc/Switch.Set' and kw.get('write')
                    writes.append(body)
                    relays['switch:0']['output']=body['on']
                    return {}
                switch=dict(provider='shelly',name='Hallway',address='192.168.1.85',label='Switch',symbol='switch')
                with patch('nearby.discover',return_value=[switch]),patch.object(Source,'request',side_effect=shelly):
                    click('[data-choice="wifi"]')
                    click('#nearby button')
                    assert not page.locator('#remember').count()
                    page.uncheck('#monitor')
                    click('#actions .primary')
                    page.fill('#identitySearch','lamp')
                    click('#identityOptions [data-type=lamp]')
                    assert not writes and not page.locator('#panelMain input[type=range],#panelMain .preset-swatch').count()
                    click('#panelMain .wide-power')
                    wait_for_command(page)
                    assert writes==[{'id':0,'on':True}]
                    page.wait_for_selector('#panelMain .wide-power.powered')
                    # A second output should wait until the current panel closes.
                    relays['switch:1']={'output':False}
                    page.evaluate('() => pollDirect([...sources.values()][0])')
                    assert page.is_visible('#devicePanel')
                    click('#close')
                    page.wait_for_selector('#identityName:has-text("Switch 2")')
                    click('#actions button:text-is("Not now")')
                    page.evaluate('() => pollDirect([...sources.values()][0])')
                    assert not page.is_visible('#identifyType') and len(writes)==1
                    click('#connect')
                    click('#links .danger')
                    page.wait_for_selector('#cards article',state='detached')
                # Service UUIDs aren't always advertised. Verify a name-filtered
                # picker and a notify-only Bluetooth thermometer without writing to it.
                page.evaluate(BLUETOOTH)
                page.evaluate("""() => {
                  const c=window.notification=new EventTarget();
                  c.properties={notify:true};
                  c.emit=value=>{
                    c.value=new DataView(new ArrayBuffer(2));
                    c.value.setInt16(0,value,true);
                    c.dispatchEvent(new Event('characteristicvaluechanged'));
                  };
                  c.startNotifications=async()=>{setTimeout(()=>c.emit(1925),100);return c};
                  testSensor.gatt.getPrimaryService=async id=>{
                    if(id!==0x181a)throw Error('Missing service');
                    return {async getCharacteristic(uuid){
                      if(uuid!==0x2a6e)throw Error('Not a thermometer');
                      return c;
                    }};
                  };
                  navigator.bluetooth.requestDevice=async options=>{
                    if(options.acceptAllDevices||options.filters[0].namePrefix!=='Out')throw Error('Missing name filter');
                    return testSensor;
                  };
                }""")
                click('[data-choice="bluetooth"]')
                click('.bt-name summary')
                page.fill('#sensorName','Out')
                capture('bluetooth')
                click('.bt-name button')
                page.wait_for_selector('#chosen:has-text("Outdoor sensor")')
                click('#actions .primary')
                click('#identityOptions [data-type=temperature]')
                page.wait_for_selector('#panelMain:has-text("19.25 °C")')
                page.evaluate('notification.emit(2125)')
                page.wait_for_selector('#panelMain:has-text("21.25 °C")')
                click('#close')
                click('#connect')
                click('#links .danger')
                page.wait_for_selector('#cards article',state='detached')
                page.evaluate('notification.emit(2400)')
                assert page.evaluate('!testSensor.gatt.connected && !sources.size')
                print('Passed Wi-Fi relay feedback, delayed identification and live Bluetooth readings')
                appliance={'haId':'123','type':'CoffeeMaker','name':'Coffee machine','brand':'Bosch'}
                appliances={'data':{'homeappliances':[appliance]}}
                with patch.object(Vendor,'request',side_effect=[appliances,appliances,{'data':{'status':[{'key':'BSH.Common.Status.OperationState','value':'Ready'}]}}]):
                    click('.catalogue-start')
                    click('#typeResults [data-type=coffee]')
                    click('dialog button:has-text("Home Connect")')
                    assert page.is_disabled('#monitor')
                    page.fill('#access','fixture-only')
                    click('#actions .primary')
                    page.wait_for_selector('#choice')
                    click('#actions .primary')
                    click('.target-list button')
                    page.wait_for_selector('.cycle-hero.coffee')
                    click('#close')
                    page.wait_for_selector('#cards article:has-text("Coffee machine")')
                    click('#connect')
                    click('#links .danger')
                with patch.object(Vendor,'request',return_value=samsung_fixture()) as vendor:
                    click('[data-choice="accounts"]')
                    capture('accounts')
                    click('[data-provider=smartthings]')
                    click('.tv-setup summary')
                    page.fill('#access','fixture-token')
                    page.uncheck('#monitor')
                    click('#actions .primary')
                    page.wait_for_selector('#cards article:has-text("Washing machine")')
                    assert page.locator('#cards article').count()==8
                    assert 'fixture-token' not in page.evaluate('JSON.stringify(profile.data)')
                    assert page.locator('article:has-text("Oven") .toggle').count()==0
                    assert page.locator('article:has-text("Washing machine") button:has-text("Pause cycle")').count()==1
                    capture('appliances')
                    click('article:has-text("Washing machine") .open-panel')
                    assert 'rinse' in page.inner_text('#panelMain').lower()
                    assert page.locator('#panelMain .remote-key').count()==0
                    stop = page.locator('#panelMain button:text-is("Stop cycle")')
                    page.locator('#panelMain button:text-is("Pause cycle")').hover()
                    assert stop.evaluate("""el => !el.matches(':hover') &&
                        getComputedStyle(el).color === 'rgb(255, 188, 176)' &&
                        getComputedStyle(el).backgroundColor === 'rgb(75, 40, 37)'""")
                    for selector in ('#panelMain .device-alert summary', '#actions .change-type'):
                        assert page.locator(selector).evaluate(
                            "el => getComputedStyle(el).color === 'rgb(237, 201, 156)'")
                    capture('washer')
                    stop.hover()
                    assert stop.evaluate("""el => el.matches(':hover') &&
                        getComputedStyle(el).color === 'rgb(255, 188, 176)' &&
                        getComputedStyle(el).backgroundColor === 'rgb(91, 50, 46)'""")
                    capture('washer-hover')
                    click('#panelMain button:text-is("Pause cycle")')
                    wait_for_command(page)
                    assert vendor.call_args_list[-2].args[1]['commands'][0]['arguments']==['pause']
                    click('#close')
                    click('article:has-text("Living room TV") .open-panel')
                    click('.digits button:text-is("7")')
                    click('.digits button:text-is("2")')
                    click('.enter-channel')
                    wait_for_command(page)
                    assert vendor.call_args_list[-2].args[1]['commands'][0]['arguments']==['72']
                    page.select_option('#panelMain select[aria-label=Input]','HDMI2')
                    click('#panelMain button:text-is("Apply")')
                    wait_for_command(page)
                    assert vendor.call_args_list[-2].args[1]['commands'][0]['arguments']==['HDMI2']
                    click('#close')
                    page.set_viewport_size({"width":375,"height":820})
                    assert page.evaluate('document.body.scrollWidth<=innerWidth')
                    page.set_viewport_size({"width":1340,"height":820})
                    click('#cards button.linked')
                    assert page.locator('#cards article').count()==1
                    assert 'Reading lamp' in page.inner_text('#cards')
                    page.select_option('#hubFilter','')
                    click('#cards button:text-is("Ch +")')
                    wait_for_command(page)
                    assert vendor.call_args_list[-2].args[1]['commands'][0]['command']=='channelUp'
                    click('#connect')
                    click('#links .danger')
                with patch('mac_audio.outputs',return_value=[]):
                    click('[data-choice="speakers"]')
                    click('#audioChoices button:first-child')
                    page.wait_for_selector('#player audio')
                    page.set_input_files('#audioFiles',[
                        {'name':name,'mimeType':'audio/wav','buffer':silent_audio()}
                        for name in ('First.wav','Second.wav')])
                    page.wait_for_selector('#player strong:has-text("First.wav")')
                    click('#player button:text-is("Next")')
                    assert 'Second.wav' in page.inner_text('#player')
                    click('#player button:text-is("Close player")')
                    assert page.locator('#player audio').count()==0
                click("#connect")
                click("dialog .manual")
                page.select_option("#provider","wled")
                assert page.locator("#remember").count()==0
                click("#close")
                click('[data-tab="plan"]')
                assert not page.is_visible("#backup")
                click("#addRoom")
                page.fill("#name","Temporary room")
                click("#actions .primary")
                page.wait_for_selector("#rooms .entry")
                assert "Guest" in page.inner_text("#saveState")
                page.evaluate("edit(()=>{floor().rooms[0].x=0.3;floor().rooms[0].w=3.7})")
                click('#alignRooms')
                assert page.evaluate("floor().rooms.every(onGrid) && floor().rooms[0].w===3.5")
                click('#undo')
                assert page.evaluate('floor().rooms[0].x===0.3')
                assert page.evaluate("localStorage.length+sessionStorage.length")==0
                page.emulate_media(reduced_motion="reduce")
                page.reload()
                page.wait_for_selector('.providers button')
                assert not page.is_visible('body.booting')
                assert not page.locator('#loading').count()
                page.emulate_media(reduced_motion="no-preference")
                click('[data-tab="plan"]')
                assert page.locator("#rooms .entry").count()==0
                assert app.db.execute("select count(*) from profiles").fetchone()[0]==0
                click("#profile")
                click("#actions .primary")
                page.wait_for_selector("#signin")
                click("#switch")
                page.fill("#username","tester")
                page.fill("#password","short")
                click("#signin .primary")
                page.wait_for_selector("#error:has-text('12 characters')")
                page.fill("#username", "tester")
                page.check("#rememberName")
                page.fill("#password", "for-testing-only")
                click("#signin .primary")
                # Registration immediately starts a verified reload. Inspect
                # providers only in the final document, never during navigation.
                # The main profile now downloads and installs automatically.
                deadline=time.monotonic()+20
                while time.monotonic()<deadline:
                    try:
                        if page.evaluate("getComputedStyle(document.body).getPropertyValue('--test-patch')")=='installed':
                            break
                    except Error:
                        pass
                    page.wait_for_timeout(100)
                else:
                    raise AssertionError(f'Automatic update did not reload: {app.updates.state()}')
                page.wait_for_selector('.providers button')
                assert page.locator(".providers button").count()==4
                assert not page.is_visible('#toast')
                assert len(downloads)==1 and downloads[0].endswith('/style.css')
                assert page.evaluate("getComputedStyle(document.body).getPropertyValue('--test-patch')")=='installed'
                click('#profile')
                click('.accountActions button:has-text("Updates")')
                capture('updates')
                with page.expect_navigation():
                    click('#updateRestore')
                page.wait_for_selector('.providers button')
                assert page.evaluate("getComputedStyle(document.body).getPropertyValue('--test-patch')")==''
                assert not app.updates.auto
                capture("connections")
                page.set_viewport_size({"width":375,"height":850})
                assert page.evaluate("document.body.scrollWidth<=innerWidth")
                capture("mobile-connections")
                page.set_viewport_size({"width":1340,"height":820})
                # Start the signed-in scenario with its own minute of connection
                # attempts. The guest scenario already paired several devices.
                with app.lock:
                    app.connections.clear()
                # Re-open on a real persisted profile. Simulate only the TV and
                # provider network, with a separate hub and its linked lamp.
                def remember_remote(remote):
                    remote.socket=Mock()
                    remote.socket.state.name='OPEN'
                    remote.token='temporary-tv-key'
                fixture=samsung_fixture()
                fixture['items'].append(dict(deviceId='hub',label='TV bridge',type='HUB'))
                fixture['items'][1]['parentDeviceId']='hub'
                with patch.object(television,'certificate',return_value=('dummy','c'*64)), patch.object(television.Remote,'pair',remember_remote), patch.object(Vendor,'request',return_value=fixture):
                    click('[data-choice="accounts"]')
                    click('[data-provider=smartthings]')
                    page.fill('#access','only-for-testing')
                    page.uncheck('#monitor')
                    click('#actions .primary')
                    click('article:has-text("TV bridge") [aria-label$="for TV bridge"]')
                    click('#panelMain button:text-is("Hide hub in Forma")')
                    assert page.locator('article[data-entity="sensor.smartthings:hub:main"]').count()==0
                    assert page.locator('article:has-text("Reading lamp")').count()==1
                    click('article:has-text("Living room TV") .open-panel')
                    click('#panelMain button:text-is("Pair remote over Wi-Fi")')
                    page.fill('#tvIP','192.168.1.66')
                    assert page.is_checked('#rememberTV')
                    click('#actions .primary')
                    page.wait_for_selector('#tvTarget')
                    click('#actions .primary')
                    page.wait_for_selector('.dpad')
                    assert page.evaluate('panelSession.id')=='media_player.smartthings:tv:main'
                    click('#close')
                    page.wait_for_function('() => !dirty && !saving')
                    page.reload()
                    page.wait_for_selector('#cards .shortcuts')
                    assert 'temporary-tv-key' not in page.evaluate('JSON.stringify(profile)')
                    click('#cards .shortcuts button:has-text("Reconnect TV")')
                    page.wait_for_selector('#useTVKey:checked')
                    click('#actions .primary')
                    page.wait_for_selector('.dpad')
                    click('#close')
                    click('#connect')
                    click('dialog .shortcuts summary')
                    click('dialog .shortcuts button:text-is("Show")')
                    assert not page.evaluate("prefs['sensor.smartthings:hub:main'].hidden")
                    click('dialog .shortcuts button:text-is("Forget")')
                    page.wait_for_selector('dialog .shortcuts button:text-is("Forget")',state='detached')
                    assert not page.evaluate("profile.keys.some(k=>k.provider==='samsung')")
                    click('#links .danger')
                    page.wait_for_selector('#cards article',state='detached')
                with patch.object(Vendor,'request',return_value=samsung_fixture()):
                    click('[data-choice="accounts"]')
                    click('[data-provider=smartthings]')
                    page.fill('#access','fixture-for-key-persistence')
                    page.check('#saveKey')
                    click('#actions .primary')
                    page.wait_for_selector('#cards article')
                    page.wait_for_selector('dialog',state='hidden')
                    assert 'fixture-for-key-persistence' not in page.evaluate('JSON.stringify(profile)')
                    click('#connect')
                    click('#links .danger')
                    page.wait_for_selector('#cards article',state='detached')
                    if page.is_visible('dialog'):click('#close')
                click('[data-tab="plan"]')
                click("#addRoom")
                page.fill("#name", "Saved studio")
                click("#actions .primary")
                page.wait_for_selector("text=Saved on device")
                click("#addRoom")
                page.fill("#name", "Second")
                click("#actions .primary")
                page.wait_for_selector("text=Saved on device")
                click("#profile")
                click("text=Layout history")
                page.wait_for_selector("#versions button")
                capture("history")
                click("#versions button")
                page.wait_for_selector("dialog", state="hidden")
                page.wait_for_selector("text=Saved on device")
                assert page.locator("#rooms .entry").count() == 1
                click("#profile")
                click(".accountActions button:has-text('Security & sign-in')")
                assert page.input_value("#idle")=="15"
                page.select_option("#idle","5")
                capture("security")
                click("#actions .primary")
                page.wait_for_selector("dialog",state="hidden")
                click("#profile")
                click("text=Change password")
                page.fill("#current", "for-testing-only")
                page.fill("#replacement", "a-new-password-for-tests")
                page.fill("#repeat", "a-new-password-for-tests")
                click("#actions .primary")
                page.wait_for_selector("dialog", state="hidden")
                click("#profile")
                click("#signOut")
                page.wait_for_selector('#username')
                page.wait_for_selector('#rememberName:checked')
                assert page.input_value('#username')=='tester'
                page.fill("#password", "a-wrong-password-for-tests")
                click("#signin .primary")
                page.wait_for_selector("#error:has-text('Incorrect')")
                page.fill("#password", "a-new-password-for-tests")
                click("#signin .primary")
                page.wait_for_selector(".providers button")
                click('[data-tab="plan"]')
                page.wait_for_selector("text=Saved studio")
                with patch.object(Vendor,'request',return_value=samsung_fixture()):
                    click('#connect')
                    click('dialog .stored-services button:has-text("Samsung SmartThings")')
                    assert page.is_checked('#useSaved') and page.input_value('#access')==''
                    click('#actions .primary')
                    page.wait_for_selector('#cards article')
                    click('#connect')
                    click('#links .danger')
                    page.wait_for_selector('#cards article',state='detached')
                    if page.is_visible('dialog'):click('#close')
                    click('#profile')
                    click('.accountActions button:has-text("Saved device keys")')
                    click('#keyList .danger')
                    page.wait_for_selector('#keyList .danger',state='detached')
                    click('#close')
                # Send browser requests through Forma and stub only the physical device transport.
                status={"on": True,"bri": 128,"seg":[{"id":0,"col":[[85,137,249]]}]}
                def device(path, body=None, **kwargs):
                    if path=="/rpc/Shelly.GetStatus":
                        return {"switch:0":{"output":False,"apower":0},"temperature:0":{"tC":21.7}}
                    assert path=="/json/state"
                    if body:
                        status.update(body)
                    return status.copy()
                with patch.object(Source, "request", side_effect=device) as traffic:
                    click("#connect")
                    click("dialog .manual")
                    page.select_option("#provider", "wled")
                    page.fill("#ip", "192.168.1.42")
                    assert page.is_checked("#monitor")
                    page.check("#remember")
                    capture("pair")
                    click("#actions .primary")
                    page.wait_for_selector("#cards article")
                    assert "Monitor only" in page.inner_text("#cards")
                    assert page.locator("#cards .card-state button").count()==0
                    click("#connect")
                    click("#links .danger")
                    click(".setup .shortcuts button:first-child")
                    assert page.input_value("#ip")=="192.168.1.42"
                    assert page.is_checked("#monitor")
                    page.uncheck("#monitor")
                    page.fill("#alias","Studio lights")
                    click("#actions .primary")
                    page.wait_for_selector("#cards article")
                    assert traffic.call_count==2
                    click("#cards .card-state button")
                    page.wait_for_selector('#cards button:text-is("Turn on")')
                    assert status["on"] is False
                    click('[data-tab="plan"]')
                    click("#rooms .entry button:first-child")
                    click(".assign")
                    page.check("#picks input")
                    click("#actions .primary")
                    page.wait_for_selector("#selection article")
                    page.wait_for_selector("text=Saved on device")
                    click('[data-tab="devices"]')
                    click("#addSource")
                    click("dialog .manual")
                    page.select_option("#provider","shelly")
                    page.fill("#ip","192.168.1.43")
                    page.fill("#alias","Desk")
                    click("#actions .primary")
                    page.wait_for_selector("#cards article:has-text('Temperature')")
                    page.wait_for_selector('#identifyType')
                    assert page.locator('#identityOptions [data-type=tv], #identityOptions [data-type=dimmer]').count()==0
                    capture('identify')
                    page.set_viewport_size({'width':375,'height':812})
                    assert page.evaluate("document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth")
                    capture('mobile-identify')
                    page.set_viewport_size({'width':1340,'height':820})
                    page.fill('#identitySearch','plug')
                    click('#identityOptions [data-type=plug]')
                    page.wait_for_selector('#panelMain .power-label')
                    assert page.locator('#panelMain .wide-power').count()==0
                    click('#close')
                    click("#cards .card-state button")
                    page.wait_for_selector('#cards button:text-is("Turn off")')
                    # Exercise the real picker and card code with an isolated GATT double.
                    page.evaluate(BLUETOOTH)
                    page.evaluate("testSensor.name='LAPTOP-F210'")
                    click('#addSource')
                    click('dialog [data-choice="bluetooth"]')
                    click('#actions .primary')
                    page.wait_for_selector('#error:has-text("computer")')
                    assert page.evaluate('!testSensor.gatt.connected && sources.size===2')
                    click('#close')
                    page.evaluate("testSensor.name='Outdoor sensor'")
                    click("#addSource")
                    click('dialog [data-choice="bluetooth"]')
                    click("#actions .primary")
                    page.wait_for_selector('#chosen:has-text("Outdoor sensor")')
                    click("#actions .primary")
                    page.wait_for_selector("#cards article:has-text('84 %')")
                    page.wait_for_selector('#identifyType')
                    assert page.locator('#identityOptions [data-type]').count()>=50
                    capture('ble-setup')
                    click('#identityOptions [data-type=temperature]')
                    page.wait_for_selector('#panelMain .extras')
                    assert '84 %' in page.inner_text('#panelMain .extras')
                    assert page.locator('#panelMain .wide-power, #panelMain .physical, #panelMain .expanded-controls').count()==0
                    click('#close')
                    assert page.locator("#cards article").count()==7
                    assert page.locator("#cards article:has-text('-1.25 °C')").count()==1
                    assert page.locator("#cards article:has-text('45.15 %')").count()==1
                    # Use the seven fixture devices. Only navigate and inspect presentation.
                    page.emulate_media(reduced_motion="reduce")
                    click('[data-tab="overview"]')
                    page.wait_for_selector("#homeBody .h-hero img")
                    assert page.locator(".h-hero img").evaluate("el => getComputedStyle(el).animationName === 'none'")
                    assert page.locator("header").evaluate(
                        "el => getComputedStyle(el).backgroundColor.includes('33, 29, 26')")
                    page.locator('#homeViews button:text-is("Overview")').hover()
                    assert page.locator('#homeViews button:text-is("Overview")').evaluate(
                        "el => getComputedStyle(el).backgroundColor === 'rgb(255, 223, 183)'")
                    check_surface("#overview", [(320, 640, "dashboard-compact"), (375, 812, None),
                                                (768, 1024, "dashboard-tablet"), (1340, 820, None)])
                    click('#homeViews button:text-is("Routines")')
                    assert page.locator("#overview").evaluate("el => getComputedStyle(el).colorScheme === 'dark'")
                    page.locator('#homeViews button:text-is("Routines")').hover()
                    routines_hover_color = page.locator('#homeViews button:text-is("Routines")').evaluate(
                        "el => getComputedStyle(el).backgroundColor")
                    assert routines_hover_color == "rgb(255, 223, 183)", routines_hover_color
                    click('#homeViews button:text-is("Overview")')
                    click('[data-tab="devices"]')
                    check_surface("#cards", [(320, 640, "cards-compact"), (375, 812, "cards-mobile"),
                                             (768, 1024, "cards-tablet"), (1340, 820, None)])
                    page.focus("#search")
                    page.keyboard.press("Tab")
                    assert page.evaluate("""() => {
                        const active = document.activeElement, style = getComputedStyle(active);
                        return active.closest('#devices') !== null && active.matches(':focus-visible') &&
                            style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2;
                    }""")
                    assert page.locator("#cards .toggle").first.evaluate(
                        "el => getComputedStyle(el, '::after').transitionDuration === '0s'")
                    page.emulate_media(reduced_motion="no-preference")
                    page.locator(":focus").evaluate("el => el.blur()")
                    capture("devices")
                    click("#rows")
                    assert page.get_attribute("#rows","aria-pressed")=="true"
                    capture("list")
                    check_surface("#cards", [(320, 640, "cards-list-compact"), (768, 1024, "cards-list-tablet")])
                    page.set_viewport_size({"width":375,"height":860})
                    assert page.evaluate("document.body.scrollWidth<=innerWidth")
                    click("#tiles")
                    assert page.evaluate("document.body.scrollWidth<=innerWidth")
                    page.set_viewport_size({"width":1340,"height":820})
                    page.keyboard.press("Control+k")
                    page.wait_for_selector('#actionQuery')
                    assert page.locator("#actionQuery").evaluate("el => document.activeElement===el")
                    click('#close')
                    click("#refresh")
                    page.wait_for_selector("#cards article:has-text('83 %')")
                    click("#connect")
                    assert page.locator("#links .version").count()==3
                    capture("sources")
                    click("#close")
                    page.evaluate("window.testSensor.gatt.disconnect()")
                    page.wait_for_selector("#cards article:has-text('83 %')",state="detached")
                    assert page.locator("#cards article").count()==4
                    click('#addSource')
                    click('dialog [data-choice="bluetooth"]')
                    click('#actions .primary')
                    page.wait_for_selector('#chosen:has-text("Outdoor sensor")')
                    click('#actions .primary')
                    page.wait_for_selector("#cards article:has-text('82 %')")
                    click('#identityOptions [data-type=temperature]')
                    page.wait_for_selector('#devicePanel')
                    click('#close')
                    assert page.evaluate("entities.filter(d=>d.attributes.measurement).every(d=>prefs[d.entity_id].bluetoothType==='temperature')")
                    click('[data-tab="activity"]')
                    page.wait_for_selector("#toast",state="hidden")
                    capture("activity")
                    click('#metrics [data-category="warning"]')
                    assert page.locator('#events .event:visible').count()==1
                    page.fill('#eventSearch','no such device')
                    assert page.is_visible('#noEvents')
                    click('#clearEvents')
                    assert page.is_visible('#quiet')
                    click("#connect")
                    click("#actions .danger")
                    page.wait_for_selector("dialog",state="hidden")
                # A lock must never expose a recoverable plan to a different account.
                page.evaluate("dirty=true; endSession()")
                page.wait_for_selector("dialog[open]:has-text('Session ended')")
                other=context.new_page()
                other.goto(f"http://localhost:{app.server_port}/")
                other.wait_for_selector('#profile')
                other.click('#profile')
                other.click('.accountActions button:has-text("Household profiles")')
                other.click('.new-person')
                other.fill('#personName','Taylor')
                other.click('#actions .primary')
                other.wait_for_selector('.person:has-text("Taylor")')
                if os.getenv("FORMA_SCREENSHOTS"):
                    other.screenshot(animations="disabled",path="previews/household.png")
                other.click('.person:has-text("Taylor")')
                other.wait_for_selector('#profile:text-is("T")')
                assert other.evaluate('profile.name')=='Taylor' and other.locator('#rooms .entry').count()==0
                click('dialog[open] button:has-text("Download layout")')
                page.wait_for_selector('text=Sign in to the original profile first.')
                other.click('#profile')
                other.click('#signOut')
                other.wait_for_selector("#signin",state="visible")
                assert other.locator(".layers").evaluate(
                    "el => getComputedStyle(el).filter.includes('sepia')")
                assert other.locator(".brand img").first.evaluate(
                    "el => el.complete && el.naturalWidth > 0")
                if os.getenv("FORMA_SCREENSHOTS"):
                    other.screenshot(animations="disabled",path="previews/signin-warm.png")
                other.fill('#username','tester')
                other.fill('#password','a-new-password-for-tests')
                other.click('#signin .primary')
                other.click('.person:has-text("Main profile")')
                other.wait_for_selector('#profile')
                with page.expect_download() as recovered:
                    click('dialog[open] button:has-text("Download layout")')
                assert 'Saved studio' in recovered.value.path().read_text()
                other.close()
                assert not errors, errors
            finally:
                app.shutdown()
                app.server_close()
                app.db.close()
        browser.close()
        server.shutdown()


if __name__ == "__main__":
    exercise()
    print("Passed")
