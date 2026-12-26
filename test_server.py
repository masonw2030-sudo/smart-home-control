import http.client
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

import server


class ProfileTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.server = server.create_server(Path(temp.name), 0)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.db.close)
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.cookie = ""
        self.user = {"name": "alex", "password": "only-for-testing"}

    def call(self, path, data=None, expected=200, origin=None, guest=None):
        port = self.server.server_port
        conn = http.client.HTTPConnection("localhost", port, timeout=5)
        headers = {"Origin": origin or f"http://localhost:{port}",
                   "Content-Type": "application/json", "Cookie": self.cookie}
        if guest is not None:
            headers["X-Forma-Guest"] = guest
        conn.request("GET" if data is None else "POST", path,
                     None if data is None else json.dumps(data), headers)
        response = conn.getresponse()
        if response.getheader("Set-Cookie"):
            self.cookie = response.getheader("Set-Cookie").split(";")[0]
        raw = response.read()
        conn.close()
        self.assertEqual(response.status, expected, raw)
        return json.loads(raw) if path.startswith("/api/") else raw

    def test_guest_never_touches_a_saved_profile(self):
        self.assertIn(b'Continue as guest', self.call('/'))
        self.assertIn(b'account.js', self.call('/guest'))
        self.call('/api/guest',{},403,origin='https://example.org')
        self.call('/api/register', self.user)
        original = self.call('/api/home')
        cookie = self.cookie
        total = self.server.db.total_changes
        first = self.call('/api/guest',{})
        second = self.call('/api/guest',{})
        self.assertNotEqual(first['guestKey'],second['guestKey'])
        self.assertEqual(cookie,self.cookie)
        key = first['guestKey']
        self.assertEqual(self.call('/api/session',guest=key)['session'],first['session'])
        self.assertEqual(self.call('/api/materials',guest=key),[])
        self.call('/api/home',expected=403,guest=key)
        for path in ('home','revisions','revision','idle','password','quit','register'):
            self.call('/api/'+path,{'session':first['session']},403,guest=key)
        self.call('/api/active',{'session':second['session']},401,guest=key)
        with patch.object(server.bridges.Source,'request',return_value={'on':True,'bri':88}):
            self.call('/api/device',dict(action='connect',provider='wled',address='192.168.1.29',
                                          session=first['session']),guest=key)
        self.assertTrue(self.server.bridges['guest:'+key])
        self.call('/api/logout',{'session':first['session']},guest=key)
        self.assertNotIn('guest:'+key,self.server.bridges)
        self.call('/api/session',expected=401,guest=key)
        self.assertEqual(self.cookie,cookie)
        self.assertEqual(self.call('/api/home'),original)
        self.assertEqual(self.server.db.total_changes,total)

    def test_login_identifier_cookie_and_bad_password(self):
        account=dict(self.user,name='  Visitor+Home@Example.org  ')
        result=self.call('/api/register',account)
        self.assertTrue(self.cookie.startswith('forma_'+str(self.server.server_port)+'='))
        self.cookie='bad name=oops; forma=other; '+self.cookie
        self.assertEqual(self.call('/api/session')['session'],result['session'])
        self.call('/api/logout',result)
        account['name']='visitor+home@example.org'
        self.call('/api/register',account,409)
        self.call('/api/login',dict(account,password='not-the-right-password'),401)
        self.call('/api/login',account)
        self.assertEqual(self.call('/api/home')['name'],'Visitor+Home@Example.org')
        self.call('/api/register',dict(account,name='Guest Studio'),409)
        self.call('/api/register',dict(account,name='x@'),400)

    def test_accounts(self):
        self.assertIn(b"login.js", self.call("/"))
        self.call("/api/home", expected=401)
        self.call("/api/register", self.user, 403, "https://example.org")
        self.call("/api/register", self.user)
        self.assertIn(b"account.js", self.call("/"))
        self.call("/api/register", self.user, 409)
        first = self.call("/api/home")
        first["data"] = {"layout": "office"}
        self.call("/api/home", first)
        self.call("/api/home", first, 409)
        self.call("/api/logout", first)
        self.call("/api/home", expected=401)
        self.call("/api/login", dict(self.user, password="wrong-password"), 401)
        self.call("/api/register", dict(self.user, name="other"),409)
        sign=self.call('/api/login',self.user)
        person=self.call('/api/people',dict(sign,name="other",colour="rose"))['people'][1]
        self.call('/api/switch',dict(sign,id=person['id']))
        self.assertEqual(self.call("/api/home")["data"], {})
        self.call("/api/home", first, 401)
        self.call("/api/login", self.user)
        self.assertEqual(self.call("/api/home")["data"], first["data"])
        self.call("/profiles.sqlite3", expected=404)

    def test_layout_history_has_owners_and_a_limit(self):
        self.call("/api/register", self.user)
        state = self.call("/api/home")
        for i in range(server.HISTORY + 4):
            plan = {"floors": [{"rooms": [{"name": str(i)}]}]}
            state["data"][server.PLAN] = json.dumps(plan)
            state.update(self.call("/api/home", state))
        before = self.call("/api/revisions", state)["items"]
        self.assertEqual(len(before), server.HISTORY)
        state["data"]["preference"] = True
        state.update(self.call("/api/home", state))
        self.assertEqual(before, self.call("/api/revisions", state)["items"])
        version = before[0]["version"]
        previous = self.call("/api/revision", dict(state, version=version))
        self.assertEqual(json.loads(previous["layout"])["floors"][0]["rooms"][0]["name"], str(version-1))
        person=self.call('/api/people',dict(state,name="sandy",colour="blue"))['people'][1]
        self.call('/api/switch',dict(state,id=person['id']))
        second = self.call("/api/home")
        self.assertEqual(self.call("/api/revisions", second)["items"], [])
        self.call("/api/revision", dict(second, version=version), 404)
        self.call("/api/revisions", state, 401)

    def test_bad_layout_preserves_existing_record(self):
        self.call("/api/register", self.user)
        state = self.call("/api/home")
        for layout in ('bad json', '{"floors": []}', 'x' * 500001, 12):
            self.call("/api/home", dict(state, data={server.PLAN: layout}), 400)
        self.assertEqual(state, self.call("/api/home"))

    def test_inactivity_excludes_background_reads(self):
        self.call('/api/register', self.user)
        tag = self.call('/api/home')['session']
        self.call('/api/idle', dict(session=tag, minutes=1), 400)
        start=server.time.time()
        self.call('/api/idle', dict(session=tag, minutes=5))
        with patch.object(server.time, "time", return_value=start+200):
            self.call('/api/active', dict(session=tag))
        with patch.object(server.time, "time", return_value=start+410):
            self.call('/api/session')
        with patch.object(server.time, "time", return_value=start+510):
            self.call('/api/home', expected=401)

    def test_local_password_change(self):
        self.call("/api/register", self.user)
        first = self.cookie
        self.cookie = ""
        self.call("/api/login", self.user)
        state = self.call("/api/home")
        change = dict(self.user, newPassword="a-longer-test-password", session=state["session"])
        self.call("/api/password", dict(change, password="not-the-right-one"), 401)
        self.call("/api/password", change)
        self.assertNotEqual(state['session'], self.call("/api/session")["session"])
        self.cookie = first
        self.call("/api/session", expected=401)
        self.call("/api/login", self.user, 401)
        self.call("/api/login", dict(self.user, password=change["newPassword"]))
        with patch.object(server.time, "time", return_value=10**10):
            self.call("/api/home", expected=401)

    def test_desktop_exit_and_initial_policy(self):
        self.call("/api/register", self.user)
        state = self.call("/api/home")
        self.assertFalse(state["desktop"])
        self.assertEqual(state["idle"], 15)
        self.assertEqual(state["owner"], "local:alex")
        self.call("/api/quit", state, 404)
        self.server.desktop = True
        self.call("/api/quit", {}, 401)
        self.assertFalse(self.server.quitting)
        self.call("/api/quit", state)
        self.assertTrue(self.server.quitting)
        self.assertFalse(self.server.sessions)
        self.call("/api/home", expected=401)

    def test_offline_library_in_profile_folder(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(server, "ROOT", Path(tmp)/"bundle"):
            folder = Path(tmp)/"materials"
            folder.mkdir()
            sample = dict(id="oak", color="a"*32+".jpg", normal="b"*32+".jpg", rough="c"*32+".jpg")
            (folder/"catalog.json").write_text(json.dumps([sample]))
            with server.create_server(Path(tmp),0) as app:
                self.assertEqual(app.materials,[sample])
                self.assertIn("oak.jpg",app.images)
                self.assertEqual(app.material_root,folder)
                app.db.close()

    @patch.object(server, "CLIENT", "test")
    @patch.object(server, "google_identity")
    def test_google_boundary(self, verify):
        verify.side_effect = ValueError()
        self.call("/api/google", {"credential": "invalid"}, 401)
        verify.side_effect = None
        verify.return_value = ("google:123", "test@example.org")
        self.call("/api/google", {"credential": "test"})
        verify.assert_called_with("test", "test")
        self.assertEqual(self.call("/api/home")["name"], "test@example.org")


if __name__ == "__main__":
    unittest.main()
