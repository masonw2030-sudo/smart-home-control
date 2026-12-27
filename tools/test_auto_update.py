"""Verify the automatic interface update without using the public network."""
import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import time

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import server
import updates
from playwright.sync_api import sync_playwright, Error

with tempfile.TemporaryDirectory() as tmp, server.create_server(Path(tmp),0,online=True) as app:
    files=app.updates.base.copy()
    files['style.css']+=b'\n:root{--forma-auto-test:verified}'
    downloads=[]
    version='2.4.1'
    meta=dict(engine=updates.ENGINE,version=version,source='9'*40,files=updates.describe(files))
    # Initially there is no update. Make it available only after a room is saved.
    available=False
    # A previously disabled optional update preference survives maintenance.
    app.updates.auto=False
    (Path(tmp)/'manual-updates').touch()
    def fetch(host,path,limit):
        if host=='api.github.com':
            return json.dumps(dict(tag_name='v'+(version if available else updates.BASE),
                body=updates.MARKER+json.dumps(meta)+updates.END)).encode()
        assert host=='raw.githubusercontent.com'
        name=path.rsplit('/',1)[1]
        downloads.append(name)
        return files[name]
    app.updates.fetch=fetch
    thread=threading.Thread(target=app.serve_forever,daemon=True)
    thread.start()
    try:
        with sync_playwright() as p:
            b=p.chromium.launch(executable_path=os.getenv('CHROMIUM'))
            page=b.new_page()
            page.set_default_timeout(15000)
            errors=[]
            page.on('pageerror',lambda exc:errors.append(str(exc)))
            page.on('dialog',lambda dialog:dialog.accept())
            page.goto(f'http://localhost:{app.server_port}/')
            page.click('#switch')
            page.fill('#username','autoupdate')
            page.fill('#password','temporary-test-password')
            page.click('#signin .primary')
            page.wait_for_selector('.providers button')
            page.click('[data-tab=plan]')
            page.click('#addRoom')
            page.fill('#name','Keep this room')
            page.click('#actions .primary')
            page.wait_for_selector('text=Saved on device')
            available=True
            app.updates.last=0
            page.reload()
            deadline=time.monotonic()+20
            while time.monotonic()<deadline:
                try:
                    if page.evaluate("getComputedStyle(document.body).getPropertyValue('--forma-auto-test')")== 'verified':
                        break
                except Error:
                    pass  # The old document may be navigating after verification.
                page.wait_for_timeout(100)
            else:
                raise AssertionError(f'Automatic update did not reload: {app.updates.state()}, {errors}')
            page.wait_for_selector('#profile')
            assert downloads==['style.css']
            assert app.updates.current==version
            page.click('[data-tab=plan]')
            page.wait_for_selector('#rooms .entry:has-text("Keep this room")')
            page.click('#profile')
            page.click('.accountActions button:has-text("Updates")')
            page.wait_for_selector('#installed:has-text("2.4.1")')
            assert page.is_hidden('#updateRestore')
            assert not page.is_checked('#updateAutomatic')
            assert not app.updates.auto
            assert downloads==['style.css']
            assert not errors,errors
            b.close()
    finally:
        app.shutdown()
        thread.join()
        app.db.close()
print('Required patch in manual mode, saved room and retained optional preferences verified.')
