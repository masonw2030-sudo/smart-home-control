"""End-to-end checks using only a loopback WebSocket and temporary browser profile."""
import json
import os
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright
from websockets.sync.server import serve
import tempfile
from server import create_server
from bridges import Source
from vendor import Vendor
from test_connections import samsung_fixture
import io
import wave


def silent_audio():
    data=io.BytesIO()
    with wave.open(data,'wb') as f:
        f.setparams((1,2,8000,0,'NONE',''))
        f.writeframes(bytes(160000))
    return data.getvalue()
from unittest.mock import patch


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
      if(options.acceptAllDevices || options.filters.length!==2)throw Error('Missing filters');
      return sensor;
    }
  }});
}"""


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
        context = browser.new_context(viewport={"width": 1340, "height": 820})
        page = context.new_page()
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.on("dialog", lambda dialog: dialog.accept())
        page.set_default_timeout(9000)
        page.goto(Path("index.html").resolve().as_uri())
        page.wait_for_selector("#floors .entry")
        click = page.click

        def capture(name):
            if os.getenv("FORMA_SCREENSHOTS"):
                page.screenshot(animations="disabled", path=f"previews/{name}.png", full_page=True)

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
        click("#custom")
        click("#accents [title=Blue]")
        page.select_option("#walls", "Full")
        click("#actions .primary")
        click("#reset")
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
        page.wait_for_function("!document.querySelector('input[type=range]').disabled")
        assert commands[-1]["service_data"]["brightness_pct"] == 51
        assert "test-only" not in page.evaluate("JSON.stringify(localStorage)")
        for query,label,service in [('cover.screen','Close','close_cover'),('vacuum.cleaner','Dock','return_to_base')]:
            page.fill('#search',query)
            click('#cards button:text-is("'+label+'")')
            page.wait_for_function("!busy.size")
            assert commands[-1]["service"]==service
        page.fill('#search','media_player.tv')
        page.select_option('#cards .control-option select','HDMI 2')
        click('#cards .control-option button')
        page.wait_for_function("!busy.size")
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
            app = create_server(Path(temp), 0)
            threading.Thread(target=app.serve_forever, daemon=True).start()
            try:
                page.goto(f"http://localhost:{app.server_port}/")
                capture("mobile-login")
                page.set_viewport_size({"width": 1340, "height": 820})
                capture("login")
                click("#guest")
                page.wait_for_selector(".providers button")
                assert page.inner_text("#profile")=="Guest"
                assert page.context.cookies()==[]
                with patch("nearby.discover",return_value=[dict(provider="wled",name="Bench light",label="Lighting",symbol="light",address="192.168.1.9")]), patch.object(Source,'request',return_value={'on':True,'bri':148}):
                    click('[data-choice="wifi"]')
                    click('#nearby button')
                    assert page.is_checked('#monitor')
                    click('#actions .primary')
                    page.wait_for_selector('#cards article:has-text("Bench light")')
                    click('#cards .edit-device')
                    page.fill('#deviceAlias','Study light')
                    click('#glyphs button[value=light]')
                    click('#tints button[value=gold]')
                    click('#actions .primary')
                    page.wait_for_selector('#cards article[data-hue=gold]:has-text("Study light")')
                    click('#connect')
                    click('#links .danger')
                appliance={'haId':'123','type':'CoffeeMaker','name':'Coffee machine','brand':'Bosch'}
                appliances={'data':{'homeappliances':[appliance]}}
                with patch.object(Vendor,'request',side_effect=[appliances,appliances,{'data':{'status':[{'key':'BSH.Common.Status.OperationState','value':'Ready'}]}}]):
                    click('.guide-grid button:text-is("Kitchen")')
                    click('dialog button:has-text("Home Connect")')
                    assert page.is_disabled('#monitor')
                    page.fill('#access','fixture-only')
                    click('#actions .primary')
                    page.wait_for_selector('#choice')
                    click('#actions .primary')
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
                    page.set_viewport_size({"width":375,"height":820})
                    assert page.evaluate('document.body.scrollWidth<=innerWidth')
                    page.set_viewport_size({"width":1340,"height":820})
                    click('#cards button.linked')
                    assert page.locator('#cards article').count()==1
                    assert 'Reading lamp' in page.inner_text('#cards')
                    page.select_option('#hubFilter','')
                    click('#cards button:text-is("Ch +")')
                    page.wait_for_function("() => !busy.size")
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
                page.reload()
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
                page.fill("#password", "for-testing-only")
                click("#signin .primary")
                page.wait_for_selector(".providers button")
                assert page.locator(".providers button").count()==4
                assert not page.is_visible('#toast')
                capture("connections")
                page.set_viewport_size({"width":375,"height":850})
                assert page.evaluate("document.body.scrollWidth<=innerWidth")
                capture("mobile-connections")
                page.set_viewport_size({"width":1340,"height":820})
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
                page.fill("#username", "tester")
                page.fill("#password", "a-wrong-password-for-tests")
                click("#signin .primary")
                page.wait_for_selector("#error:has-text('Incorrect')")
                page.fill("#password", "a-new-password-for-tests")
                click("#signin .primary")
                page.wait_for_selector(".providers button")
                click('[data-tab="plan"]')
                page.wait_for_selector("text=Saved studio")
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
                    click("#cards .card-state button")
                    page.wait_for_selector('#cards button:text-is("Turn off")')
                    # Exercise the real picker and card code with an isolated GATT double.
                    page.evaluate(BLUETOOTH)
                    click("#addSource")
                    click('dialog [data-choice="bluetooth"]')
                    click("#actions .primary")
                    page.wait_for_selector("#cards article:has-text('84 %')")
                    assert page.locator("#cards article").count()==7
                    assert page.locator("#cards article:has-text('-1.25 °C')").count()==1
                    assert page.locator("#cards article:has-text('45.15 %')").count()==1
                    capture("devices")
                    click("#rows")
                    assert page.get_attribute("#rows","aria-pressed")=="true"
                    capture("list")
                    page.set_viewport_size({"width":375,"height":860})
                    assert page.evaluate("document.body.scrollWidth<=innerWidth")
                    click("#tiles")
                    assert page.evaluate("document.body.scrollWidth<=innerWidth")
                    page.set_viewport_size({"width":1340,"height":820})
                    page.keyboard.press("Control+k")
                    assert page.locator("#search").evaluate("el => document.activeElement===el")
                    click("#refresh")
                    page.wait_for_selector("#cards article:has-text('83 %')")
                    click("#connect")
                    assert page.locator("#links .version").count()==3
                    capture("sources")
                    click("#close")
                    page.evaluate("window.testSensor.gatt.disconnect()")
                    page.wait_for_selector("#cards article:has-text('83 %')",state="detached")
                    assert page.locator("#cards article").count()==4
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
                other.click('#signOut')
                other.click('#switch')
                other.fill('#username','different')
                other.fill('#password','new-account-password')
                other.click('#signin .primary')
                other.wait_for_selector('#profile')
                click('dialog[open] button:has-text("Download layout")')
                page.wait_for_selector('text=Sign in to the original profile first.')
                other.click('#profile')
                other.click('#signOut')
                other.fill('#username','tester')
                other.fill('#password','a-new-password-for-tests')
                other.click('#signin .primary')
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
