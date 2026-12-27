"""Typed LAN clients for an explicitly selected home device. No general-purpose proxy routes."""
import base64
from dataclasses import dataclass, field
import http.client
import json
import re
import secrets
import socket
import math
import threading
import time
from urllib.parse import quote, urlencode

import nearby
import speaker
import vendor
import mac_audio
import television

PROVIDERS = {
    "wiz": "WiZ", "wled": "WLED", "shelly": "Shelly", "esp": "ESPHome",
    "tasmota": "Tasmota", "openhab": "openHAB", "shelly1": "Shelly Gen 1", "speaker":"Wi-Fi speaker",
}
MAX_LINKS = 16
IDLE_LIMIT = 1800


class DeviceError(Exception):
    pass


def endpoint(provider, address, tls):
    if not isinstance(provider, str) or provider not in PROVIDERS:
        raise DeviceError("Choose a supported connection.")
    if not nearby.private(address):
        raise DeviceError("Enter the device’s private IPv4 address without a port or path.")
    ip = address
    if provider == "wiz":
        if tls:
            raise DeviceError("WiZ uses the local network.")
        return ip,nearby.WIZ_PORT
    if provider == "speaker":
        if tls:
            raise DeviceError("This speaker connection uses local HTTP.")
        return ip,1400
    if provider == "openhab":
        return (str(ip), 8443 if tls else 8080)
    return (str(ip), 443 if tls else 80)


def component_name(name):
    if not isinstance(name, str) or not re.fullmatch(r"[\w .'-]{1,100}",name) or not name.strip(". "):
        raise DeviceError("Choose a single ESPHome entity name, without a path.")
    return name


def no_constants(value):
    raise ValueError("Invalid number")

def read_json(raw):
    try:
        return json.loads(raw,parse_constant=no_constants)
    except (ValueError, RecursionError):
        raise DeviceError("The device did not return valid JSON.") from None


@dataclass
class Source:
    provider: str
    address: str
    tls: bool
    name: str
    port: int
    monitor: bool = True
    esp_kind: str = ""
    esp_name: str = ""
    token: str = field(default="", repr=False)
    key: str = field(default_factory=lambda: secrets.token_hex(16))
    last_used: float = field(default_factory=time.monotonic)
    player: object = field(default=None,repr=False)
    controls: dict = field(default_factory=dict)
    lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    @classmethod
    def from_form(cls, form, found=None):
        kind = form.get("provider")
        tls = form.get("tls") is True
        address, port = endpoint(kind, form.get("address"), tls)
        name = form.get("name") or PROVIDERS[kind]
        if not isinstance(name, str) or len(name) > 48:
            raise DeviceError("Give the device a name up to 48 characters.")
        source = cls(kind, address, tls, name, port, monitor=form.get("monitor") is not False)
        if kind == "speaker":
            path="/xml/device_description.xml"
            if found:
                source.port=found["port"]
                path=found["path"]
            source.player=speaker.Player(address,source.port,path)
        if kind == "esp":
            source.esp_kind = form.get("component")
            if source.esp_kind not in ("switch","light","sensor","binary_sensor"):
                raise DeviceError("Select a supported ESPHome component.")
            source.esp_name = component_name(form.get("entity"))
        if form.get("access"):
            if kind != "openhab" or not tls:
                raise DeviceError("An openHAB API token requires verified HTTPS.")
            token = form["access"]
            if not isinstance(token, str) or not token.isascii() or len(token)>512 or ":" in token:
                raise DeviceError("Invalid openHAB API token.")
            source.token = token
        return source

    @property
    def identity(self):
        return self.provider, self.address, self.esp_kind, self.esp_name

    def wiz(self,params=None):
        method="getPilot" if params is None else "setPilot"
        packet=nearby.WIZ_QUERY if params is None else json.dumps({"method":method,"params":params}).encode()
        try:
            with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as udp:
                udp.settimeout(1.5)
                udp.connect((self.address,nearby.WIZ_PORT))
                udp.send(packet)
                raw=udp.recv(4097)
            data=read_json(raw)
            if len(raw)>4096 or data["method"]!=method or not isinstance(data["result"],dict):
                raise DeviceError("Unexpected WiZ response.")
            if params is not None and data["result"].get("success") is not True:
                raise DeviceError("WiZ did not confirm the change. Check the device.")
            return data["result"]
        except (OSError,TypeError,KeyError):
            raise DeviceError("No WiZ response. Check the device and its local communication setting.") from None

    def request(self, path, data=None, *, write=False, timeout=4):
        # A new connection for each device request. Never follow redirects, proxy
        # settings or hostnames supplied by an entity or an API response.
        transport = http.client.HTTPSConnection if self.tls else http.client.HTTPConnection
        conn = transport(self.address, self.port, timeout=timeout)
        headers = {"Accept": "application/json", "Connection": "close"}
        if self.token:
            encoded = base64.b64encode((self.token + ":").encode()).decode()
            headers["Authorization"] = "Basic " + encoded
        if isinstance(data, dict):
            headers["Content-Type"] = "application/json"
            data = json.dumps(data).encode()
        elif data is not None:
            headers["Content-Type"] = "text/plain"
            data = data.encode()
        try:
            conn.request("POST" if data is not None else "GET", path, body=data, headers=headers)
            response = conn.getresponse()
            if response.status in (401,403):
                raise DeviceError("Device requires authentication. Use its integration in Home Assistant.")
            if not 200 <= response.status < 300:
                raise DeviceError(f"Device returned HTTP {response.status}. Check the selected API.")
            limit = 4_000_000 if self.provider == "openhab" else 256_000
            raw = response.read(limit+1)
            if len(raw) > limit:
                raise DeviceError("The device response exceeds the limit.")
            if write:
                return None
            return read_json(raw)
        except (OSError,http.client.HTTPException) as exc:
            if isinstance(exc,socket.timeout):
                raise DeviceError("Device timed out. Check its connection.") from None
            raise DeviceError("Device unreachable. Check the address, protocol and certificate.") from None
        finally:
            conn.close()

    def snapshot(self):
        rows, allowed = [], {}
        prefix = self.provider + ":" + self.address + ":"

        def add(kind, handle, title, state, *, channel=None, **attrs):
            entity_id = kind + "." + prefix + str(handle)
            if len(rows)>=5000:
                raise DeviceError("More than 5,000 items. Narrow the integration in your hub.")
            if isinstance(state,float) and not math.isfinite(state):
                state="unavailable"
            attrs["friendly_name"] = str(title)[:140]
            rows.append({"entity_id":entity_id, "state":str(state)[:512], "attributes":attrs})
            if channel is not None:
                allowed[entity_id] = (channel, kind, attrs)

        def power(flag):
            if flag is True or flag=="ON":
                return "on"
            return "off" if flag is False or flag=="OFF" else "unavailable"

        if self.provider == "speaker":
            state,attrs=self.player.state()
            if self.player.name and self.name in ("Network player","Sonos speaker","Wi-Fi speaker"):
                self.name=self.player.name
            add("media_player", "player", self.name, state, channel="player",symbol="speaker",**attrs)
        elif self.provider=="wiz":
            data=self.wiz()
            if type(data.get("state")) is not bool:
                raise DeviceError("WiZ did not report power status.")
            attrs={}
            level=data.get("dimming")
            if type(level) is int and 0<=level<=100:
                attrs.update(brightness=round(level*255/100),min_brightness=10)
            rgb=[data.get(k) for k in "rgb"]
            if all(type(v) is int and 0<=v<=255 for v in rgb):
                attrs.update(rgb_color=rgb,supported_color_modes=["rgb"])
            add("light" if attrs else "switch","power",self.name,power(data["state"]),channel="power",**attrs)
        elif self.provider == "wled":
            data = self.request("/json/state")
            if isinstance(data,dict) and isinstance(data.get("on"),bool) and isinstance(data.get("bri"),int):
                attrs = {"brightness":data["bri"]}
                seg = next((s for s in data.get("seg",[]) if s.get("id")==data.get("mainseg",0)),None)
                if seg and seg.get("col") and isinstance(seg["col"][0],list):
                    attrs.update(supported_color_modes=["rgb"],rgb_color=seg["col"][0][:3])
                add("light", "main", self.name, power(data["on"]), channel=data.get("mainseg",0), **attrs)
        elif self.provider == "shelly":
            data = self.request("/rpc/Shelly.GetStatus")
            for key, props in data.items():
                match = re.fullmatch(r"(switch|light|temperature|humidity|illuminance|pm1|em1):(\d{1,3})", key)
                if not match or not isinstance(props,dict):
                    continue
                kind, number = match.groups()
                label = f"{self.name} · {kind.title()} {int(number)+1}"
                if kind in ("switch","light") and isinstance(props.get("output"),bool):
                    attrs = {}
                    if kind=="light" and isinstance(props.get("brightness"),(int,float)):
                        attrs["brightness"] = round(props["brightness"]*255/100)
                    add(kind,number,label,power(props["output"]),channel=int(number),**attrs)
                for prop, unit, text in (
                    ("apower","W","Power"),("act_power","W","Power"),("voltage","V","Voltage"),
                    ("current","A","Current"),("tC","°C","Temperature"),("rh","%","Humidity"),("lux","lx","Light")
                ):
                    if isinstance(props.get(prop),(int,float)):
                        title = label if kind in ("temperature","humidity","illuminance") else label+" · "+text
                        add("sensor",key+":"+prop,title,props[prop],unit_of_measurement=unit)
        elif self.provider == "shelly1":
            data = self.request("/status")
            # Never treat two linked shutter channels as independent switches.
            if not data.get("rollers") and data.get("mode", "relay") == "relay":
                for number, relay in enumerate(data.get("relays", [])[:16]):
                    if isinstance(relay.get("ison"), bool):
                        add("switch", number, f"{self.name} · Relay {number+1}",
                            power(relay["ison"]), channel=number)
            for group in ("meters", "emeters"):
                for number, meter in enumerate(data.get(group, [])[:16]):
                    if meter.get("is_valid") is False:
                        continue
                    for field, unit in (("power", "W"), ("voltage", "V"), ("current", "A")):
                        if type(meter.get(field)) in (int,float):
                            add("sensor", f"{group}:{number}:{field}",
                                f"{self.name} · {field.title()} {number+1}", meter[field],
                                unit_of_measurement=unit)
            for key,field,title,unit in (("tmp","tC","Temperature","°C"),("hum","value","Humidity","%"),
                                         ("bat","value","Battery","%")):
                sensor = data.get(key)
                if isinstance(sensor,dict) and sensor.get("is_valid") is not False and type(sensor.get(field)) in (int,float):
                    add("sensor", key, f"{self.name} · {title}", sensor[field], unit_of_measurement=unit)
        elif self.provider == "tasmota":
            data = self.request("/cm?cmnd=Status%2011")
            for key, val in data.get("StatusSTS",{}).items():
                if re.fullmatch("POWER[0-9]{0,2}",key) and val in ("ON","OFF"):
                    add("switch",key,self.name+" · "+key,power(val),channel=key)
        elif self.provider == "esp":
            kind = self.esp_kind
            data = self.request("/"+kind+"/"+quote(self.esp_name,safe=""))
            if isinstance(data,dict) and "state" in data:
                attrs = {}
                if kind=="light" and isinstance(data.get("brightness"),int):
                    attrs["brightness"]=data["brightness"]
                value = data["state"] if kind=="sensor" else power(data.get("value",data["state"]))
                add(kind,self.esp_name,self.esp_name,value,
                    channel=kind if kind in ("light","switch") else None,**attrs)
        elif self.provider == "openhab":
            data = self.request("/rest/items?recursive=false")
            for item in data:
                name, kind = item.get("name"), item.get("type","")
                if not isinstance(name,str) or not re.fullmatch("[A-Za-z_][A-Za-z0-9_]*",name):
                    continue
                label = item.get("label") or name
                value = str(item.get("state","NULL"))
                if kind=="Switch":
                    add("switch",name,label,power(value),channel=name)
                elif kind=="Dimmer":
                    pct = float(value) if re.fullmatch(r"\d{1,3}(?:\.\d+)?",value) else None
                    add("light",name,label,"unavailable" if pct is None else ("on" if pct else "off"),
                        channel=name,brightness=round((pct or 0)*2.55))
                elif kind.split(":")[0] in ("Number","Contact","Rollershutter","Player","Color","DateTime"):
                    add("sensor",name,label,"unavailable" if value in ("NULL","UNDEF") else value)
        if not rows:
            raise DeviceError("No supported entities found. Check the device type and API settings.")
        self.controls = allowed
        self.last_used = time.monotonic()
        return {"id":self.key,"name":self.name,"provider":PROVIDERS[self.provider],"items":rows}

    def send(self, body):
        if self.monitor:
            raise DeviceError("This source is connected in monitor-only mode.")
        entity = body.get("entity")
        if not isinstance(entity,str) or entity not in self.controls:
            raise DeviceError("Select a controllable device from the current connection.")
        channel, kind, attrs = self.controls[entity]
        service, args = body.get("service"), body.get("args",{})
        if self.provider=="speaker":
            self.player.send(service,args,attrs["supported_features"])
            return
        if service not in ("turn_on","turn_off") or not isinstance(args,dict):
            raise DeviceError("Unsupported action.")
        on = service=="turn_on"
        pct, rgb = args.get("brightness_pct"), args.get("rgb_color")
        if args:
            if on and set(args)=={"brightness_pct"} and "brightness" in attrs:
                if type(pct) is not int or not 1<=pct<=100:
                    raise DeviceError("Brightness must be 1–100%.")
            elif on and set(args)=={"rgb_color"} and "rgb_color" in attrs:
                if not isinstance(rgb,list) or len(rgb)!=3 or any(type(c) is not int or not 0<=c<=255 for c in rgb):
                    raise DeviceError("Invalid colour.")
            else:
                raise DeviceError("Unsupported control.")
        if self.provider=="wiz":
            data={"state":on}
            if pct is not None:
                if pct<10:
                    raise DeviceError("Use a brightness of 10% or more for this light.")
                data["dimming"]=pct
            if rgb:
                data.update(zip("rgb",rgb))
            self.wiz(data)
        elif self.provider=="wled":
            data={"on":on}
            if pct:
                data["bri"]=round(pct*255/100)
            if rgb:
                data["seg"]=[{"id":channel,"col":[rgb]}]
            self.request("/json/state",data,write=True)
        elif self.provider=="shelly":
            data={"id":channel,"on":on}
            if pct:
                data["brightness"]=pct
            self.request("/rpc/"+kind.title()+".Set",data,write=True)
        elif self.provider=="shelly1":
            self.request(f"/relay/{channel}?turn=" + ("on" if on else "off"), write=True)
        elif self.provider=="esp":
            path="/"+kind+"/"+quote(self.esp_name,safe="")+"/"+service
            if pct:
                path+="?brightness="+str(round(pct*255/100))
            self.request(path,"",write=True)
        elif self.provider=="tasmota":
            self.request("/cm?"+urlencode({"cmnd":channel+(" ON" if on else " OFF")}),write=True)
        elif self.provider=="openhab":
            self.request("/rest/items/"+channel,str(pct) if pct else ("ON" if on else "OFF"),write=True)


def authorised(server, sid, body):
    session = server.sessions.get(sid)
    now = time.time()
    return (session and session[1] > now and session[2] == body.get("session")
            and server.inactivity.get(sid, (0, now + 1))[1] > now)


def identify(address):
    # This fallback is only for one manually entered private LAN address.
    ip,port=endpoint("wled",address,False)
    client=Source("wled",ip,False,"Local device",port)
    for path in ("/shelly","/json/info","/cm?cmnd=Status%2011"):
        try:
            data=client.request(path,timeout=1.6)
        except DeviceError:
            continue
        if not isinstance(data,dict):
            continue
        if path=="/shelly" and ("mac" in data or "gen" in data):
            modern=str(data.get("gen")) in ("2","3","4","5")
            return dict(provider="shelly" if modern else "shelly1",name=nearby.clean(data.get("name") or "Shelly"),symbol="switch")
        if path=="/json/info" and "leds" in data and "ver" in data:
            return dict(provider="wled",name=nearby.clean(data.get("name") or "LED lights"),symbol="light")
        if "StatusSTS" in data:
            return dict(provider="tasmota",name="Relay",symbol="switch")
    try:
        state=Source("wiz",ip,False,"WiZ",nearby.WIZ_PORT).wiz()
        if type(state.get("state")) is bool:
            return dict(provider="wiz",name="WiZ",symbol="light" if "dimming" in state else "plug")
    except DeviceError:
        pass
    try:
        player=speaker.Player(ip,1400,"/xml/device_description.xml")
        player.deadline=time.monotonic()+3
        player.configure()
        return dict(provider="speaker",name=player.name or "Wi-Fi speaker",symbol="speaker")
    except speaker.SpeakerError:
        raise DeviceError("No supported API recognised. Try manual setup or the manufacturer’s account.") from None


def release(source):
    if isinstance(source,television.Remote):
        source.close()


def release_links(links):
    for source in links.values():
        release(source)


def dispatch(server,sid,body):
    try:
        return dispatch_action(server,sid,body)
    except (vendor.VendorError,speaker.SpeakerError,television.TVError) as exc:
        raise DeviceError(str(exc)) from None
    except (OSError,ValueError,TypeError,KeyError,AttributeError,OverflowError,IndexError,RecursionError):
        raise DeviceError("Unexpected device response. Check the selected connection.") from None


def dispatch_action(server, sid, body):
    """Short lock for the registry. A slow device cannot block account saves."""
    action = body.get("action")
    with server.lock:
        if not authorised(server,sid,body):
            return 401, {"error":"Sign in again."}
    if action in ("discover","catalog","identify","outputs","output","tvcheck"):
        if action=="discover":
            if not server.browse_lock.acquire(blocking=False):
                raise DeviceError("A search is running. Try again in a few seconds.")
            try:
                devices=nearby.discover()
            except OSError:
                raise DeviceError("Allow local network access, or enter an address manually.") from None
            finally:
                server.browse_lock.release()
            items=[]
            with server.lock:
                if not authorised(server,sid,body):
                    return 401, {"error":"Session ended."}
                found=server.found.setdefault(sid,{})
                for item in devices:
                    row={k:v for k,v in item.items() if k not in ("path","port")}
                    if item["provider"]=="speaker":
                        ref=secrets.token_hex(16)
                        found[ref]=(time.monotonic()+180,item)
                        row["ref"]=ref
                    items.append(row)
                while len(found)>128:
                    del found[next(iter(found))]
            return 200, {"items":items}
        if action=="catalog":
            result=vendor.Vendor(body).catalog()
        elif action=="identify":
            result=identify(body.get("address"))
        elif action=="tvcheck":
            _,fingerprint=television.certificate(body.get("address"))
            result={"fingerprint":fingerprint}
        elif action=="outputs":
            result={"items":mac_audio.outputs()}
        else:
            mac_audio.choose(body)
            result={}
        with server.lock:
            if not authorised(server,sid,body):
                return 401, {"error":"Session ended."}
        return 200,result
    with server.lock:
        if not authorised(server, sid, body):
            return 401, {"error":"Sign in again."}
        links = server.bridges.setdefault(sid,{})
        for key in list(links):
            if time.monotonic()-links[key].last_used>IDLE_LIMIT:
                release(links.pop(key))
        if action=="connect":
            candidate=None
            if body.get("ref"):
                expiry,candidate=server.found.get(sid,{}).get(body["ref"],(0,None))
                if (not candidate or time.monotonic()>=expiry or candidate["address"]!=body.get("address")
                        or body.get("provider")!="speaker"):
                    raise DeviceError("Search again to refresh this speaker.")
            source=(television.Remote(body) if body.get("provider")=="samsung" else
                    vendor.Vendor(body) if body.get("provider") in vendor.HOSTS
                    else Source.from_form(body,candidate))
            if len(links)>=MAX_LINKS:
                raise DeviceError("Disconnect an unused source first.")
            links[source.key]=source
        else:
            key=body.get("id")
            if not isinstance(key,str) or key not in links:
                if action=="disconnect":
                    return 200, {}
                return 410, {"error":"Connection expired. Connect the device again."}
            source=links[key]
        if action=="disconnect":
            release(links.pop(source.key))
            return 200, {}
    def check_connection():
        with server.lock:
            if (not authorised(server, sid, body) or server.bridges.get(sid) is not links
                    or links.get(source.key) is not source):
                raise DeviceError("Connection ended.")

    try:
        with source.lock:
            check_connection()
            if action=="connect" and isinstance(source,television.Remote):
                source.pair()
                check_connection()
            if action=="send":
                source.send(body)
                check_connection()
            elif action not in ("connect","read"):
                raise DeviceError("Unsupported action.")
            # Navigation does not need an expensive account-wide status read.
            if action=="send" and body.get("service")=="remote_key" and isinstance(source,vendor.Vendor):
                source.last_used=time.monotonic()
                result={"id":source.key,"accepted":True}
            else:
                result=source.snapshot()
            check_connection()
            return 200,result
    except (DeviceError,speaker.SpeakerError,vendor.VendorError,television.TVError,ValueError,TypeError,KeyError,IndexError,AttributeError,OverflowError,RecursionError) as exc:
        if action=="connect":
            with server.lock:
                release(links.pop(source.key,None))
                if isinstance(source,television.Remote) and not source.closed:
                    source.close()
        if isinstance(exc,(DeviceError,speaker.SpeakerError,vendor.VendorError,television.TVError)):
            raise
        raise DeviceError("Unexpected device response. Check the selected integration.") from None
