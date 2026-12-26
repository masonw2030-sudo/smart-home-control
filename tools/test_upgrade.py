"""Install this checkout's real interface through an unmodified 2.2.0 app.

Only the release metadata and file transport are simulated. The server, client,
session checks, installer and database all come from the previous release.
"""
from contextlib import nullcontext
import json
import os
from pathlib import Path
import runpy
import sys
import tempfile
import threading

ROOT=Path(__file__).resolve().parents[1]


def verify_upgrade(previous,browser):
    previous=Path(previous).resolve()
    sys.path.insert(0,str(previous))
    import server
    import updates
    assert server.ROOT==previous and updates.BASE in ('2.2.0','2.2.1','2.2.11')
    current=runpy.run_path(str(ROOT/'updates.py'))
    paths=server.STATIC|{'index.html','login.html'}
    meta=current['manifest'](ROOT,paths)
    assert meta['engine']==updates.ENGINE
    meta['source']=os.getenv('GITHUB_SHA','1'*40)
    latest=meta['version']
    files=updates.bundled(ROOT,paths)
    downloads=[]

    def fetch(host,path,limit):
        if host=='api.github.com':
            assert path=='/repos/'+updates.REPO+'/releases/latest'
            body=updates.MARKER+json.dumps(meta)+updates.END
            return json.dumps(dict(tag_name='v'+latest,body=body)).encode()
        name=path.rsplit('/',1)[1]
        assert host=='raw.githubusercontent.com' and path=='/'+updates.REPO+'/'+meta['source']+'/'+name
        assert len(files[name])==limit
        downloads.append(name)
        return files[name]

    with tempfile.TemporaryDirectory() as temp,server.create_server(Path(temp),0,online=True) as app:
        manager=app.updates
        manager.fetch=fetch
        changed={name for name in paths if manager.base[name]!=files[name]}
        assert 0<len(changed)<len(paths)
        if browser:
            from playwright.sync_api import sync_playwright
            thread=threading.Thread(target=app.serve_forever,daemon=True)
            thread.start()
            try:
                with sync_playwright() as p:
                    b=getattr(p,browser).launch()
                    page=b.new_page()
                    page.set_default_timeout(13000)
                    errors=[]
                    page.on('pageerror',lambda exc:errors.append(str(exc)))
                    page.on('dialog',lambda box:box.accept())
                    page.goto(f'http://localhost:{app.server_port}/')
                    page.click('#switch')
                    page.fill('#username','upgradetest')
                    page.fill('#password','isolated-temporary-test')
                    page.click('#signin .primary')
                    page.wait_for_selector('.providers button')
                    page.click('[data-tab=plan]')
                    page.click('#addRoom')
                    page.fill('#name','Saved before updating')
                    page.click('#actions .primary')
                    page.wait_for_selector('#rooms .entry')
                    page.wait_for_selector('text=Saved on device')
                    assert not downloads
                    page.click('#profile')
                    page.click('.accountActions button:has-text("Updates")')
                    with page.expect_navigation():
                        page.click('#updateApply')
                    page.wait_for_selector('body.booting .launch-mark img')
                    page.wait_for_selector('#profile')
                    assert page.evaluate('performance.now()')>=3000
                    assert page.evaluate('profile.name')=='upgradetest'
                    page.click('[data-tab=plan]')
                    page.wait_for_selector('#rooms .entry:has-text("Saved before updating")')
                    assert not errors,errors
                    b.close()
            finally:
                app.shutdown()
                thread.join()
        else:
            check=manager.run(dict(action='auto'),nullcontext)
            assert check['count']==len(changed)
            result=manager.run(dict(action='install',version=latest),nullcontext)
            assert result['installed'],result
        assert sorted(downloads)==sorted(changed)
        assert manager.current==latest and manager.files==files
        restarted=updates.Manager(Path(temp),previous,paths)
        assert restarted.current==latest and restarted.files==files
        print(f'Upgrade {updates.BASE} → {latest}: {len(changed)} of {len(paths)} files, '
              f'{sum(len(files[name]) for name in changed):,} bytes. Verified after restart.')
        app.db.close()


if __name__=='__main__':
    verify_upgrade(sys.argv[1],os.getenv('FORMA_ENGINE'))
