"""Open a real 2.2 profile with the 2.3 engine without modifying the old bundle."""
from pathlib import Path
import subprocess, sys, tempfile, json, threading
from urllib.request import Request, build_opener, HTTPCookieProcessor

root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root))
import server, updates

with tempfile.TemporaryDirectory() as tmp:
    subprocess.run([sys.executable,'-c',"""
from pathlib import Path
import sys, server, updates, threading, json
from urllib.request import Request, build_opener, HTTPCookieProcessor
from contextlib import nullcontext
with server.create_server(Path(sys.argv[1]),0) as app:
    threading.Thread(target=app.serve_forever,daemon=True).start()
    url='http://localhost:'+str(app.server_port)
    client=build_opener(HTTPCookieProcessor())
    def send(route,body):
        req=Request(url+'/api/'+route,json.dumps(body).encode(),{'Content-Type':'application/json','Origin':url})
        with client.open(req) as res:return json.load(res)
    auth=send('register',dict(name='migration',password='temporary-test-credentials'))
    plan=json.dumps({'floors':[{'rooms':[{'name':'Studio'}]}]})
    send('home',dict(session=auth['session'],version=0,data={'forma.plan.v1':plan}))
    send('people',dict(session=auth['session'],name='Guest room',colour='blue'))
    app.updates.online=True
    app.updates.fetch=lambda *args:json.dumps(dict(tag_name='v2.3.0')).encode()
    assert app.updates.run({'action':'auto'},nullcontext)['manual']
    app.shutdown()
    app.db.close()
""",tmp],cwd=sys.argv[1],check=True)
    with server.create_server(Path(tmp),0) as app:
        threading.Thread(target=app.serve_forever,daemon=True).start()
        url='http://localhost:'+str(app.server_port)
        client=build_opener(HTTPCookieProcessor())
        req=Request(url+'/api/login',json.dumps(dict(name='migration',password='temporary-test-credentials')).encode(),
                    {'Content-Type':'application/json','Origin':url})
        with client.open(req) as res:assert json.load(res)['choose']
        with client.open(url+'/api/home') as res:
            home=json.load(res)
            assert 'Studio' in home['data']['forma.plan.v1']
            assert home['people'][1]['name']=='Guest room' and home['people'][1]['access']=='control'
        assert app.updates.current==updates.BASE
        app.shutdown()
        app.db.close()
print('Verified previous engine offers manual upgrade and the new engine retains credentials, rooms and members.')
