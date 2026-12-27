"""Per-OS-user household profiles and optional, profile-scoped device credentials."""
import base64
import time
import hashlib
import json
import secrets

try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.exceptions import InvalidTag
except ImportError:
    AESGCM = None

import vendor
from nearby import private


class HouseholdError(ValueError):
    pass


def setup(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS device_access (profile TEXT PRIMARY KEY, mode TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS members (profile TEXT PRIMARY KEY, owner TEXT, colour TEXT);
        CREATE TABLE IF NOT EXISTS resumable (
            handle BLOB PRIMARY KEY, owner TEXT, profile TEXT, deadline REAL, expires REAL, wrapped BLOB
        );
        CREATE TABLE IF NOT EXISTS remembered (slot INTEGER PRIMARY KEY, owner TEXT);
        CREATE TABLE IF NOT EXISTS credentials (
            profile TEXT, provider TEXT, endpoint TEXT, secret BLOB,
            PRIMARY KEY(profile,provider,endpoint)
        );
    """)


def configured(db):
    return bool(db.execute("SELECT 1 FROM profiles LIMIT 1").fetchone())


def remembered(db):
    item=db.execute("SELECT name FROM remembered JOIN profiles ON owner=id WHERE slot=1").fetchone()
    return item[0] if item else ""


def remember(db,uid,enabled):
    with db:
        if enabled:
            db.execute("INSERT OR REPLACE INTO remembered VALUES(1,?)",(uid,))
        else:
            db.execute("DELETE FROM remembered WHERE owner=?",(uid,))


def owner(db,user):
    result=db.execute("SELECT owner FROM members WHERE profile=?",(user,)).fetchone()
    return result[0] if result else user


def access(db,user):
    row=db.execute("SELECT mode FROM device_access WHERE profile=?",(user,)).fetchone()
    return row[0] if row else "control"


def set_access(db,user,mode):
    if mode not in ("control","monitor","none"):
        raise HouseholdError("Choose a device access level.")
    db.execute("INSERT OR REPLACE INTO device_access VALUES(?,?)",(user,mode))


def people(db,root):
    rows=db.execute("""SELECT p.id,p.name,m.colour FROM profiles p
        LEFT JOIN members m ON m.profile=p.id WHERE p.id=? OR m.owner=?
        ORDER BY p.id!=?, p.rowid""",(root,root,root))
    return [dict(id=key,name=name,colour=colour or 'blue',main=key==root,access=access(db,key)) for key,name,colour in rows]


def edit(db,user,body):
    root=owner(db,user)
    if root!=user:
        raise HouseholdError("Switch to the main profile first.")
    name=body.get("name")
    colour=body.get("colour")
    if not isinstance(name,str) or not 1<=len(name.strip())<=32 or not name.isprintable():
        raise HouseholdError("Choose a name up to 32 characters.")
    if colour not in ("blue","rose","mint","gold","violet","sky"):
        raise HouseholdError("Choose a profile colour.")
    name=name.strip()
    key=body.get("id")
    choices=people(db,root)
    if key is not None and not any(x["id"]==key and not x["main"] for x in choices):
        raise HouseholdError("Choose a household profile.")
    if any(x["name"].casefold()==name.casefold() and x["id"]!=key for x in choices):
        raise HouseholdError("That profile name is already in use.")
    with db:
        if key is None:
            if len(choices)>=12:
                raise HouseholdError("This household already has 12 profiles.")
            key="person:"+secrets.token_hex(16)
            db.execute("INSERT INTO profiles(id,name) VALUES(?,?)",(key,name))
            db.execute("INSERT INTO members VALUES(?,?,?)",(key,root,colour))
        else:
            db.execute("UPDATE profiles SET name=? WHERE id=?",(name,key))
            db.execute("UPDATE members SET colour=? WHERE profile=?",(colour,key))
        set_access(db,key,body.get("access",access(db,key)))
    return dict(people=people(db,root))


def derive(password,salt):
    # Separate from the stored login verifier. Only unlocked in a local session.
    return hashlib.scrypt(password.encode(),salt=b"forma-vault-v1/"+salt,n=2**15,r=8,p=3,
                          dklen=32,maxmem=64*1024*1024)


def associated(profile,provider,endpoint):
    return json.dumps(["forma-vault-v1",profile,provider,endpoint],separators=(",",":")).encode()


def seal(key,identity,raw):
    nonce=secrets.token_bytes(12)
    return nonce+AESGCM(key).encrypt(nonce,raw,associated(*identity))


def unseal(key,identity,blob):
    if not AESGCM or key is None:
        raise HouseholdError("Unlock a local account with device key support first.")
    try:
        return AESGCM(key).decrypt(blob[:12],blob[12:],associated(*identity))
    except (InvalidTag,ValueError,TypeError):
        raise HouseholdError("Could not unlock this saved key. Check the account and saved data.") from None


def rotate(db,root,old,new):
    # Part of the password-change transaction, including every household profile.
    for person in people(db,root):
        uid=person["id"]
        for provider,endpoint,blob in db.execute("SELECT provider,endpoint,secret FROM credentials WHERE profile=?",(uid,)).fetchall():
            identity=uid,provider,endpoint
            value=seal(new,identity,unseal(old,identity,blob))
            db.execute("UPDATE credentials SET secret=? WHERE profile=? AND provider=? AND endpoint=?",(value,*identity))


def value_id(profile,body):
    provider=body.get("provider")
    if not isinstance(provider,str) or provider not in (*vendor.HOSTS,"openhab","ha","samsung"):
        raise HouseholdError("Unsupported key provider.")
    endpoint=""
    if provider=="ha":
        endpoint=body.get("url")
        if (not isinstance(endpoint,str) or len(endpoint)>512 or not endpoint.startswith("https://")
                or any(c in endpoint for c in ("?","#","@","\\"))):
            raise HouseholdError("Save Home Assistant keys only for a trusted HTTPS server.")
    if provider in ("openhab","samsung"):
        endpoint=body.get("address")
        if body.get("tls") is not True or not private(endpoint):
            raise HouseholdError("Choose HTTPS and a private device address.")
    return profile,provider,endpoint


def saved(db,profile):
    return [dict(provider=p,endpoint=e) for p,e in db.execute(
        "SELECT provider,endpoint FROM credentials WHERE profile=? ORDER BY provider,endpoint",(profile,))]


def read(db,profile,key,body):
    identity=value_id(profile,body)
    row=db.execute("SELECT secret FROM credentials WHERE profile=? AND provider=? AND endpoint=?",identity).fetchone()
    if not row:
        raise HouseholdError("No saved key for this connection.")
    return json.loads(unseal(key,identity,row[0]))


def vault(db,profile,key,body):
    action=body.get("action")
    identity=value_id(profile,body)
    if action=="forget":
        with db:
            db.execute("DELETE FROM credentials WHERE profile=? AND provider=? AND endpoint=?",identity)
    elif action=="use" and identity[1]=="ha":
        # Only Home Assistant's direct, browser-side WebSocket needs a token.
        return read(db,profile,key,body)
    elif action=="save":
        if key is None or not AESGCM:
            raise HouseholdError("Use a local account with device key support.")
        values={}
        for field in (("access","secret") if identity[1]=="switchbot" else ("access",)):
            value=body.get(field)
            if not isinstance(value,str) or not 1<=len(value.strip())<=8192 or not value.isprintable():
                raise HouseholdError("Enter a valid credential.")
            values[field]=value.strip()
        if identity[1]=="samsung":
            pin=body.get("fingerprint")
            if not isinstance(pin,str) or len(pin)!=64 or set(pin)-set("0123456789abcdef"):
                raise HouseholdError("Check the TV certificate first.")
            values["tvPin"]=pin
        if len(saved(db,profile))>=64 and not db.execute(
                "SELECT 1 FROM credentials WHERE profile=? AND provider=? AND endpoint=?",identity).fetchone():
            raise HouseholdError("Remove an unused saved key first.")
        blob=seal(key,identity,json.dumps(values).encode())
        with db:
            db.execute("INSERT OR REPLACE INTO credentials VALUES(?,?,?,?)",(*identity,blob))
    else:
        raise HouseholdError("This key operation is unavailable.")
    return dict(keys=saved(db,profile))

# Resume only a still-valid local session. No hardware IDs or permanent bearer tokens.
# The random 32-byte browser cookie is required as well as this computer's database.
def handle(sid):
    return hashlib.sha256(sid.encode()).digest()


def revoke(server,sid):
    server.resumable.discard(sid)
    if sid and not sid.startswith("guest:"):
        with server.db:
            server.db.execute("DELETE FROM resumable WHERE handle=?",(handle(sid),))


def retain(server,sid):
    if AESGCM is None or sid not in server.unlocked:return
    user,expiry,_=server.sessions[sid]
    deadline=min(expiry,server.inactivity.get(sid,(0,expiry))[1])
    identity=user,str(float(deadline)),str(float(expiry))
    payload=seal(base64.urlsafe_b64decode(sid+"="),identity,server.unlocked[sid])
    root=owner(server.db,user)
    with server.db:
        server.db.execute("DELETE FROM resumable WHERE deadline<=?",(time.time(),))
        server.db.execute("INSERT OR REPLACE INTO resumable VALUES(?,?,?,?,?,?)",
                           (handle(sid),root,user,deadline,expiry,payload))
    server.resumable.add(sid)


def resume(server,sid):
    if not sid or not AESGCM:return
    row=server.db.execute("SELECT owner,profile,deadline,expires,wrapped FROM resumable WHERE handle=?",(handle(sid),)).fetchone()
    if not row:return
    root,user,deadline,expiry,payload=row
    if time.time()>=min(deadline,expiry) or owner(server.db,user)!=root:
        revoke(server,sid)
        return
    try:
        key=unseal(base64.urlsafe_b64decode(sid+"="),(user,str(deadline),str(expiry)),payload)
    except HouseholdError:
        revoke(server,sid)
        return
    row=server.db.execute("SELECT minutes FROM security WHERE owner=?",(root,)).fetchone()
    idle=row[0] if row else 15
    server.sessions[sid]=(user,expiry,secrets.token_urlsafe(24))
    if idle:server.inactivity[sid]=(idle,deadline)
    server.unlocked[sid]=key
    server.resumable.add(sid)
