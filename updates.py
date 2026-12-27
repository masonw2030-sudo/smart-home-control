"""Small, atomic updates to the browser UI, anchored to this project's stable GitHub release."""
import codecs
import os
import shutil
import tempfile
import hashlib
import http.client
import json
from pathlib import Path
import re
import sqlite3
import threading
import time
from contextlib import closing

from vendor import tls_context

REPO="masonw2030-sudo/smart-home-control"
BASE="2.4.2"
# Stable 24-file interface contract shared by 2.2 and 2.3. Server-only
# features must probe their capability at runtime before offering controls.
ENGINE="2.2.0"
# Thresholds select storage and compatibility, never the maximum patch size.
INLINE=512*1024
BLOCK=128*1024
STREAM_ENGINE="forma-stream-v1"
RESERVE=32*1024*1024
MARKER="<!-- forma-ui-v1 "
END=" -->"


class UpdateError(Exception):
    pass


def version(text):
    if not isinstance(text,str) or not re.fullmatch(r"(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}",text,re.ASCII):
        raise UpdateError("Unexpected release version.")
    return tuple(map(int,text.split(".")))


class DiskAsset:
    """Verified immutable content, kept outside the SQLite BLOB size limit."""
    def __init__(self,path,size,sha):
        self.path,self.size,self.sha=path,size,sha

    def __len__(self):
        return self.size

    def write_to(self,target):
        with self.path.open('rb') as src:
            shutil.copyfileobj(src,target,BLOCK)


def digest(content):
    return content.sha if isinstance(content,DiskAsset) else hashlib.sha256(content).hexdigest()


def verify_stream(source,size,sha,out=None):
    decoder=codecs.getincrementaldecoder("utf-8")()
    check=hashlib.sha256()
    remaining=size
    while remaining:
        raw=source.read(min(BLOCK,remaining))
        if not raw:raise UpdateError("The update download was interrupted.")
        remaining-=len(raw)
        decoder.decode(raw)
        check.update(raw)
        if out is not None:out.write(raw)
    decoder.decode(b"",final=True)
    if source.read(1) or check.hexdigest()!=sha:
        raise UpdateError("A file failed verification. The current version is unchanged.")


def disk_asset(path,size,sha):
    if path.is_symlink() or not path.is_file() or path.stat().st_size!=size:
        raise UpdateError("Missing or incomplete interface file.")
    with path.open('rb') as src:verify_stream(src,size,sha)
    return DiskAsset(path,size,sha)


def require_space(folder,size):
    if size>shutil.disk_usage(folder).free-RESERVE:
        raise UpdateError("Not enough free disk space for this update. Free some space and try again.")


def describe(files):
    return {name:[len(raw),digest(raw)] for name,raw in sorted(files.items())}


def bundled(root,paths):
    return {name:(root/name).read_bytes().replace(b"\r\n",b"\n") for name in paths}


def manifest(root,paths):
    files=describe(bundled(root,paths))
    # Legacy clients must offer the native patch instead of attempting a
    # download their installed engine cannot verify.
    large=any(v[0]>INLINE for v in files.values()) or sum(v[0] for v in files.values())>3*1024*1024
    return dict(engine=STREAM_ENGINE if large else ENGINE,version=BASE,files=files)


def download(host,path,limit):
    # No redirects, ambient cookies, proxy settings or authenticated requests.
    conn=http.client.HTTPSConnection(host,timeout=6,context=tls_context())
    try:
        conn.request("GET",path,headers={"User-Agent":"Forma-updates","Accept-Encoding":"identity"})
        response=conn.getresponse()
        if response.status!=200:
            raise UpdateError("GitHub could not supply the update. Check again later.")
        raw=response.read(limit+1)
        if len(raw)>limit:
            raise UpdateError("The update exceeded its expected size.")
        return raw
    finally:
        conn.close()


class Manager:
    def __init__(self,data,root,paths,online=False):
        self.data=data
        self.db=data/"interface.sqlite3"
        self.base=bundled(root,paths) if all((root/x).is_file() for x in paths) else {}
        self.files=self.base
        self.current=BASE
        self.lock=threading.Lock()
        self.latest=None
        self.last=0
        self.error=""
        self.online=online
        self.fetch=download
        self.auto=not (data/"manual-updates").is_file()
        if self.db.is_file():
            try:
                self.load()
            except (OSError,sqlite3.Error,ValueError,UpdateError,TypeError,KeyError,AttributeError):
                self.error="The installed interface did not verify. Using the bundled version."

    def validate(self,meta):
        if (not isinstance(meta,dict) or meta.get("engine") not in (ENGINE,STREAM_ENGINE)
                or not re.fullmatch("[0-9a-f]{40}",str(meta.get("source","")))
                or version(meta.get("version"))<=version(BASE)):
            raise UpdateError("This update needs another engine version.")
        files=meta.get("files")
        if not isinstance(files,dict) or set(files)!=set(self.base) or not files:
            raise UpdateError("The update has an unexpected file list.")
        for entry in files.values():
            if (not isinstance(entry,list) or len(entry)!=2 or type(entry[0])!=int or entry[0]<=0
                    or not isinstance(entry[1],str) or not re.fullmatch("[0-9a-f]{64}",entry[1])):
                raise UpdateError("Unexpected update metadata.")

    def load(self):
        with closing(sqlite3.connect(self.db,timeout=2)) as db:
            db.setlimit(sqlite3.SQLITE_LIMIT_LENGTH,INLINE+65536)
            row=db.execute("SELECT metadata FROM installed WHERE engine=?",(ENGINE,)).fetchone()
            if not row:return
            meta=json.loads(row[0])
            # A newer bundled release supersedes earlier UI patches. Leave
            # those rows intact for users who still open the older app.
            if version(meta["version"])<=version(BASE):return
            self.validate(meta)
            candidate=self.base.copy()
            for name,raw in db.execute("SELECT name,body FROM assets WHERE engine=?",(ENGINE,)):
                if name not in candidate or type(raw)!=bytes:raise UpdateError("Unexpected update file.")
                candidate[name]=raw
            for name,(size,sha) in meta["files"].items():
                if size>INLINE and digest(candidate[name])!=sha:
                    candidate[name]=disk_asset(self.data/"interface-content"/sha,size,sha)
            if describe(candidate)!=meta["files"]:raise UpdateError("Incomplete local update.")
            self.files=candidate
            self.current=meta["version"]

    def check(self):
        info=json.loads(self.fetch("api.github.com","/repos/"+REPO+"/releases/latest",512*1024))
        tag=info["tag_name"]
        if info.get("draft") or info.get("prerelease") or not isinstance(tag,str) or not tag.startswith("v"):
            raise UpdateError("Could not find a stable version.")
        if version(tag[1:])<=version(self.current):return None
        notes=info.get("body") or ""
        if notes.count(MARKER)!=1:return {"version":tag[1:],"manual":True}
        encoded,sep,_=notes.split(MARKER,1)[1].partition(END)
        if not sep or len(encoded)>24000:raise UpdateError("Incomplete release notes.")
        meta=json.loads(encoded)
        if meta.get("version")!=tag[1:]:raise UpdateError("Release version mismatch.")
        if meta.get("engine") not in (ENGINE,STREAM_ENGINE):return {"version":tag[1:],"manual":True}
        self.validate(meta)
        return {k:meta[k] for k in ("version","source","engine","files")}

    def state(self):
        status=dict(streaming=True,current=self.current,base=BASE,automatic=self.auto,error=self.error,checked=self.last)
        if self.latest:
            status.update(latest=self.latest["version"],manual=bool(self.latest.get("manual")))
            if not status["manual"]:
                changes=self.changes()
                status.update(count=len(changes),size=sum(self.latest["files"][p][0] for p in changes))
        return status

    def changes(self):
        now=describe(self.files)
        return [p for p,expected in self.latest["files"].items() if now[p]!=expected and
                [len(self.base[p]),digest(self.base[p])]!=expected]

    def stream_file(self,path,size,sha):
        folder=self.data/"interface-content"
        folder.mkdir(mode=0o700,exist_ok=True)
        dest=folder/sha
        if dest.exists():
            try:return disk_asset(dest,size,sha)
            except (UpdateError,UnicodeError):pass
        require_space(folder,size)
        # Same filesystem, verified before rename. A partial file is never
        # referenced by an installed manifest, even if the process exits.
        with tempfile.TemporaryDirectory(dir=folder) as tmp:
            staged=Path(tmp)/"pending"
            with staged.open("xb") as out:
                if self.fetch is download:
                    conn=http.client.HTTPSConnection("raw.githubusercontent.com",timeout=20,context=tls_context())
                    try:
                        conn.request("GET",path,headers={"User-Agent":"Forma-updates","Accept-Encoding":"identity"})
                        response=conn.getresponse()
                        if response.status!=200:raise UpdateError("GitHub could not supply the update.")
                        if response.length is not None and response.length!=size:
                            raise UpdateError("Unexpected update file size.")
                        verify_stream(response,size,sha,out)
                    finally:conn.close()
                else:
                    from io import BytesIO
                    verify_stream(BytesIO(self.fetch("raw.githubusercontent.com",path,size)),size,sha,out)
                out.flush()
                os.fsync(out.fileno())
            disk_asset(staged,size,sha)
            os.replace(staged,dest)
        return DiskAsset(dest,size,sha)

    def verified_file(self,path,size,sha):
        # Resume from hash-bound, already verified files after a network interruption.
        folder=self.data/"patch-cache"
        folder.mkdir(mode=0o700,exist_ok=True)
        cache=folder/sha
        if cache.is_file() and cache.stat().st_size==size:
            raw=cache.read_bytes()
            if digest(raw)==sha:
                raw.decode("utf-8")
                return raw
        for attempt in range(3):
            try:
                raw=self.fetch("raw.githubusercontent.com",path,size)
                break
            except (OSError,http.client.HTTPException,UpdateError):
                if attempt==2:raise
                time.sleep(0.25*2**attempt)
        if len(raw)!=size or digest(raw)!=sha:
            raise UpdateError("A file failed verification. The current version is unchanged.")
        raw.decode("utf-8")
        cache.write_bytes(raw)
        return raw

    def install(self,meta,authorize):
        candidate=self.base.copy()
        if meta:
            self.validate(meta)
            folder=self.data/"patch-cache"
            hashes={value[1] for value in meta["files"].values()}
            if folder.is_dir():
                for p in folder.iterdir():
                    if p.name not in hashes and re.fullmatch('[0-9a-f]{64}',p.name):p.unlink(missing_ok=True)
            existing=describe(self.files)
            for name,(size,sha) in meta["files"].items():
                if existing[name]==[size,sha]:
                    candidate[name]=self.files[name]
                elif digest(candidate[name])!=sha:
                    path="/"+REPO+"/"+meta["source"]+"/"+name
                    transfer=self.stream_file if size>INLINE else self.verified_file
                    candidate[name]=transfer(path,size,sha)
            if describe(candidate)!=meta["files"]:raise UpdateError("The update could not be verified.")
            # Recheck previously installed files we plan to reuse before
            # committing a new manifest. Always keep the old bundle intact.
            for name,asset in candidate.items():
                if isinstance(asset,DiskAsset) and asset is self.files.get(name):
                    disk_asset(asset.path,asset.size,asset.sha)
        # Commit the small overrides and references to verified disk files
        # together. No in-progress transfer holds the profile lock.
        with authorize(),closing(sqlite3.connect(self.db,timeout=2)) as db:
            db.execute("PRAGMA synchronous=FULL")
            with db:
                db.execute("BEGIN IMMEDIATE")
                db.execute("CREATE TABLE IF NOT EXISTS installed(engine TEXT PRIMARY KEY,metadata TEXT)")
                db.execute("CREATE TABLE IF NOT EXISTS assets(engine TEXT,name TEXT,body BLOB,PRIMARY KEY(engine,name))")
                db.execute("DELETE FROM assets WHERE engine=?",(ENGINE,))
                db.execute("DELETE FROM installed WHERE engine=?",(ENGINE,))
                if meta:
                    db.execute("INSERT INTO installed VALUES(?,?)",(ENGINE,json.dumps(meta)))
                    db.executemany("INSERT INTO assets VALUES(?,?,?)",[(ENGINE,p,b) for p,b in candidate.items() if isinstance(b,bytes) and self.base[p]!=b])
                    restored=self.base.copy()
                    restored.update(db.execute("SELECT name,body FROM assets WHERE engine=?",(ENGINE,)))
                    restored.update({p:b for p,b in candidate.items() if isinstance(b,DiskAsset)})
                    if restored!=candidate:raise UpdateError("Local verification failed.")
            self.files=candidate
            self.current=meta["version"] if meta else BASE
            self.latest=None
            self.last=0
            self.error=""
            return {**self.state(),"installed":True}

    def run(self,body,authorize):
        action=body.get("action")
        try:
            with self.lock:
                if action in ("auto","check"):
                    if action=="auto" and not self.auto:return self.state()
                    if time.time()-self.last<(600 if action=="auto" else 10):return self.state()
                    self.last=time.time()
                    self.latest=None
                    self.error=""
                    if not self.online:raise UpdateError("Update checks are offline.")
                    self.latest=self.check()
                elif action=="settings":
                    with authorize():
                        enabled=body.get("automatic") is True
                        setting=self.data/"manual-updates"
                        if enabled:setting.unlink(missing_ok=True)
                        else:setting.touch(mode=0o600,exist_ok=True)
                        self.auto=enabled
                elif action=="install":
                    if (not self.latest or self.latest.get("manual") or body.get("version")!=self.latest["version"]
                            or time.time()-self.last>1800):
                        raise UpdateError("Check for updates again before installing.")
                    with authorize():pass
                    return self.install(self.latest,authorize)
                elif action=="restore":
                    return self.install(None,authorize)
                elif action!="status":raise UpdateError("Unknown update operation.")
                return self.state()
        except UpdateError as error:
            self.error=str(error)
        except (OSError,http.client.HTTPException,KeyError,ValueError,TypeError,AttributeError,sqlite3.Error,RecursionError):
            self.error="Could not verify the update. Check your connection and available disk space."
        return self.state()
