"""Local-only Forma server. All state lives under the current user's home directory."""
import argparse
import bridges
import household
import updates
from contextlib import contextmanager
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
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import RLock, Lock
from collections import deque

ROOT = Path(__file__).resolve().parent
DATA = Path.home() / ".forma"
CLIENT = os.getenv("GOOGLE_CLIENT_ID", "").strip()
STATIC = {
    "mark.svg", "layers.svg", "style.css", "app.js", "model.js", "devices.js",
    "account.js", "login.js", "studio.js", "studio.css", "controls.js", "surfaces.js", "bluetooth.js", "nearby.js", "audio.js", "connect.css", "catalogue.js", "panels.js", "panels.css", "household.js", "household.css", "updates.js",
}
PLAN = "forma.plan.v1"
MAX_BODY = 2_000_000
MAX_PLAN = 500_000
HISTORY = 15
SESSION_SECONDS = 12 * 3600
DEFAULT_IDLE_MINUTES = 15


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


class Problem(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def integer(value):
    return type(value) is int and 0 <= value < 2**63 - 1


def plan_summary(text):
    try:
        if not isinstance(text, str) or len(text.encode()) > MAX_PLAN:
            raise ValueError
        plan = json.loads(text)
        floors = plan["floors"]
        if not isinstance(floors, list) or not 1 <= len(floors) <= 100:
            raise ValueError
        if not all(isinstance(f["rooms"], list) for f in floors):
            raise ValueError
        return {"floors": len(floors), "rooms": sum(len(f["rooms"]) for f in floors)}
    except (ValueError, TypeError, KeyError, RecursionError):
        raise Problem(400, "Invalid layout or layout over 500 KB.") from None


def save_profile(db, user, body):
    """Only archive replaced layouts. Device-only writes never evict floor plans."""
    data, version = body.get("data"), body.get("version")
    if not isinstance(data, dict) or not integer(version):
        raise Problem(400, "Invalid profile.")
    if PLAN in data:
        plan_summary(data[PLAN])
    encoded = json.dumps(data, allow_nan=False, separators=(",", ":"))
    with db:
        row = db.execute("SELECT data FROM profiles WHERE id=? AND version=?",
                         (user, version)).fetchone()
        if not row:
            raise Problem(409, "Another tab saved a newer version.")
        previous = json.loads(row[0]).get(PLAN)
        if previous and previous != data.get(PLAN):
            db.execute("INSERT INTO revisions VALUES (?,?,?,?)",
                       (user, version, time.time(), previous))
            db.execute("""
                DELETE FROM revisions WHERE owner=? AND version NOT IN (
                    SELECT version FROM revisions WHERE owner=? ORDER BY version DESC LIMIT ?
                )
            """, (user, user, HISTORY))
        result = db.execute("UPDATE profiles SET data=?,version=version+1 "
                            "WHERE id=? AND version=?", (encoded, user, version))
        if not result.rowcount:
            raise Problem(409, "Another tab saved a newer version.")
    return {"version": version + 1}


def list_revisions(db, user):
    items = []
    for version, stamp, layout in db.execute(
        "SELECT version,saved,layout FROM revisions WHERE owner=? ORDER BY version DESC", (user,)
    ):
        try:
            items.append({"version": version, "saved": stamp, **plan_summary(layout)})
        except Problem:
            continue
    return {"items": items}


def sweep_sessions(s):
    now = time.time()
    s.sessions = {sid: value for sid, value in s.sessions.items()
                  if value[1] > now and s.inactivity.get(sid, (0, now+1))[1] > now}
    s.inactivity = {k:v for k,v in s.inactivity.items() if k in s.sessions}
    for key in s.resumable-set(s.sessions):
        household.revoke(s,key)
    s.unlocked={k:v for k,v in s.unlocked.items() if k in s.sessions}
    # Keep the per-session registry live for requests waiting on device I/O.
    # Replacing the inner dict could detach a pending disconnect or rollback.
    cutoff = time.monotonic() - bridges.IDLE_LIMIT
    for sid, links in list(s.bridges.items()):
        if sid not in s.sessions:
            bridges.release_links(s.bridges.pop(sid))
            continue
        for key, source in list(links.items()):
            if source.last_used <= cutoff:
                bridges.release(links.pop(key))
    s.found={sid:{key:item for key,item in values.items() if item[0]>time.monotonic()}
             for sid,values in s.found.items() if sid in s.sessions}
    while s.connections and now - s.connections[0] > 60:
        s.connections.popleft()


class LocalServer(ThreadingHTTPServer):
    def service_actions(self):
        # Expire inactive sessions and device credentials even with no page open.
        if self.lock.acquire(blocking=False):
            try:
                sweep_sessions(self)
            finally:
                self.lock.release()


class Handler(BaseHTTPRequestHandler):
    # No access log. Credentials and layouts don't belong in terminal output.
    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(12)
        self.cookie = None

    def reply(self, code, obj, mime="application/json"):
        raw = obj if isinstance(obj, (bytes, updates.DiskAsset)) else json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("Cross-Origin-Opener-Policy", "same-origin-allow-popups")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        if mime == "text/html":
            google = " https://accounts.google.com" if CLIENT and (self.path=="/login.html" or raw is self.server.updates.files.get("login.html")) else ""
            self.send_header("Content-Security-Policy", (
                "default-src 'self'; object-src 'none'; base-uri 'none'; "
                "frame-ancestors 'none'; form-action 'self'; img-src 'self' data: blob:; media-src 'self' blob:; "
                f"script-src 'self'{google}; style-src 'self' 'unsafe-inline'{google}; "
                f"connect-src 'self' ws: wss:{google}; frame-src 'self'{google}"
            ))
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        if self.cookie is not None:
            expire = "" if self.cookie else "; Max-Age=0"
            if self.cookie and self.cookie in self.server.resumable:
                expire="; Max-Age="+str(max(0,int(self.server.sessions.get(self.cookie,(None,0))[1]-time.time())))
            self.send_header("Set-Cookie", f"forma_{self.server.server_port}={self.cookie}; HttpOnly; SameSite=Strict; Path=/{expire}")
        self.end_headers()
        if isinstance(raw, updates.DiskAsset):raw.write_to(self.wfile)
        else:self.wfile.write(raw)

    def request_body(self, host):
        if self.headers.get("Origin") != "http://" + host or self.headers.get_content_type() != "application/json":
            raise Problem(403, "Use the local Forma app.")
        length = int(self.headers.get("Content-Length", "0"))
        if not 0 < length <= MAX_BODY:
            raise Problem(413, "Request size exceeds local limits.")
        body = json.loads(self.rfile.read(length))
        if not isinstance(body, dict):
            raise Problem(400, "Invalid JSON.")
        return body

    def revoke_device_sessions(self,user):
        s=self.server
        for key,entry in list(s.sessions.items()):
            if entry[0]==user:
                del s.sessions[key]
        with s.db:
            s.db.execute("DELETE FROM resumable WHERE profile=?",(user,))
        sweep_sessions(s)

    def session(self, sid):
        s = self.server
        sweep_sessions(s)
        return s.sessions.get(sid, (None, None, None))

    def get(self, sid):
        s = self.server
        with s.lock:
            user, expiry, tag = self.session(sid)
            if not user and self.path in ("/","/index.html"):
                household.resume(s,sid)
                user,expiry,tag=self.session(sid)
            if self.path == "/api/config":
                return {"client": CLIENT, "desktop": s.desktop, "configured":household.configured(s.db),
                        "resume":bool(household.AESGCM),"remembered":household.remembered(s.db)}
            if self.path == "/api/materials" or self.path.startswith("/materials/"):
                if not user:
                    raise Problem(401, "Sign in again.")
                if self.path=="/api/materials":
                    return s.materials
                filename=self.path[len("/materials/"):]
                if filename not in s.images:
                    raise Problem(404,"Unknown material.")
                return s.material_root/filename
            if self.path in ("/api/home", "/api/session"):
                if not user:
                    raise Problem(401, "Sign in again.")
                if self.path == "/api/session":
                    return {"session": tag, "expires": expiry}
                name, data, version = s.db.execute(
                    "SELECT name,data,version FROM profiles WHERE id=?", (user,)).fetchone()
                root=household.owner(s.db,user)
                return dict(tvKeys=True,people=household.people(s.db,root),main=root==user,access=household.access(s.db,user),
                            guestAccess=household.access(s.db,"guest"),
                            keys=household.saved(s.db,user) if household.access(s.db,user)=="control" else [],
                            vault=bool(s.unlocked.get(sid) and household.AESGCM and household.access(s.db,user)=="control"),
                            owner=user, name=name, data=json.loads(data), version=version, session=tag,
                            provider=root.split(":")[0], expires=expiry,
                            idle=s.inactivity.get(sid,(0,0))[0],materials=len(s.materials),desktop=s.desktop)
        filename = self.path[1:]
        if self.path == "/guest":
            filename = "index.html"
        elif self.path in ("/", "/index.html"):
            filename = "index.html" if user else "login.html"
        elif filename not in STATIC or not (ROOT / filename).is_file():
            raise Problem(404, "No such page.")
        files=s.updates.files
        return files[filename] if filename in files else (ROOT / filename).read_bytes()

    def authenticate(self, sid, body):
        s = self.server
        now = time.time()
        s.attempts = [t for t in s.attempts if now - t < 60]
        if len(s.attempts) >= 12:
            raise Problem(429, "Too many attempts. Wait one minute.")
        s.attempts.append(now)
        vault_key=None
        if self.path == "/api/google" and CLIENT:
            try:
                uid, name = google_identity(body.get("credential"), CLIENT)
            except Exception:
                raise Problem(401, "Google verification failed. Check setup and try again.") from None
            if household.configured(s.db) and not s.db.execute("SELECT 1 FROM profiles WHERE id=?",(uid,)).fetchone():
                raise Problem(409,"This computer has a main account. Sign in with it to add a profile.")
            with s.db:
                s.db.execute("INSERT OR IGNORE INTO profiles(id,name) VALUES(?,?)", (uid, name))
        elif self.path in ("/api/register", "/api/login", "/api/password"):
            change = self.path == "/api/password"
            if change:
                uid, _, tag = self.session(sid)
                if not uid or tag != body.get("session") or not uid.startswith("local:"):
                    raise Problem(401, "Sign in to a local profile first.")
            else:
                name = body.get("name")
                name = name.strip() if isinstance(name, str) else ""
                username = re.fullmatch(r"[A-Za-z0-9_. -]{3,32}", name)
                email = len(name) <= 254 and re.fullmatch(
                    r"[A-Za-z0-9_.+-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+", name)
                if not username and not email:
                    raise Problem(400, "Enter an email address or a username with 3–32 letters, digits, spaces, dots, underscores or hyphens.")
                uid = "local:" + name.lower()
            password = body.get("password")
            if not isinstance(password, str) or not 12 <= len(password) <= 256:
                raise Problem(400, "Use a password of 12–256 characters.")
            if self.path == "/api/register" and household.configured(s.db):
                raise Problem(409,"This computer already has a main account. Sign in and choose Household profiles.")
            if self.path != "/api/register":
                row = s.db.execute("SELECT salt,hash FROM profiles WHERE id=?", (uid,)).fetchone()
                digest = password_hash(password, row[0] if row else secrets.token_bytes(16))
                if not row or not hmac.compare_digest(row[1], digest):
                    raise Problem(401, "Incorrect username or password.")
                salt=row[0]
            if change:
                new = body.get("newPassword")
                if not isinstance(new, str) or not 12 <= len(new) <= 256 or new == password:
                    raise Problem(400, "Choose a different password of 12–256 characters.")
                old=household.derive(password,salt)
                salt=secrets.token_bytes(16)
                vault_key=household.derive(new,salt)
                with s.db:
                    household.rotate(s.db,uid,old,vault_key)
                    s.db.execute("DELETE FROM resumable WHERE owner=?",(uid,))
                    s.db.execute("UPDATE profiles SET salt=?, hash=? WHERE id=?",
                                 (salt, password_hash(new, salt), uid))
                s.sessions = {k: v for k, v in s.sessions.items() if household.owner(s.db,v[0]) != uid}
            elif self.path == "/api/register":
                salt = secrets.token_bytes(16)
                try:
                    with s.db:
                        s.db.execute("INSERT INTO profiles(id,name,salt,hash) VALUES(?,?,?,?)",
                                     (uid, name, salt, password_hash(password, salt)))
                except sqlite3.IntegrityError:
                    raise Problem(409, "Username already registered.") from None
            if not change:
                vault_key=household.derive(password,salt)
                household.remember(s.db,uid,body.get("remember") is True)
        else:
            raise Problem(404, "Sign-in method unavailable.")
        s.attempts.pop()
        household.revoke(s,sid)
        s.sessions.pop(sid, None)
        sweep_sessions(s)
        self.cookie = secrets.token_urlsafe(32)
        tag = secrets.token_urlsafe(24)
        s.sessions[self.cookie] = (uid, time.time() + SESSION_SECONDS, tag)
        if vault_key:
            s.unlocked[self.cookie]=vault_key
        row=s.db.execute("SELECT minutes FROM security WHERE owner=?", (uid,)).fetchone()
        idle = row[0] if row else DEFAULT_IDLE_MINUTES
        if idle:
            s.inactivity[self.cookie]=(idle,time.time()+60*idle)
        if self.path in ("/api/register","/api/login") and body.get("resume") is True:
            household.retain(s,self.cookie)
        return {"session": tag, "expires": s.sessions[self.cookie][1], "idle": idle,
                "choose":len(household.people(s.db,uid))>1}

    def post(self, sid, body):
        s = self.server
        if self.path == "/api/guest":
            # Per-tab capability, never a profile or browser cookie.
            sweep_sessions(s)
            if sum(1 for key in s.sessions if key.startswith("guest:")) >= 64:
                raise Problem(429, "Close unused guest tabs and try again in a few minutes.")
            key = secrets.token_urlsafe(32)
            token = secrets.token_urlsafe(24)
            expires = time.time() + SESSION_SECONDS
            s.sessions["guest:" + key] = ("guest", expires, token)
            s.inactivity["guest:" + key] = (DEFAULT_IDLE_MINUTES, time.time() + DEFAULT_IDLE_MINUTES*60)
            return dict(guestKey=key,access=household.access(s.db,"guest"), session=token, expires=expires, idle=DEFAULT_IDLE_MINUTES,
                        materials=len(s.materials))
        if self.path in ("/api/login", "/api/register", "/api/google", "/api/password"):
            return self.authenticate(sid, body)
        user, _, tag = self.session(sid)
        if not user or tag != body.get("session"):
            raise Problem(401, "Session changed. Export your plan and reload.")
        if self.path == "/api/people":
            result=household.edit(s.db,user,body)
            if body.get("id"):
                self.revoke_device_sessions(body["id"])
            return result
        if self.path == "/api/guest-access":
            if household.owner(s.db,user)!=user:
                raise Problem(403,"Main profile required.")
            with s.db:
                household.set_access(s.db,"guest",body.get("access"))
            self.revoke_device_sessions("guest")
            return {"access":household.access(s.db,"guest")}
        if household.access(s.db,user)!="control" and self.path in ("/api/switch","/api/vault","/api/idle","/api/quit"):
            raise Problem(403,"Sign out and sign in again with the main account.")
        if self.path == "/api/switch":
            root=household.owner(s.db,user)
            target=body.get("id")
            if not any(p["id"]==target for p in household.people(s.db,root)):
                raise Problem(403,"Choose a profile in this household.")
            # Rotate both browser and request capabilities. Old tabs lose write and control access.
            self.cookie=secrets.token_urlsafe(32)
            new_tag=secrets.token_urlsafe(24)
            s.sessions[self.cookie]=(target,s.sessions[sid][1],new_tag)
            if sid in s.inactivity:
                s.inactivity[self.cookie]=s.inactivity[sid]
            if sid in s.unlocked:
                s.unlocked[self.cookie]=s.unlocked.pop(sid)
            if sid in s.resumable:household.retain(s,self.cookie)
            del s.sessions[sid]
            sweep_sessions(s)
            return {"session":new_tag}
        if self.path == "/api/vault":
            return household.vault(s.db,user,s.unlocked.get(sid),body)
        if self.path == "/api/idle":
            user=household.owner(s.db,user)
            minutes=body.get("minutes")
            if not integer(minutes) or minutes not in (0,5,15,30,60):
                raise Problem(400,"Choose an available lock time.")
            with s.db:
                s.db.execute("INSERT OR REPLACE INTO security VALUES(?,?)",(user,minutes))
            for key,record in s.sessions.items():
                if household.owner(s.db,record[0])!=user:
                    continue
                if minutes:
                    s.inactivity[key]=(minutes,time.time()+60*minutes)
                else:
                    s.inactivity.pop(key,None)
                if key in s.resumable:household.retain(s,key)
            return {"idle":minutes}
        if self.path == "/api/active":
            if sid in s.inactivity:
                minutes=s.inactivity[sid][0]
                s.inactivity[sid]=(minutes,time.time()+60*minutes)
                if sid in s.resumable:household.retain(s,sid)
            return {}
        if self.path == "/api/quit" and s.desktop:
            for key in list(s.resumable):household.revoke(s,key)
            s.sessions.clear()
            s.unlocked.clear()
            for links in s.bridges.values():
                bridges.release_links(links)
            s.bridges.clear()
            s.inactivity.clear()
            self.cookie = ""
            s.quitting = True
            return {}
        if self.path == "/api/logout":
            del s.sessions[sid]
            household.revoke(s,sid)
            s.unlocked.pop(sid,None)
            bridges.release_links(s.bridges.pop(sid,{}))
            s.inactivity.pop(sid,None)
            if user != "guest":
                self.cookie = ""
            return {}
        if self.path == "/api/home":
            return save_profile(s.db, user, body)
        if self.path == "/api/revisions":
            return list_revisions(s.db, user)
        if self.path == "/api/revision" and integer(body.get("version")):
            row = s.db.execute("SELECT layout FROM revisions WHERE owner=? AND version=?",
                               (user, body["version"])).fetchone()
            if row:
                return {"layout": row[0]}
        raise Problem(404, "No such resource.")

    def do_GET(self):
        try:
            host = self.headers.get("Host")
            if host != f"localhost:{self.server.server_port}":
                raise Problem(403, "Open Forma at localhost.")
            if self.path in ("/","/api/config","/api/session","/api/active","/api/home","/api/login"):
                self.server.last_page = time.monotonic()
            guest_key = self.headers.get("X-Forma-Guest")
            if guest_key is not None:
                # Guest requests never fall back to an account in another tab.
                if self.path not in ("/api/session", "/api/device", "/api/active", "/api/materials",
                                     "/api/logout") and not self.path.startswith("/materials/"):
                    raise Problem(403, "This action requires a saved profile.")
                if not re.fullmatch(r"[a-zA-Z0-9_-]{43}", guest_key):
                    raise Problem(401, "Guest session ended.")
                sid = "guest:" + guest_key
            else:
                # All localhost ports share one cookie jar. Ignore other apps and
                # other running copies of Forma, including malformed cookie values.
                cookie_name = f"forma_{self.server.server_port}="
                sid = next((part.strip()[len(cookie_name):] for part in
                            self.headers.get("Cookie", "").split(";")
                            if part.strip().startswith(cookie_name)), "")
                if not re.fullmatch(r"[a-zA-Z0-9_-]{43}", sid):
                    sid = ""
            if self.command == "POST":
                body = self.request_body(host)
                if self.path == "/api/updates":
                    @contextmanager
                    def authorize():
                        with self.server.lock:
                            user,_,tag=self.session(sid)
                            if not user or user=="guest" or tag!=body.get("session") or household.owner(self.server.db,user)!=user:
                                raise Problem(403,"Sign in to the main profile first.")
                            yield
                    result=self.server.updates.run(body,authorize)
                    if result.get("installed"):
                        with self.server.lock:
                            bridges.release_links(self.server.bridges.pop(sid,{}))
                    self.reply(200,result)
                    return
                if self.path == "/api/device":
                    with self.server.lock:
                        user, _, tag=self.session(sid)
                        if not user or tag != body.get("session"):
                            raise Problem(401,"Session changed.")
                        access=household.access(self.server.db,user)
                        action=body.get("action")
                        if access=="none" and action!="disconnect":
                            raise Problem(403,"Device connections are disabled for this profile.")
                        if access=="monitor" and (action in ("send","output","tvcheck") or
                                (action=="connect" and (body.get("monitor") is not True or body.get("provider")=="samsung"))):
                            raise Problem(403,"This profile can only monitor devices.")
                        if body.get("saved") is True:
                            if user=="guest" or body.get("action") not in ("connect","catalog"):
                                raise Problem(403,"Sign in to use a saved key.")
                            credential=household.read(self.server.db,user,self.server.unlocked.get(sid),body)
                            if body.get("provider")=="samsung" and (action!="connect" or
                                    credential["tvPin"]!=body.get("fingerprint")):
                                raise Problem(400,"TV certificate changed. Check the address and pair again without the saved key.")
                            body.update(credential)
                        if body.get("action") in ("connect","catalog","identify","discover","output","tvcheck"):
                            if len(self.server.connections)>=20:
                                raise Problem(429,"Too many new device connections. Wait a minute.")
                            self.server.connections.append(time.time())
                    status, result = bridges.dispatch(self.server, sid, body)
                    if status==200 and action=="connect" and body.get("provider")=="samsung" and body.get("rememberTV") is True:
                        with self.server.lock:
                            current,_,current_tag=self.session(sid)
                            remote=self.server.bridges.get(sid,{}).get(result["id"])
                            if current!=user or current_tag!=tag or not remote:
                                raise Problem(401,"Session changed.")
                            if user!="guest" and remote.token and household.access(self.server.db,user)=="control":
                                try:
                                    result["keys"]=household.vault(self.server.db,user,self.server.unlocked.get(sid),
                                        dict(action="save",provider="samsung",address=remote.address,tls=True,
                                             fingerprint=remote.pin,access=remote.token))["keys"]
                                except (household.HouseholdError,sqlite3.Error) as exc:
                                    result["keyError"]=str(exc) if isinstance(exc,household.HouseholdError) else "Could not save the TV key."
                    self.reply(status, result)
                    return
                with self.server.lock:
                    result = self.post(sid, body)
            else:
                result = self.get(sid)
            if isinstance(result, Path):
                # Stream the selected map outside the database lock.
                if result.is_symlink() or not result.is_file():
                    raise Problem(404,"Material file missing.")
                with result.open("rb") as source:
                    self.send_response(200)
                    self.send_header("Content-Length", str(result.stat().st_size))
                    self.send_header("Content-Type","image/jpeg")
                    self.send_header("Cross-Origin-Resource-Policy","same-origin")
                    self.send_header("X-Content-Type-Options","nosniff")
                    self.send_header("Cache-Control","private, max-age=3600")
                    self.end_headers()
                    while block := source.read(65536):
                        self.wfile.write(block)
                return
            if isinstance(result, (bytes, updates.DiskAsset)):
                mime = "text/html" if self.path in ("/", "/guest") else mimetypes.guess_type(self.path)[0]
                self.reply(200, result, mime or "application/octet-stream")
            else:
                self.reply(200, result)
        except (household.HouseholdError,bridges.DeviceError) as exc:
            self.reply(400, {"error":str(exc)})
        except Problem as exc:
            self.reply(exc.code, {"error": str(exc)})
        except (ValueError, RecursionError):
            self.reply(400, {"error": "Invalid request."})
        except sqlite3.Error:
            self.reply(500, {"error": "Database unavailable. Check disk and permissions."})
        except (ConnectionError, TimeoutError):
            pass

    do_POST = do_GET


def create_server(data=DATA, port=8050, *, online=False):
    data.mkdir(mode=0o700, parents=True, exist_ok=True)
    server = LocalServer(("127.0.0.1", port), Handler)
    server.db = sqlite3.connect(data / "profiles.sqlite3", check_same_thread=False)
    server.db.executescript("""
        CREATE TABLE IF NOT EXISTS profiles (
            id TEXT PRIMARY KEY, name TEXT, salt BLOB, hash BLOB,
            data TEXT DEFAULT '{}', version INTEGER DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS security (owner TEXT PRIMARY KEY, minutes INTEGER);
        CREATE TABLE IF NOT EXISTS revisions (
            owner TEXT, version INTEGER, saved REAL, layout TEXT, PRIMARY KEY(owner,version)
        );
    """)
    server.updates=updates.Manager(data,ROOT,STATIC|{"login.html","index.html"},online)
    server.lock = RLock()
    household.setup(server.db)
    server.resumable=set()
    server.unlocked={}
    server.sessions = {}
    server.bridges = {}
    server.inactivity = {}
    server.connections = deque()
    server.found = {}
    server.browse_lock = Lock()
    server.desktop = False
    server.quitting = False
    server.materials = []
    server.images = set()
    server.material_root = ROOT/"materials"
    if not server.material_root.is_dir() and (data/"materials").is_dir():
        server.material_root = data/"materials"
    catalog = server.material_root/"catalog.json"
    if catalog.is_file():
        try:
            for item in json.loads(catalog.read_text(encoding="utf-8")):
                files=[item[k] for k in ("color","normal","rough")]
                if (not re.fullmatch(r"[a-zA-Z0-9_-]+",item["id"]) or
                        not all(re.fullmatch(r"[a-f0-9]{32}\.jpg",f) for f in files)):
                    continue
                server.images.update(files+[item["id"]+".jpg"])
                server.materials.append(item)
        except (OSError,ValueError,TypeError,KeyError):
            print("Some local materials could not be loaded.")
    server.attempts = []
    return server


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--open", action="store_true", help="Launch the local site in your browser")
    parser.add_argument("--guest", action="store_true", help="Open an empty guest tab with saving disabled")
    parser.add_argument("--port", type=int, default=8050)
    args = parser.parse_args()
    if not hasattr(hashlib, "scrypt"):
        parser.error("This Python is missing scrypt. Install Python 3.12+ from python.org.")
    global CLIENT
    if CLIENT:
        try:
            import google.oauth2.id_token  # noqa: F401
            import google.auth.transport.requests  # noqa: F401
        except ImportError:
            print("Google sign-in disabled. Install requirements-google.txt to enable it.")
            CLIENT = ""
    try:
        server = create_server(port=args.port,online=True)
    except (OSError, sqlite3.Error) as exc:
        parser.error(f"Could not open Forma on port {args.port}. Check running copies and disk access. {exc}")
    with server:
        address = f"http://localhost:{server.server_port}"
        print(f"Forma is running at {address}. Press Ctrl+C to stop.")
        if args.open or args.guest:
            webbrowser.open(address + ("/guest" if args.guest else ""))
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.db.close()


if __name__ == "__main__":
    main()
