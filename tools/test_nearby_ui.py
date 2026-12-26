"""Exercise the radio pickers using loopback server and isolated device fixtures."""
import os
from pathlib import Path
import sys
import tempfile
import threading
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import server
from bridges import Source
from test_app import BLUETOOTH
from playwright.sync_api import sync_playwright

with tempfile.TemporaryDirectory() as tmp,server.create_server(Path(tmp),0) as app:
    thread=threading.Thread(target=app.serve_forever,daemon=True)
    thread.start()
    try:
        with sync_playwright() as p:
            b=p.chromium.launch(executable_path=os.getenv('CHROMIUM'))
            page=b.new_page()
            page.set_default_timeout(15000)
            errors=[]
            page.on('pageerror',lambda exc:errors.append(str(exc)))
            page.on('dialog',lambda d:d.accept())
            page.goto(f'http://localhost:{app.server_port}/')
            page.click('#switch')
            page.fill('#username','radio-test')
            page.fill('#password','test-radio-password')
            page.click('#signin .primary')
            page.wait_for_selector('.providers button')
            network=[
                dict(provider='route',name='MacBook Air',label='AirPlay',symbol='speaker',address='192.168.1.7'),
                dict(provider='wled',name='Bench light',label='Light',symbol='light',address='192.168.1.9'),
            ]
            with patch('nearby.discover',return_value=network),patch.object(Source,'request',return_value={'on':True,'bri':148}):
                page.click('[data-choice=wifi]')
                page.wait_for_selector('#nearby .nearby-row')
                assert page.locator('#nearby button').all_text_contents()==['Bench light']
                assert page.locator('#nearby svg,#nearby small').count()==0
                page.click('#nearby button')
                assert page.is_checked('#monitor')
                page.click('#actions .primary')
                page.wait_for_selector('#identityOptions [data-type=strip]')
                page.click('#identityOptions [data-type=strip]')
                assert page.evaluate('deviceType(entities[0])')=='strip'
                page.click('#close')
                page.click('#connect')
                page.click('#links .danger')
            page.evaluate(BLUETOOTH)
            page.evaluate("""() => {
              testSensor.name='Garden device';
              navigator.bluetooth.getDevices=async()=>[testSensor,{name:'Laptop',id:'computer'}];
              navigator.bluetooth.requestDevice=async opts=>{
                if(!opts.acceptAllDevices||opts.filters||opts.optionalServices.length!==3)throw Error('Invalid permission request');
                return testSensor;
              };
            }""")
            page.click('[data-choice=bluetooth]')
            page.wait_for_selector('#btList .nearby-row')
            assert page.locator('#btList button').all_text_contents()==['Garden device']
            assert page.locator('#btList svg,#btList small').count()==0
            page.click('#btList button')
            page.wait_for_selector('#chosen:has-text("Garden device")')
            page.click('#actions .primary')
            page.wait_for_selector('#identityOptions [data-type=tv]')
            page.click('#identityOptions [data-type=tv]')
            assert page.evaluate("entities.every(d=>prefs[d.entity_id].bluetoothType==='tv')")
            assert page.locator('#panelMain .wide-power,#panelMain .dpad').count()==0
            assert page.locator('#panelMain .panel-caption').inner_text().startswith('TV')
            page.click('#close')
            page.click('#connect')
            page.click('#links .danger')
            page.click('[data-choice=bluetooth]')
            page.click('#actions .primary')
            page.wait_for_selector('#chosen:has-text("Garden device")')
            page.click('#actions .primary')
            page.wait_for_selector('#identityOptions [data-type=temperature]')
            page.click('#identityOptions [data-type=temperature]')
            assert page.evaluate("entities.every(d=>prefs[d.entity_id].bluetoothType==='temperature')")
            assert not errors,errors
            b.close()
    finally:
        app.shutdown()
        thread.join()
        app.db.close()
print('Name-only lists, computer exclusion, direct manual type selection and Bluetooth reconnection verified.')
