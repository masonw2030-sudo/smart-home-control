"""Forma's loopback-only account server. Run with python3 server.py."""
import hashlib
import hmac
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import sqlite3
import time
import sys
import webbrowser
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock

ROOT = Path(__file__).resolve().parent
DATA = Path.home() / ".forma"
CLIENT = os.getenv("GOOGLE_CLIENT_ID", "").strip()
STATIC = {"mark.svg", "layers.svg", "style.css", "app.js", "model.js", "devices.js", "account.js", "login.js"}


def password_hash(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=3,
                          maxmem=64 * 1024 * 1024)


def google_identity(token, client):
    from google.oauth2.id_token import verify_oauth2_token
    from google.auth.transport.requests import Request
    claims = verify_oauth2_token(token, Request(), client)
    if not claims.get("sub") or not claims.get("email_verified"):
        raise ValueError("Invalid identity")
    return "google:" + claims["sub"], claims["email"]


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, obj, mime="application/json", cookie=None):
        raw = obj if isinstance(obj, bytes) else json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        if cookie is not None:
            self.send_header("Set-Cookie", f"forma={cookie}; HttpOnly; SameSite=Strict; Path=/")
        self.end_headers()
        self.wfile.write(raw)

    def error(self, code, message):
        self.reply(code, {"error": message})

    def route(self):
        server = self.server
        host = self.headers.get("Host")
        if host != f"localhost:{server.server_port}":
            return self.error(403, "Open Forma at localhost.")
        cookies = SimpleCookie(self.headers.get("Cookie", ""))
        sid = cookies["forma"].value if "forma" in cookies else ""
        now = time.time()
        server.sessions = {k: v for k, v in server.sessions.items() if v[1] > now}
        user = server.sessions.get(sid, (None,))[0]
        db = server.db
        if self.command == "GET":
            if self.path == "/api/config":
                return self.reply(200, {"client": CLIENT})
            if self.path == "/api/home":
                if not user:
                    return self.error(401, "Sign in again.")
                name, data, version = db.execute(
                    "SELECT name,data,version FROM profiles WHERE id=?", (user,)).fetchone()
                return self.reply(200, dict(name=name, data=json.loads(data), version=version,
                                            session=server.sessions[sid][2]))
            filename = self.path[1:]
            if self.path in ("/", "/index.html"):
                filename = "index.html" if user else "login.html"
            elif filename not in STATIC:
                return self.error(404, "No such page.")
            return self.reply(200, (ROOT / filename).read_bytes(), mimetypes.guess_type(filename)[0])

        if (self.headers.get("Origin") != "http://" + host or
                self.headers.get_content_type() != "application/json"):
            return self.error(403, "Use the local Forma app.")
        try:
            length = int(self.headers["Content-Length"] or 0)
            if not 0 < length <= 1_000_000:
                return self.error(413, "Request size exceeds local limits.")
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError
        except (ValueError, RecursionError):
            return self.error(400, "Invalid JSON.")
        if self.path in ("/api/logout", "/api/home"):
            if not user or body.get("session") != server.sessions[sid][2]:
                return self.error(401, "Session changed. Export your plan and reload.")
            if self.path == "/api/logout":
                del server.sessions[sid]
                return self.reply(200, {}, cookie="")
            data = body.get("data")
            if not isinstance(data, dict) or not isinstance(body.get("version"), int):
                return self.error(400, "Invalid profile.")
            with db:
                count = db.execute("UPDATE profiles SET data=?,version=version+1 "
                                   "WHERE id=? AND version=?",
                                   (json.dumps(data), user, body["version"])).rowcount
            if count != 1:
                return self.error(409, "Changed in another tab. Export and reload.")
            return self.reply(200, {"version": body["version"] + 1})

        server.attempts = [t for t in server.attempts if now - t < 60]
        if len(server.attempts) >= 12:
            return self.error(429, "Too many attempts. Wait one minute.")
        server.attempts.append(now)
        if self.path == "/api/google" and CLIENT:
            try:
                uid, name = google_identity(body.get("credential"), CLIENT)
            except Exception:
                return self.error(401, "Google verification failed. Check setup and try again.")
            with db:
                db.execute("INSERT OR IGNORE INTO profiles(id,name) VALUES(?,?)", (uid, name))
        elif self.path in ("/api/register", "/api/login"):
            name, password = body.get("name"), body.get("password")
            if not isinstance(name, str) or not re.fullmatch(r"[a-zA-Z0-9_.-]{3,32}", name):
                return self.error(400, "Use 3–32 letters, digits, dots, underscores or hyphens.")
            if not isinstance(password, str) or not 12 <= len(password) <= 256:
                return self.error(400, "Use a password of 12–256 characters.")
            uid = "local:" + name.lower()
            if self.path == "/api/register":
                salt = secrets.token_bytes(16)
                try:
                    with db:
                        db.execute("INSERT INTO profiles(id,name,salt,hash) VALUES(?,?,?,?)",
                                   (uid, name, salt, password_hash(password, salt)))
                except sqlite3.IntegrityError:
                    return self.error(409, "Username already registered.")
            else:
                row = db.execute("SELECT salt,hash FROM profiles WHERE id=?", (uid,)).fetchone()
                digest = password_hash(password, row[0] if row else secrets.token_bytes(16))
                if not row or not hmac.compare_digest(row[1], digest):
                    return self.error(401, "Incorrect username or password.")
        else:
            return self.error(404, "Sign-in method unavailable.")
        server.sessions.pop(sid, None)
        key = secrets.token_urlsafe(32)
        server.sessions[key] = (uid, now + 43200, secrets.token_urlsafe(24))
        self.reply(200, {}, cookie=key)

    def do_GET(self):
        self.connection.settimeout(10)
        try:
            with self.server.lock:
                self.route()
        except sqlite3.Error:
            self.error(500, "Database unavailable. Check disk and permissions.")

    do_POST = do_GET


def create_server(data=DATA, port=8050):
    data.mkdir(mode=0o700, parents=True, exist_ok=True)
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.db = sqlite3.connect(data / "profiles.sqlite3", check_same_thread=False)
    server.db.execute("CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, name TEXT,"
                      "salt BLOB,hash BLOB,data TEXT DEFAULT '{}',version INTEGER DEFAULT 0)")
    server.lock = Lock()
    server.sessions = {}
    server.attempts = []
    return server


if __name__ == "__main__":
    os.umask(0o077)
    if CLIENT:
        import google.oauth2.id_token
        import google.auth.transport.requests
    with create_server() as server:
        print("Open http://localhost:8050")
        if "--open" in sys.argv:
            webbrowser.open("http://localhost:8050")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.db.close()
