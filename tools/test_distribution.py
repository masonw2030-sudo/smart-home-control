"""Smoke-test both release archives against private, ephemeral accounts."""

from pathlib import Path
import subprocess
import sys
import tempfile
import textwrap
import zipfile


def test_archive(archive):
    with tempfile.TemporaryDirectory() as tmp:
        with zipfile.ZipFile(archive) as z:
            z.extractall(tmp)
        root = Path(tmp)/archive.stem
        previews = (Path.cwd()/"previews").resolve()
        previews.mkdir(exist_ok=True)
        subprocess.run([sys.executable, "-c", CHECK, archive.stem, str(previews)],cwd=root,check=True)


CHECK=textwrap.dedent("""
import sys
import tempfile
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright
import server

edition=sys.argv[1]
with tempfile.TemporaryDirectory() as private, server.create_server(Path(private),0) as app, sync_playwright() as p:
    threading.Thread(target=app.serve_forever,daemon=True).start()
    try:
        browser=p.chromium.launch()
        page=browser.new_page()
        errors=[]
        requests=[]
        page.on('pageerror',lambda err:errors.append(str(err)))
        page.on('request',lambda request: requests.append(request.url))
        base='http://localhost:'+str(app.server_port)
        page.goto(base)
        page.wait_for_selector('body.booting .launch-mark img')
        page.wait_for_selector('#loading',state='detached')
        assert page.evaluate('performance.now()')>=3000
        page.click('#guest')
        page.click('[data-tab=plan]')
        page.click('#addRoom')
        page.fill('#name','Guest room')
        if edition=='Forma-Full':
            page.click('details.library summary')
            page.wait_for_selector('.samples button')
            page.wait_for_function('() => document.querySelector(".samples img").naturalWidth>0')
            page.click('.samples button:first-child')
            page.click('text=Inspect surface')
            page.wait_for_selector('.sample-detail canvas',timeout=30000)
            page.click('.sample-detail button')
        page.click('#actions .primary')
        page.wait_for_selector('#rooms .entry')
        assert app.db.total_changes==0
        assert not page.context.cookies()
        page.reload()
        page.wait_for_selector('#loading',state='detached')
        assert page.evaluate('performance.now()')>=3000
        page.click('[data-tab=plan]')
        assert page.locator('#rooms .entry').count()==0
        page.click('#profile')
        page.click('#actions .primary')
        page.wait_for_selector('#signin')
        print(edition,'guest passed, no profile writes or cookies')
        requests.clear()
        page.click('#switch')
        page.fill('#username','archive+check@example.org')
        page.fill('#password','test-profile-only')
        page.click('#signin .primary')
        page.wait_for_selector('.providers button')
        assert page.locator('.providers button').count()==4
        page.click('.catalogue-start')
        assert page.locator('#typeResults [data-type]').count()==84
        page.click('#close')
        page.click('.short-type[data-type=tv]')
        page.click('dialog button:has-text("Samsung SmartThings")')
        assert page.locator('.tv-setup').count()==1 and page.is_checked('#monitor')
        page.click('#close')
        page.click('[data-tab=plan]')
        page.wait_for_selector('#floors .entry')
        assert all(url.startswith(base+'/') for url in requests),requests
        assert not any('materials' in url for url in requests),requests
        sizes=page.evaluate('performance.getEntriesByType("resource").reduce((sum, r)=>sum+r.encodedBodySize,0)')
        print(edition, 'startup resources', sizes, 'bytes excluding HTML, 0 material requests')
        assert sizes<500000
        page.click('#addRoom')
        page.fill('#name','Archive test')
        if edition=='Forma-Full':
            page.click('details.library summary')
            page.wait_for_selector('.samples button')
            assert page.locator('.samples button').count()==38
            page.click('.samples button:first-child')
            page.wait_for_function('() => Array.from(document.querySelectorAll(".samples img")).slice(0,6).every(el=>el.complete && el.naturalWidth>0)')
            page.locator(".samples").scroll_into_view_if_needed()
            page.screenshot(path=str(Path(sys.argv[2])/'materials.png'))
            page.click('text=Inspect surface')
            page.wait_for_selector('.sample-detail canvas',timeout=30000)
            page.select_option('.sample-detail select','10')
            page.screenshot(path=str(Path(sys.argv[2])/'inspect.png'))
            page.click('.sample-detail button')
        else:
            assert page.locator('details.library').count()==0
        page.click('#actions .primary')
        page.wait_for_selector('text=Saved on device')
        page.reload()
        page.wait_for_selector('#loading',state='detached')
        assert page.evaluate('performance.now()')>=3000
        page.click('[data-tab=plan]')
        page.wait_for_selector('#rooms .entry')
        if edition=='Forma-Full':
            page.wait_for_function('() => performance.getEntriesByType("resource").some(r => r.name.includes("/materials/plywood.jpg"))')
            scans=set(url for url in requests if '/materials/' in url and len(url.split('/')[-1])==36)
            assert len(scans)==3,scans
            print('Three maps opened and inspected. Saved floor restored from preview.')
        assert not errors,errors
        browser.close()
    finally:
        app.shutdown()
        app.db.close()
""")

if __name__=="__main__":
    for name in ("Forma-Core","Forma-Full"):
        test_archive(Path("dist")/(name+".zip"))
