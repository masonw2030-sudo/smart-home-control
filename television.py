"""One user-approved Samsung Tizen connection on the local network.

Only remote key taps are supported. No app launches, arbitrary text or
automatic reconnects. A connection is revoked with its Forma session.
"""
import base64
import hashlib
import json
import secrets
import ssl
import threading
import time
from urllib.parse import quote

from nearby import private


class TVError(Exception):
    pass


KEYS = {
    "up":"KEY_UP", "down":"KEY_DOWN", "left":"KEY_LEFT", "right":"KEY_RIGHT",
    "ok":"KEY_ENTER", "back":"KEY_RETURN", "home":"KEY_HOME", "menu":"KEY_MENU",
    "input":"KEY_SOURCE", "guide":"KEY_GUIDE", "info":"KEY_INFO", "exit":"KEY_EXIT",
    "louder":"KEY_VOLUP", "quieter":"KEY_VOLDOWN", "mute":"KEY_MUTE",
    "next_channel":"KEY_CHUP", "previous_channel":"KEY_CHDOWN",
    "play":"KEY_PLAY", "pause":"KEY_PAUSE", "stop":"KEY_STOP",
    "rewind":"KEY_REWIND", "forward":"KEY_FF", "power":"KEY_POWER",
    **{str(i):"KEY_"+str(i) for i in range(10)}
}


def client():
    try:
        from websockets.sync.client import connect
        from websockets import __version__
        if int(__version__.split(".")[0]) not in (15,16):
            raise ImportError
        return connect
    except ImportError:
        raise TVError("Use the desktop app or install requirements-tv.txt in the portable folder.") from None


def certificate(address):
    if not private(address):
        raise TVError("Enter your TV’s private IPv4 address.")
    client()
    try:
        pem=ssl.get_server_certificate((address,8002),timeout=4)
        fingerprint=hashlib.sha256(ssl.PEM_cert_to_DER_cert(pem)).hexdigest()
        return pem,fingerprint
    except (OSError,ValueError):
        raise TVError("No secure TV remote found. Check the address, power and local network permission, or use SmartThings.") from None


class Remote:
    provider="samsung"
    def __init__(self,body):
        self.address=body.get("address")
        self.pin=body.get("fingerprint")
        if (not private(self.address) or body.get("confirmed") is not True or
                not isinstance(self.pin,str) or len(self.pin)!=64):
            raise TVError("Review the TV address and approve the connection first.")
        self.name=body.get("name") or "Samsung TV"
        if not isinstance(self.name,str) or len(self.name)>48:
            raise TVError("Choose a shorter TV name.")
        self.monitor=body.get("monitor") is not False
        self.key=secrets.token_hex(16)
        self.lock=threading.Lock()
        self.last_used=time.monotonic()
        self.entity="remote.samsung:"+self.address
        self.token=body.get("access") if body.get("saved") is True else None
        self.socket=None
        self.closed=False
        self.last_key=0

    def pair(self):
        pem,actual=certificate(self.address)
        if self.pin!=actual:
            raise TVError("The TV certificate changed. Check the device and pair again.")
        # Isolate the TV's self-signed certificate from all other trust stores.
        # Match the user-approved certificate itself, not a public DNS name.
        ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        ctx.check_hostname=False
        ctx.verify_flags|=ssl.VERIFY_X509_PARTIAL_CHAIN
        ctx.load_verify_locations(cadata=pem)
        name=quote(base64.b64encode(b"Forma").decode(),safe="")
        uri=f"wss://{self.address}:8002/api/v2/channels/samsung.remote.control?name={name}"
        if self.token:
            uri+="&token="+quote(self.token,safe="")
        try:
            ws=client()(uri,ssl=ctx,proxy=None,compression=None,open_timeout=5,
                        close_timeout=0.5,max_size=131072,max_queue=16)
            self.socket=ws
            if self.closed:
                ws.close()
                self.socket=None
                raise TVError("Pairing has ended.")
            if hashlib.sha256(ws.socket.getpeercert(binary_form=True)).hexdigest()!=actual:
                raise TVError("Pairing ended. Check your TV and try again.")
            deadline=time.monotonic()+30
            for _ in range(32):
                data=json.loads(ws.recv(timeout=max(.01,deadline-time.monotonic())))
                event=data.get("event")
                if event=="ms.channel.connect":
                    token=(data.get("data") or {}).get("token")
                    if isinstance(token,(str,int)) and 0<len(str(token))<=1024:
                        self.token=str(token)
                    # Drain unsolicited events so a busy TV cannot fill the WebSocket
                    # receive queue and prevent keepalive frames from being processed.
                    threading.Thread(target=self._listen,args=(ws,),daemon=True).start()
                    return
                if event in ("ms.channel.unauthorized","ms.channel.timeOut"):
                    break
            raise TVError("Pairing declined. Allow Forma on the TV to connect.")
        except TVError:
            raise
        except TimeoutError:
            raise TVError("Pairing timed out. Select Allow on the TV during setup.") from None
        except Exception:
            raise TVError("The TV could not establish a secure remote session. Try SmartThings.") from None

    def _listen(self,ws):
        try:
            for _ in ws:
                if self.closed:
                    break
        except Exception:
            pass
        finally:
            if not self.closed:
                self.close()

    def close(self):
        self.token=None
        self.closed=True
        if self.socket:
            threading.Thread(target=self.socket.close,daemon=True).start()

    def check(self):
        if self.closed or not self.socket or self.socket.state.name!="OPEN":
            raise TVError("Remote disconnected. Turn on the TV and pair again.")

    def snapshot(self):
        self.check()
        self.last_used=time.monotonic()
        attrs=dict(symbol="tv",friendly_name=self.name,remote_keys=list(KEYS),controllable=not self.monitor)
        return dict(id=self.key,name=self.name,provider="Samsung Wi-Fi",
                    items=[dict(entity_id=self.entity,state="paired",attributes=attrs)])

    def send(self,body):
        args=body.get("args")
        key=args.get("key") if isinstance(args,dict) else None
        if (self.monitor or body.get("entity")!=self.entity or body.get("service")!="remote_key"
                or not isinstance(key,str) or key not in KEYS or set(args)!={"key"}):
            raise TVError("This remote control is unavailable.")
        self.check()
        now=time.monotonic()
        if now-self.last_key<.06:
            raise TVError("Wait a moment between button presses.")
        self.last_key=now
        try:
            self.socket.send(json.dumps(dict(method="ms.remote.control",params={
                "Cmd":"Click","DataOfCmd":KEYS[key],"Option":"false","TypeOfRemote":"SendRemoteKey"})))
        except Exception:
            raise TVError("Remote disconnected. Check the TV before trying again.") from None
