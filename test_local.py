"""All fixtures stay on this machine. No production account or device is touched."""
import hashlib
import json
from pathlib import Path
import shutil
import ssl
import subprocess
import tempfile
import threading
import time
import unittest
from unittest.mock import Mock, patch

import household
import server
import television
import test_server
import updates


class HouseholdTests(unittest.TestCase):
    setUp=test_server.ProfileTests.setUp
    call=test_server.ProfileTests.call

    def restart_sessions(self):
        with self.server.lock:
            self.server.sessions.clear()
            self.server.resumable.clear()
            self.server.unlocked.clear()
            self.server.inactivity.clear()

    def test_resume_lasts_only_until_idle_or_logout(self):
        self.call('/api/register',dict(self.user,resume=True,remember=True))
        self.assertEqual(self.call('/api/config')['remembered'],self.user['name'])
        home=self.call('/api/home')
        child=self.call('/api/people',dict(home,name='Toby',colour='gold'))['people'][1]
        self.call('/api/switch',dict(home,id=child['id']))
        old_cookie=self.cookie
        self.restart_sessions()
        self.cookie=''
        self.assertIn(b'login.js',self.call('/'))
        self.cookie=old_cookie
        self.assertIn(b'account.js',self.call('/'))
        current=self.call('/api/home')
        self.assertEqual(current['name'],'Toby')
        self.assertTrue(current['vault'])
        self.call('/api/logout',current)
        self.cookie=old_cookie
        self.assertIn(b'login.js',self.call('/'))
        self.call('/api/login',dict(self.user,resume=True))
        self.restart_sessions()
        with patch('time.time',return_value=time.time()+901):
            self.assertIn(b'login.js',self.call('/'))
        self.assertFalse(self.call('/api/config')['remembered'])

    def test_encrypted_keys_scoped_and_rewrapped(self):
        login=self.call('/api/register',dict(self.user,resume=True))
        oldcookie=self.cookie
        person=self.call('/api/people',dict(login,name='Sam',colour='mint'))['people'][1]
        self.call('/api/switch',dict(login,id='person:invalid'),403)
        child=self.call('/api/switch',dict(login,id=person['id']))
        self.call('/api/people',dict(child,name='Unauthorised',colour='mint'),400)
        self.call('/api/home',dict(login,data={},version=0),401)
        token='only-in-the-vault'
        form=dict(provider='ha',url='https://home.local/')
        self.call('/api/vault',dict(child,**form,action='save',access=token))
        self.call('/api/vault',dict(child,action='save',provider='openhab',address='192.168.1.50',access=token),400)
        self.assertNotIn(token,json.dumps(self.call('/api/home')))
        db=self.server.db
        before=db.execute('SELECT secret FROM credentials').fetchone()[0]
        self.assertNotIn(token.encode(),before)
        root=self.call('/api/switch',dict(child,id='local:alex'))
        self.call('/api/vault',dict(root,**form,action='use'),400)
        change=self.call('/api/password',dict(root,**self.user,newPassword='another-local-password'))
        self.assertNotEqual(before,db.execute('SELECT secret FROM credentials').fetchone()[0])
        self.assertFalse(db.execute('SELECT 1 FROM resumable').fetchone())
        self.cookie=oldcookie
        self.assertIn(b'login.js',self.call('/'))
        login=self.call('/api/login',dict(self.user,password='another-local-password'))
        self.assertTrue(login['choose'])
        child=self.call('/api/switch',dict(login,id=person['id']))
        self.assertEqual(self.call('/api/vault',dict(child,**form,action='use'))['access'],token)
        self.call('/api/vault',dict(child,action='use',provider='ha',url='https://other.local/'),400)
        self.call('/api/vault',dict(child,**form,action='forget'))
        self.assertFalse(self.call('/api/home')['keys'])

    def test_tv_key_restart_certificate_and_forget(self):
        login=self.call('/api/register',self.user)
        form=dict(provider='samsung',address='192.168.1.55',fingerprint='a'*64,
                  confirmed=True,monitor=False,tls=True,rememberTV=True,action='connect')
        tokens=[]
        def pair(remote):
            tokens.append(remote.token)
            remote.token='secret-tv-key'
            remote.socket=Mock()
            remote.socket.state.name='OPEN'
        with patch.object(television.Remote,'pair',pair):
            first=self.call('/api/device',dict(login,**form))
            self.assertNotIn('secret-tv-key',json.dumps(first))
            self.assertEqual(first['keys'],[dict(provider='samsung',endpoint=form['address'])])
            self.assertNotIn(b'secret-tv-key',self.server.db.execute('SELECT secret FROM credentials').fetchone()[0])
            self.call('/api/logout',login)
            self.restart_sessions()
            login=self.call('/api/login',self.user)
            form['saved']=True
            self.call('/api/device',dict(login,**dict(form,fingerprint='b'*64)),400)
            self.call('/api/device',dict(login,**form))
            self.assertEqual(tokens,[None,'secret-tv-key'])
            self.call('/api/vault',dict(login,**dict(form,action='use')),400)
            self.call('/api/vault',dict(login,**dict(form,action='forget')))
            self.call('/api/device',dict(login,**form),400)

    def test_legacy_account_stays_separate(self):
        # Simulate a pre-upgrade machine with more than one saved identity.
        one=self.call('/api/register',self.user)
        with self.server.db as db:
            db.execute("""INSERT INTO profiles(id,name,salt,hash)
                          SELECT 'local:older','Older',salt,hash FROM profiles WHERE id='local:alex'""")
        self.call('/api/switch',dict(one,id='local:older'),403)
        self.call('/api/login',dict(self.user,name='Older'))
        self.assertEqual([p['name'] for p in self.call('/api/home')['people']],['Older'])
        self.call('/api/register',dict(self.user,name='third'),409)

    def test_no_secret_leaks_from_saved_provider(self):
        from vendor import Vendor
        from test_connections import samsung_fixture
        login=self.call('/api/register',self.user)
        self.call('/api/vault',dict(login,action='save',provider='smartthings',access='synthetic-token'))
        self.call('/api/vault',dict(login,action='use',provider='smartthings'),400)
        with patch.object(Vendor,'request',return_value=samsung_fixture()):
            result=self.call('/api/device',dict(login,action='connect',provider='smartthings',saved=True,tls=True))
        self.assertNotIn('synthetic-token',json.dumps(result))
        self.assertNotIn('synthetic-token',json.dumps(self.call('/api/home')))
        self.call('/api/device',dict(login,action='connect',provider='sonos',saved=True),400)
        self.call('/api/logout',login)
        self.assertFalse(self.server.unlocked)

    def test_rollback_on_corrupted_vault(self):
        login=self.call('/api/register',self.user)
        self.call('/api/vault',dict(login,action='save',provider='smartthings',access='synthetic-token'))
        with self.server.db as db:
            db.execute("UPDATE credentials SET secret=x'FF'")
        self.call('/api/password',dict(login,**self.user,newPassword='different-password'),400)
        self.call('/api/login',self.user)


class UpdateTests(unittest.TestCase):
    setUp=test_server.ProfileTests.setUp
    call=test_server.ProfileTests.call

    def fixture(self):
        manager=self.server.updates
        manager.online=True
        self.content=manager.base.copy()
        self.content['style.css']+=b'/* updated */'
        self.manifest=dict(engine=updates.ENGINE,version='2.4.3',source='7'*40,files=updates.describe(self.content))
        self.requests=[]
        def fetch(host,path,limit):
            self.requests.append((host,path))
            if host=='api.github.com':
                body=updates.MARKER+json.dumps(self.manifest)+updates.END
                return json.dumps(dict(body=body,tag_name='v2.4.3')).encode()
            if host!='raw.githubusercontent.com':raise AssertionError(host)
            return self.content[path.split('/')[-1]]
        manager.fetch=fetch
        return manager

    def test_delta_requires_authorization_and_survives_restart(self):
        manager=self.fixture()
        check=self.call('/api/updates',dict(action='auto'))
        self.assertEqual(check['count'],1)
        self.assertEqual(len(self.requests),1)
        self.call('/api/updates',dict(action='auto'))
        self.assertEqual(len(self.requests),1)
        install={'action':'install','version':check['latest']}
        self.call('/api/updates',install,403)
        auth=self.call('/api/register',self.user)
        result=self.call('/api/updates',dict(install,**auth))
        self.assertTrue(result['installed'])
        self.assertEqual(self.requests[1:],[('raw.githubusercontent.com','/'+updates.REPO+'/'+'7'*40+'/style.css')])
        self.assertEqual(self.call('/style.css'),self.content['style.css'])
        self.assertEqual(self.call('/api/updates',dict(action='status'))['current'],'2.4.3')
        again=updates.Manager(manager.data,server.ROOT,set(manager.base))
        self.assertEqual(again.files,self.content)
        self.call('/api/updates',dict(auth,action='restore'))
        self.assertEqual(self.call('/style.css'),manager.base['style.css'])
        self.assertEqual(self.call('/api/home')['name'],self.user['name'])

    def test_incomplete_or_substituted_file_never_installs(self):
        manager=self.fixture()
        auth=self.call('/api/register',self.user)
        check=self.call('/api/updates',dict(action='check'))
        self.content['style.css']+=b'changed'
        result=self.call('/api/updates',dict(auth,action='install',version=check['latest']))
        self.assertTrue(result['error'])
        self.assertEqual(self.call('/style.css'),manager.base['style.css'])
        self.assertFalse(manager.db.exists())
        self.manifest['files']['../server.py']=[10,'a'*64]
        manager.last=0
        self.assertTrue(self.call('/api/updates',dict(action='check'))['error'])
        self.assertFalse(manager.db.exists())

    def test_streamed_interface_survives_restart_rejects_corruption_and_restores(self):
        import io
        manager=self.fixture()
        auth=self.call('/api/register',self.user)
        content=b'/*'+b'a'*(4*1024*1024)+b'*/'
        self.content['style.css']=content
        self.manifest.update(engine=updates.STREAM_ENGINE,files=updates.describe(self.content))
        check=self.call('/api/updates',dict(action='check'))
        self.assertEqual(check['size'],len(content))
        self.assertTrue(check['streaming'])
        self.assertEqual(check['count'],1)
        install=dict(auth,action='install',version=check['latest'])
        with patch('updates.shutil.disk_usage',return_value=Mock(free=1024)):
            self.assertIn('space',self.call('/api/updates',install)['error'])
        self.assertEqual(manager.current,updates.BASE)
        self.content['style.css']=b'x'*len(content)
        self.assertIn('verification',self.call('/api/updates',install)['error'])
        self.assertEqual(self.call('/style.css'),manager.base['style.css'])
        self.assertFalse(manager.db.exists())

        # Exercise the actual response loop, with a fake transport only.
        class Response(io.BytesIO):
            status=200
            length=len(content)
            def read(self,n=-1):
                assert 0<n<=updates.BLOCK
                return super().read(n)
        manager.fetch=updates.download
        with patch('updates.http.client.HTTPSConnection') as conn,patch('updates.tls_context'):
            conn.return_value.getresponse.return_value=Response(content)
            self.assertTrue(self.call('/api/updates',install)['installed'])
        self.assertEqual(self.call('/style.css'),content)
        again=updates.Manager(manager.data,server.ROOT,set(manager.base))
        self.assertEqual(again.current,check['latest'])
        asset=again.files['style.css']
        self.assertIsInstance(asset,updates.DiskAsset)
        self.assertLess(manager.db.stat().st_size,updates.INLINE)
        asset.path.write_bytes(b'x'*len(content))
        failed=updates.Manager(manager.data,server.ROOT,set(manager.base))
        self.assertEqual(failed.current,updates.BASE)
        self.assertTrue(failed.error)
        self.call('/api/updates',dict(auth,action='restore'))
        self.assertEqual(self.call('/style.css'),manager.base['style.css'])
        self.assertEqual(self.call('/api/home')['name'],self.user['name'])

    def test_manual_engine_updates_and_disabled_checks(self):
        manager=self.fixture()
        self.manifest['engine']='new-engine'
        auth=self.call('/api/register',self.user)
        self.call('/api/updates',dict(auth,action='settings',automatic=False))
        self.call('/api/updates',dict(action='auto'))
        self.assertEqual(self.requests,[])
        self.assertTrue(self.call('/api/updates',dict(action='check'))['manual'])
        result=self.call('/api/updates',dict(auth,action='install',version='2.4.3'))
        self.assertTrue(result['error'])
        self.assertFalse(manager.db.exists())


class RemoteTests(unittest.TestCase):
    data=dict(address="192.168.1.42",confirmed=True,monitor=False,fingerprint="a"*64)

    def test_tv_guards(self):
        for bad in ('example.org','127.0.0.1','192.168.1.11:85','10.0.0.1/path','8.8.8.8'):
            with self.assertRaises(television.TVError):television.Remote(dict(self.data,address=bad))
        with self.assertRaises(television.TVError):television.Remote(dict(self.data,confirmed=False))
        tv=television.Remote(self.data)
        with patch.object(television,'certificate',return_value=('pem','f'*64)),self.assertRaises(television.TVError):
            tv.pair()
        socket=tv.socket=Mock()
        socket.state.name='OPEN'
        data=dict(entity=tv.entity,service='remote_key',args={'key':'ok'})
        for args in [{'key':'launch'},{'key':'ok','text':'anything'},{'key':[]}]:
            with self.assertRaises(television.TVError):tv.send(dict(data,args=args))
        tv.monitor=True
        with self.assertRaises(television.TVError):tv.send(data)
        self.assertFalse(socket.send.called)

    @unittest.skipUnless(shutil.which('openssl'),"OpenSSL CLI required")
    def test_secure_loopback_pair_then_key(self):
        from websockets.sync.server import serve
        connect=television.client()
        with tempfile.TemporaryDirectory() as tmp:
            pem=Path(tmp)/'cert.pem'
            key=Path(tmp)/'key.pem'
            subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-keyout',str(key),'-out',str(pem),
                '-days','1','-nodes','-subj','/CN=FormaFixture'],check=True,capture_output=True)
            ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            ctx.load_cert_chain(str(pem),str(key))
            cert=pem.read_text()
            pin=hashlib.sha256(ssl.PEM_cert_to_DER_cert(cert)).hexdigest()
            received=[]
            event=threading.Event()
            def emulate(ws):
                ws.send(json.dumps({'event':'ms.channel.connect','data':{'token':'fixture-token'}}))
                received.append(json.loads(ws.recv(timeout=5)))
                event.set()
            with serve(emulate,'127.0.0.1',0,ssl=ctx) as listener:
                thread=threading.Thread(target=listener.serve_forever,daemon=True)
                thread.start()
                def redirect(uri,**kw):
                    return connect(uri.replace('192.168.1.42:8002','127.0.0.1:'+str(listener.socket.getsockname()[1])),**kw)
                tv=television.Remote(dict(self.data,fingerprint=pin))
                try:
                    with patch.object(television,'certificate',return_value=(cert,pin)),patch.object(television,'client',return_value=redirect):
                        tv.pair()
                    self.assertNotIn('fixture-token',json.dumps(tv.snapshot()))
                    tv.send(dict(entity=tv.entity,service='remote_key',args={'key':'ok'}))
                    self.assertTrue(event.wait(3))
                    self.assertEqual(received[0]['params']['DataOfCmd'],'KEY_ENTER')
                finally:
                    tv.close()
                    listener.shutdown()

class PermissionTests(unittest.TestCase):
    setUp=test_server.ProfileTests.setUp
    call=test_server.ProfileTests.call

    def test_monitor_permissions_and_guest_revocation(self):
        auth=self.call('/api/register',self.user)
        guest=self.call('/api/guest',{})
        person=self.call('/api/people',dict(auth,name='Reader',colour='sky',access='monitor'))['people'][1]
        self.call('/api/guest-access',dict(auth,access='none'))
        self.call('/api/session',expected=401,guest=guest['guestKey'])
        guest=self.call('/api/guest',{})
        self.assertEqual(guest['access'],'none')
        self.call('/api/device',dict(guest,action='discover'),403,guest=guest['guestKey'])
        child=self.call('/api/switch',dict(auth,id=person['id']))
        for action in ['send','output','tvcheck','connect']:
            self.call('/api/device',dict(child,action=action,monitor=False),403)
        self.call('/api/switch',dict(child,id='local:alex'),403)
        self.call('/api/guest-access',dict(child,access='control'),403)
        self.call('/api/vault',dict(child,action='use'),403)
        with patch.object(server.bridges.Source,'request',return_value={'on':True,'bri':128}):
            source=self.call('/api/device',dict(child,action='connect',monitor=True,provider='wled',address='192.168.1.29'))
            self.assertTrue(source['items'])
            self.call('/api/device',dict(child,action='send',id=source['id']),403)
