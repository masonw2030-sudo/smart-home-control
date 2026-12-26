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

    def call(self, path, data=None, expected=200, origin=None):
        port = self.server.server_port
        conn = http.client.HTTPConnection("localhost", port, timeout=5)
        headers = {"Origin": origin or f"http://localhost:{port}",
                   "Content-Type": "application/json", "Cookie": self.cookie}
        conn.request("GET" if data is None else "POST", path,
                     None if data is None else json.dumps(data), headers)
        response = conn.getresponse()
        if response.getheader("Set-Cookie"):
            self.cookie = response.getheader("Set-Cookie").split(";")[0]
        raw = response.read()
        conn.close()
        self.assertEqual(response.status, expected, raw)
        return json.loads(raw) if path.startswith("/api/") else raw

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
        self.call("/api/register", dict(self.user, name="other"))
        self.assertEqual(self.call("/api/home")["data"], {})
        self.call("/api/home", first, 401)
        self.call("/api/login", self.user)
        self.assertEqual(self.call("/api/home")["data"], first["data"])
        self.call("/profiles.sqlite3", expected=404)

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
