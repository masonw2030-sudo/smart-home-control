"""Session-only vendor connections. No discovery request ever carries credentials."""
import base64
import colorsys
import hashlib
import hmac
import http.client
import json
import re
import secrets
import ssl
import sys
from functools import lru_cache
import threading
import time
import uuid
from urllib.parse import quote, urlsplit

from nearby import clean

HOSTS = {
    "smartthings": ("Samsung SmartThings", "api.smartthings.com", "/v1"),
    "homeconnect": ("Home Connect", "api.home-connect.com", "/api"),
    "sonos": ("Sonos", "api.ws.sonos.com", "/control/api/v1"),
    "lifx": ("LIFX", "api.lifx.com", "/v1"),
    "govee": ("Govee", "openapi.api.govee.com", "/router/api/v1"),
    "switchbot": ("SwitchBot", "api.switch-bot.com", "/v1.1"),
}
PICK = {"homeconnect", "sonos", "govee", "switchbot"}


TV_KEYS={k.lower():k for k in ("UP","DOWN","LEFT","RIGHT","BACK","EXIT","HOME","MENU")}
TV_KEYS["ok"]="SELECT"


class VendorError(Exception):
    pass


@lru_cache(maxsize=1)
def tls_context():
    context=ssl.create_default_context()
    if getattr(sys,"frozen",False):
        # PyInstaller may run on computers without the build machine's CA paths.
        import certifi
        context.load_verify_locations(cafile=certifi.where())
    return context


def identifier(value):
    if not isinstance(value,str) or not re.fullmatch(r"[a-zA-Z0-9_:.~-]{1,180}",value) or value in (".",".."):
        raise VendorError("Unexpected device identifier.")
    return value


def segment(value):
    return quote(identifier(value),safe=":")


def secret(value):
    if not isinstance(value,str) or not re.fullmatch(r"[!-~]{1,8192}",value):
        raise VendorError("Enter the requested credential without spaces or line breaks.")
    return value


def rgb_attributes(rgb):
    return dict(rgb_color=rgb, supported_color_modes=["rgb"])


def require_args(args, key=None, kind=None, low=0, high=100):
    if not isinstance(args,dict) or set(args)!=({key} if key else set()):
        raise VendorError("Unexpected device arguments.")
    if not key:
        return
    val=args[key]
    if kind=="rgb":
        valid=isinstance(val,list) and len(val)==3 and all(type(c) is int and 0<=c<=255 for c in val)
    elif kind=="bool":
        valid=type(val) is bool
    else:
        valid=type(val) in ((int,float) if kind=="float" else (int,)) and low<=val<=high
    if not valid:
        raise VendorError("This value is outside the device range.")
    return val


def number(value):
    return type(value) in (int,float) and -1e10<value<1e10


def playback_args(service,args):
    if service=="volume_set":
        return round(100*require_args(args,"volume_level","float",0,1))
    if service=="volume_mute":
        return require_args(args,"is_volume_muted","bool")
    require_args(args)
    return None


def light_args(service,args):
    if service=="turn_on" and "brightness_pct" in args:
        return "brightness",require_args(args,"brightness_pct","int",1,100)
    if service=="turn_on" and "rgb_color" in args:
        return "color",require_args(args,"rgb_color","rgb")
    require_args(args)
    return "power",service=="turn_on"


def flatten_status(device):
    # Both the per-capability list response and /devices/{id}/status shape.
    states={}
    raw=device.get("status",{})
    if isinstance(raw,dict):
        for comp, values in raw.get("components",{}).items():
            if isinstance(values,dict):
                states[comp]=dict(values)
    for component in device.get("components",[]):
        values=states.setdefault(component["id"],{})
        for cap in component.get("capabilities",[]):
            if isinstance(cap,dict) and cap.get("id"):
                values.setdefault(cap["id"],cap.get("status") or {})
    return states


class Vendor:
    def __init__(self,form):
        self.provider=form.get("provider")
        if not isinstance(self.provider,str) or self.provider not in HOSTS:
            raise VendorError("Choose a supported account.")
        self.name,self.host,self.prefix=HOSTS[self.provider]
        self._token=secret(form.get("access"))
        self._secret=secret(form.get("secret")) if self.provider=="switchbot" else None
        self.monitor=self.provider=="homeconnect" or form.get("monitor") is not False
        self.choice=form.get("choice")
        self.selected=None
        self.key=secrets.token_hex(16)
        self.lock=threading.Lock()
        self.last_used=time.monotonic()
        self.controls={}
        self.rows=[]
        self.deadline=time.monotonic()+11
        self.cooldown=0

    def headers(self):
        headers={"Accept":"application/json","Content-Type":"application/json","Connection":"close"}
        if self.provider=="homeconnect":
            headers["Accept"]=headers["Content-Type"]="application/vnd.bsh.sdk.v1+json"
        if self.provider=="govee":
            headers["Govee-API-Key"]=self._token
        elif self.provider=="switchbot":
            nonce=str(uuid.uuid4())
            stamp=str(int(time.time()*1000))
            data=(self._token+stamp+nonce).encode()
            sig=hmac.digest(self._secret.encode(),data,hashlib.sha256)
            headers.update(Authorization=self._token,t=stamp,nonce=nonce,sign=base64.b64encode(sig).decode())
        else:
            headers["Authorization"]="Bearer "+self._token
        return headers

    def request(self,path,body=None,method=None):
        left=self.deadline-time.monotonic()
        if left<=0:
            raise VendorError("This service took too long to respond.")
        if time.monotonic()<self.cooldown:
            raise VendorError("The service requested a pause. Wait before refreshing.")
        conn=http.client.HTTPSConnection(self.host,443,timeout=min(5,left),context=tls_context())
        try:
            conn.request(method or ("POST" if body is not None else "GET"),self.prefix+path,
                         json.dumps(body).encode() if body is not None else None,self.headers())
            res=conn.getresponse()
            if res.status in (401,403):
                raise VendorError("Access denied. Check the token, its expiry and device permissions.")
            if res.status==429:
                pause=res.getheader("Retry-After","")
                seconds=int(pause) if pause.isdigit() and len(pause)<8 else 60
                self.cooldown=time.monotonic()+max(60,seconds)
                raise VendorError("Provider rate limit. Wait before refreshing.")
            if not 200<=res.status<300:
                raise VendorError(f"{self.name} returned HTTP {res.status}. Check access and device state.")
            data=res.read(6_000_001)
            if len(data)>6_000_000:
                raise VendorError("Account too large. Limit device access on your provider account.")
            result=json.loads(data) if data else {}
            if self.provider=="switchbot" and result.get("statusCode")!=100:
                raise VendorError("SwitchBot could not complete this request. Check device availability.")
            if self.provider=="govee" and result.get("code")!=200:
                raise VendorError("Govee declined this request. Check your key and supported devices.")
            return result
        except (OSError,http.client.HTTPException,ValueError,RecursionError):
            raise VendorError("Service unavailable. Check internet access and try again.") from None
        finally:
            conn.close()

    def choices(self):
        if self.provider=="homeconnect":
            items=self.request("/homeappliances")["data"]["homeappliances"]
            return [dict(id=identifier(d["haId"]),name=clean(d.get("name") or d["type"]),
                         type=d["type"],brand=clean(d.get("brand","")),model=clean(d.get("vib","")))
                    for d in items]
        if self.provider=="sonos":
            homes=self.request("/households")["households"]
            rows=[]
            for home in homes[:6]:
                data=self.request("/households/"+segment(home["id"])+"/groups")
                rows.extend(dict(id=identifier(g["id"]),name=clean(g.get("name") or "Speaker group")) for g in data["groups"])
            return rows
        if self.provider=="govee":
            return [dict(id=identifier(d["device"]),name=clean(d.get("deviceName") or d["sku"]),sku=identifier(d["sku"]),
                         type=d.get("type",""),caps=d.get("capabilities",[])) for d in self.request("/user/devices")["data"]]
        if self.provider=="switchbot":
            return [dict(id=identifier(d["deviceId"]),name=clean(d["deviceName"]),type=d.get("deviceType",""))
                    for d in self.request("/devices")["body"]["deviceList"] if d.get("enableCloudService") is not False]
        raise VendorError("This account connects directly.")

    def catalog(self):
        entries=[{"id":row["id"],"name":row["name"]} for row in self.choices()[:500]]
        if not entries:
            raise VendorError("No compatible devices found on this account.")
        return {"items":entries}

    def add(self,kind,uid,name,state,attrs,actions,*,component="",online=True):
        if len(self.rows)>=3000:
            raise VendorError("Too many entities for this connection.")
        eid=f"{kind}.{self.provider}:{uid}"+(":"+component if component else "")
        if not online:
            state="unavailable"
        attrs["friendly_name"]=str(name)[:125]
        attrs["controllable"]=bool(actions) and online
        self.rows.append({"entity_id":eid,"state":str(state)[:120],"attributes":attrs})
        if online and actions:
            self.allowed[eid]=(uid,component,actions)

    def snapshot(self):
        self.deadline=time.monotonic()+11
        self.rows=[]
        self.allowed={}
        if self.provider in PICK and self.selected is None:
            self.selected=next((x for x in self.choices() if x["id"]==self.choice),None)
            if not self.selected:
                raise VendorError("Choose a listed device.")
            self.name=self.selected["name"]
        getattr(self,"read_"+self.provider)()
        if not self.rows:
            raise VendorError("No accessible devices. Check account permissions and compatibility.")
        self.controls=self.allowed
        self.last_used=time.monotonic()
        return {"id":self.key,"provider":HOSTS[self.provider][0],"name":self.name,"items":self.rows}

    def send(self,body):
        if self.monitor:
            raise VendorError("This source is connected in monitor-only mode.")
        eid,action,args=body.get("entity"),body.get("service"),body.get("args",{})
        if not isinstance(eid,str) or eid not in self.controls or not isinstance(action,str) or not isinstance(args,dict):
            raise VendorError("Unknown account device or action.")
        uid,component,allowed=self.controls[eid]
        if action not in allowed:
            raise VendorError("Action unavailable for this device.")
        self.deadline=time.monotonic()+4
        getattr(self,"write_"+self.provider)(uid,component,action,args,allowed)

    def read_smartthings(self):
        path="/devices?includeStatus=true&includeHealth=true"
        devices=[]
        for page in range(8):
            response=self.request(path)
            devices.extend(response["items"])
            more=response.get("_links",{}).get("next",{}).get("href")
            if not more:
                break
            u=urlsplit(more)
            if (u.hostname!=self.host or u.scheme!="https" or u.path!="/v1/devices" or
                    len(u.query)>2048 or not u.query.isascii() or page==7):
                raise VendorError("Unable to load all devices. Narrow access on SmartThings.")
            path="/devices?"+u.query
        labels={d["deviceId"]:clean(d.get("label") or d.get("name") or "SmartThings") for d in devices}
        by_hub={}
        for d in devices:
            hub=d.get("parentDeviceId") or d.get("hubDeviceId")
            for typ in ("zigbee","zwave","lan","matter","edgeChild","hubConnected"):
                hub=hub or (d.get(typ) or {}).get("hubId") or (d.get(typ) or {}).get("hubDeviceId")
            if hub and hub in labels and hub!=d["deviceId"]:
                by_hub[d["deviceId"]]=hub
        children_by_id={}
        for child,parent in by_hub.items():
            children_by_id.setdefault(parent,[]).append(labels[child])
        for d in devices:
            uid=identifier(d["deviceId"])
            name=labels[uid]
            states=flatten_status(d)
            standalone_hub=d.get("type")=="HUB" or isinstance(d.get("hub"),dict)
            if not states:
                states["main"]={}
            type_name=" ".join(str(v) for v in [d.get("deviceModel",""),d.get("name",""),name]+
                       [cat.get("name","") for c in d.get("components",[]) for cat in c.get("categories",[])]).lower()
            all_caps=" ".join(k.lower() for attrs in states.values() for k in attrs)
            hint=type_name+" "+all_caps
            device_type=next((label for term,label in (
                ("dishwasher","dishwasher"),("dish washer","dishwasher"),("washer","washer"),("washing machine","washer"),
                ("dryer","dryer"),("oven","oven"),("rangehood","fan"),("cooktop","oven"),("microwave","oven"),
                ("refrigerator","fridge"),("fridge","fridge"),("freezer","fridge"),("stove","oven"),
                ("coffeemaker","coffee"),("coffee maker","coffee"),("coffee machine","coffee"),
                ("robotcleaner","vacuum"),("vacuum","vacuum"),("airconditioner","climate"),("air conditioner","climate"),
                ("television","tv"),("tvchannel","tv"),("samsung tv","tv"),("speaker","speaker"),
                ("soundbar","speaker"),("smokedetector","smoke"),("garagedoorcontrol","garage"),("audiovolume","speaker"),("doorlock","lock"),("light","light"),
                ("windowshade","shade"),("fan","fan")) if term in hint),"")
            if device_type in ("speaker","") and re.search(r"\btv\b",type_name):
                device_type="tv"
            if standalone_hub:
                device_type="hub"
            operational=any(k in all_caps for k in ("lock","doorcontrol","valve","operatingstate","oven","cooktop",
                                "washer","dryer","refrigerat","microwave","alarm","smokedetector","windowshade"))
            restricted=standalone_hub or operational or device_type in ("washer","dryer","dishwasher","oven","fridge","vacuum","lock","shade","smoke","garage","coffee")
            hub=by_hub.get(uid)
            children=children_by_id.get(uid,[])
            online=(d.get("health") or {}).get("state")!="OFFLINE"
            had_rows=len(self.rows)
            for component,caps in states.items():
                if not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}",component):
                    continue
                def val(cap,attribute):
                    raw=caps.get(cap,{}).get(attribute,{})
                    return raw.get("value") if isinstance(raw,dict) else None
                attrs={"symbol":device_type,"model":clean(d.get("deviceModel") or "")}
                if hub:
                    attrs["hub"]=labels[hub]
                    attrs["hub_id"]=hub
                if children or standalone_hub:
                    attrs["is_hub"]=True
                if children:
                    attrs["children"]=children[:80]
                    attrs["parent_id"]=uid
                    attrs["child_count"]=len(children)
                    if not device_type:
                        attrs["symbol"]="hub"
                title=name if component=="main" else name+" · "+component
                cmds={}
                readings=[]
                power=val("switch","switch")
                if power in ("on","off") and not restricted:
                    cmds.update(turn_on=("switch","on"),turn_off=("switch","off"))
                    attrs["power"]=power
                state=power if power in ("on","off") else ""
                kind=("light" if device_type=="light" else "switch") if state else "sensor"
                level=val("switchLevel","level")
                if "turn_on" in cmds and number(level) and 0<=level<=100 and device_type not in ("tv","speaker","climate","fan"):
                    kind="light"
                    attrs["brightness"]=round(level*255/100)
                    cmds["level"]=("switchLevel","setLevel")
                    if "colorControl" in caps:
                        attrs["supported_color_modes"]=["hs"]
                        cmds["rgb"]=("colorControl","setColor")
                for cap,key,label in (("soundSensor","sound","Sound"),
                    ("soundDetection","soundDetected","Sound detected"),
                    ("soundDetection","soundDetectionState","Sound detection"),
                    ("soundPressureLevel","soundPressureLevel","Sound level"),
                    ("illuminanceMeasurement","illuminance","Light"),
                    ("temperatureMeasurement","temperature","Temperature"),
                    ("relativeHumidityMeasurement","humidity","Humidity"),("powerMeter","power","Power"),
                    ("energyMeter","energy","Energy"),("battery","battery","Battery"),
                    ("contactSensor","contact","Door"),("motionSensor","motion","Motion"),
                    ("windowShade","windowShade","Shade"),("windowShadeLevel","shadeLevel","Position"),
                    ("smokeDetector","smoke","Smoke"),("carbonMonoxideDetector","carbonMonoxide","Carbon monoxide"),
                    ("carbonDioxideMeasurement","carbonDioxide","CO₂"),("dustSensor","fineDustLevel","Fine particles"),
                    ("veryFineDustSensor","veryFineDustLevel","PM2.5"),("airConditionerMode","airConditionerMode","AC mode"),
                    ("airConditionerFanMode","fanMode","Fan mode"),("fanSpeed","fanSpeed","Fan speed"),
                    ("presenceSensor","presence","Presence"),("accelerationSensor","acceleration","Vibration"),
                    ("doorControl","door","Door"),("button","button","Button"),("valve","valve","Valve"),
                    ("filterUsage","filterUsage","Filter use"),("airQualityHealthConcern","airQualityHealthConcern","Air quality"),
                    ("waterSensor","water","Water"),("lock","lock","Lock"),
                    ("ovenMode","ovenMode","Oven mode"),("ovenSetpoint","ovenSetpoint","Setpoint"),
                    ("thermostatMode","thermostatMode","Mode"),("thermostatCoolingSetpoint","coolingSetpoint","Cooling"),
                    ("washerMode","washerMode","Cycle"),("dryerMode","dryerMode","Cycle"),
                    ("dishwasherMode","dishwasherMode","Cycle"),("filterStatus","filterStatus","Filter"),
                    ("airQualitySensor","airQuality","Air quality"),("mediaInputSource","inputSource","Input"),
                    ("tvChannel","tvChannelName","Channel"),("tvChannel","tvChannel","Channel number"),
                    ("robotCleanerOperatingState","operatingState","Cleaning")):
                    v=val(cap,key)
                    if isinstance(v,(int,float,str,bool)):
                        unit=clean(caps[cap][key].get("unit") or "")
                        readings.append([label,clean(v)+(" "+unit if unit else "")])
                for cap in caps:
                    short=cap.split(".")[-1]
                    if short not in ("washerOperatingState","dryerOperatingState","dishwasherOperatingState","ovenOperatingState"):
                        continue
                    machine=val(cap,"machineState") or val(cap,"operatingState")
                    job=val(cap,short.replace("OperatingState","JobState")) or val(cap,"jobState")
                    if machine:
                        state=clean(machine)
                    if job:
                        readings.append(["Stage",clean(job)])
                    when=val(cap,"completionTime")
                    if isinstance(when,str) and len(when)<42:
                        attrs["completion"]=when
                    supported=val(cap,"supportedMachineStates") or []
                    if cap in ("washerOperatingState","dryerOperatingState","dishwasherOperatingState") and machine=="run":
                        for act in ("pause","stop"):
                            if isinstance(supported,list) and act in supported:
                                cmds["cycle_"+act]=(cap,"setMachineState")
                    kind="appliance"
                if restricted and not standalone_hub:
                    kind="appliance"
                supported_keys=val("keypadInput","supportedKeyCodes")
                if device_type=="tv" and not restricted and isinstance(supported_keys,list):
                    keys={k:v for k,v in TV_KEYS.items() if v in supported_keys}
                    if keys:
                        attrs["remote_keys"]=list(keys)
                        cmds["remote_key"]=("keypadInput","sendKey",keys)
                        kind="media_player"
                if not restricted and ("audioVolume" in caps or "mediaPlayback" in caps or "tvChannel" in caps or "mediaInputSource" in caps):
                    kind="media_player"
                    state="off" if power=="off" else val("mediaPlayback","playbackStatus") or state or "idle"
                    flags=0
                    volume=val("audioVolume","volume")
                    if number(volume) and 0<=volume<=100:
                        flags|=4
                        attrs["volume_level"]=volume/100
                        cmds["volume_set"]=("audioVolume","setVolume")
                    mute=val("audioMute","mute")
                    if mute in ("muted","unmuted"):
                        flags|=8
                        attrs["is_volume_muted"]=mute=="muted"
                        cmds["volume_mute"]=("audioMute","mute")
                    supported=val("mediaPlayback","supportedPlaybackCommands")
                    for action,method,flag in (("media_play","play",16384),("media_pause","pause",1),("media_stop","stop",4096)):
                        if "mediaPlayback" in caps and (not isinstance(supported,list) or method in supported):
                            cmds[action]=("mediaPlayback",method)
                            flags|=flag
                    if "mediaTrackControl" in caps:
                        flags|=16|32
                        cmds.update(media_next_track=("mediaTrackControl","nextTrack"), media_previous_track=("mediaTrackControl","previousTrack"))
                    if "mediaInputSource" in caps:
                        inputs=val("mediaInputSource","supportedInputSources")
                        if isinstance(inputs,list):
                            choices=[x for x in inputs if isinstance(x,str) and re.fullmatch(r"[a-zA-Z0-9 _.+-]{1,64}",x)][:60]
                            if choices:
                                attrs.update(source_list=choices,source=val("mediaInputSource","inputSource"))
                                cmds["select_source"]=("mediaInputSource","setInputSource",choices)
                    if "tvChannel" in caps:
                        attrs["channel"]=val("tvChannel","tvChannel")
                        cmds["set_channel"]=("tvChannel","setTvChannel")
                        cmds.update(channel_up=("tvChannel","channelUp"),channel_down=("tvChannel","channelDown"))
                    attrs["supported_features"]=flags
                if component!="main" and kind=="sensor" and readings and device_type=="tv":
                    attrs["symbol"]="illuminance" if readings[0][0]=="Light" else "sensor"
                    attrs["tv_sensor"]=True
                if not state and readings:
                    state=readings.pop(0)[1]
                if not state and component!="main":
                    continue
                attrs["readings"]=readings[:16]
                attrs["actions"]=[k for k in cmds if k not in ("level","rgb")]
                self.add(kind,uid,title,state or ("Connected" if (d.get("health") or {}).get("state")=="ONLINE" else "No status"),
                         attrs,cmds,component=component,online=online)
            if len(self.rows)==had_rows:
                self.add("sensor",uid,name,"No status",{"symbol":device_type},{},online=online)

    def write_smartthings(self,uid,comp,action,args,allowed):
        if action in ("level","rgb"):
            raise VendorError("Choose a supported control.")
        cap,method=allowed[action][:2]
        params=[]
        if action=="remote_key":
            key=args.get("key")
            if set(args)!={"key"} or not isinstance(key,str) or key not in allowed[action][2]:
                raise VendorError("Choose a key supported by this TV.")
            params=[allowed[action][2][key]]
        elif action=="set_channel":
            channel=args.get("channel")
            if set(args)!={"channel"} or not isinstance(channel,str) or not re.fullmatch(r"[0-9]{1,5}(?:[.-][0-9]{1,3})?",channel):
                raise VendorError("Enter a TV channel number.")
            params=[channel]
        elif action=="select_source":
            if set(args)!={"source"} or args["source"] not in allowed[action][2]:
                raise VendorError("Choose an input reported by this TV.")
            params=[args["source"]]
        elif action=="turn_on" and args:
            mode,value=light_args(action,args)
            if mode=="brightness" and "level" in allowed:
                cap,method=allowed["level"]
                params=[value]
            elif mode=="color" and "rgb" in allowed:
                cap,method=allowed["rgb"]
                h,s,_=colorsys.rgb_to_hsv(*(n/255 for n in value))
                params=[{"hue":round(100*h),"saturation":round(100*s)}]
            else:
                raise VendorError("Unsupported light control.")
        elif action=="volume_mute":
            method="mute" if playback_args(action,args) else "unmute"
        elif action=="volume_set":
            params=[playback_args(action,args)]
        else:
            require_args(args)
            if action in ("cycle_pause","cycle_stop"):
                params=[action[6:]]
        r=self.request("/devices/"+segment(uid)+"/commands",{"commands":[
            {"component":comp,"capability":cap,"command":method,"arguments":params}]})
        if action=="remote_key" and not r.get("results"):
            raise VendorError("No acknowledgement from SmartThings. Try pairing over Wi-Fi.")
        if any(entry.get("status") not in ("ACCEPTED","COMPLETED","SUCCESS") for entry in r.get("results",[])):
            raise VendorError("SmartThings could not confirm this command. Check the device.")

    def read_homeconnect(self):
        # A single appliance at a time. No control or settings permission needed.
        item=self.selected
        uid=item["id"]
        payload=self.request("/homeappliances/"+segment(uid)+"/status")["data"]["status"]
        symbol={"Washer":"washer","WasherDryer":"washer","Dryer":"dryer","Dishwasher":"dishwasher",
                "Oven":"oven","Hood":"fan","Cooktop":"oven","Refrigerator":"fridge","Freezer":"fridge",
                "FridgeFreezer":"fridge","WineCooler":"fridge","CleaningRobot":"vacuum",
                "CoffeeMaker":"coffee","CoffeeMachine":"coffee"}.get(item["type"],"cube")
        attrs={"symbol":symbol,"model":" ".join([item["brand"],item["model"]]).strip(),"readings":[]}
        state=""
        for row in payload:
            key=row["key"].split(".")[-1]
            val=row.get("value")
            if not isinstance(val,(str,int,float,bool)):
                continue
            if isinstance(val,bool):
                val="Yes" if val else "No"
            if isinstance(val,str) and ".EnumType." in val:
                val=val.split(".")[-1]
            if key=="OperationState":
                state=clean(val)
            elif len(attrs["readings"])<16:
                label=re.sub("(?<=[a-z])(?=[A-Z])"," ",key)
                value=clean(val)+" "+clean(row.get("unit") or "")
                attrs["readings"].append([clean(label),value.strip()])
        if not state and not attrs["readings"]:
            raise VendorError("No reported appliance status. Check the monitor permission.")
        self.add("appliance",uid,self.name,state or "Status received",attrs,{})

    def read_sonos(self):
        uid=self.selected["id"]
        base="/groups/"+segment(uid)
        status=self.request(base+"/playback")
        levels=self.request(base+"/groupVolume")
        supported=status.get("availablePlaybackActions") or {}
        attrs={"symbol":"speaker"}
        flags=0
        actions=set()
        state=status["playbackState"].removeprefix("PLAYBACK_STATE_").lower()
        for action,flag,ok in (("media_play",16384,state!="playing"),("media_pause",1,supported.get("canPause")),
                               
                               ("media_next_track",32,supported.get("canSkip")),("media_previous_track",16,supported.get("canSkipBack")),
                               ("volume_mute",8,type(levels.get("muted")) is bool),("volume_set",4,number(levels.get("volume")) and not levels.get("fixed"))):
            if ok:
                flags|=flag
                actions.add(action)
        attrs.update(supported_features=flags,is_volume_muted=levels.get("muted"))
        if flags&4:
            attrs["volume_level"]=levels["volume"]/100
        self.add("media_player",uid,self.name,state,attrs,actions)

    def write_sonos(self,uid,comp,action,args,allowed):
        value=playback_args(action,args)
        methods={"media_play":"play","media_pause":"pause","media_next_track":"skipToNextTrack",
                 "media_previous_track":"skipToPreviousTrack"}
        base="/groups/"+segment(uid)
        if action=="volume_mute":
            self.request(base+"/groupVolume/mute",{"muted":value})
        elif action=="volume_set":
            self.request(base+"/groupVolume",{"volume":value})
        else:
            self.request(base+"/playback/"+methods[action],{})

    def read_lifx(self):
        for d in self.request("/lights/all"):
            uid=identifier(d["id"])
            attrs={"brightness":round(float(d["brightness"])*255)}
            flags={"turn_on","turn_off","brightness"}
            if d.get("product",{}).get("capabilities",{}).get("has_color"):
                color=d["color"]
                rgb=colorsys.hsv_to_rgb(color["hue"]/360,color["saturation"],1)
                attrs.update(rgb_attributes([round(v*255) for v in rgb]))
                flags.add("color")
            self.add("light",uid,d.get("label") or "Lamp",d["power"],attrs,flags,online=d.get("connected") is True)

    def write_lifx(self,uid,comp,action,args,allowed):
        if action not in ("turn_on","turn_off"):
            raise VendorError("Unsupported light action.")
        mode,val=light_args(action,args)
        data={"power":"on" if action=="turn_on" else "off"}
        if mode=="brightness":
            data["brightness"]=val/100
        if mode=="color":
            if mode not in allowed:
                raise VendorError("This light has no colour controls.")
            data["color"]="rgb:"+",".join(map(str,val))
        result=self.request("/lights/id:"+segment(uid)+"/state",data,"PUT")
        if any(r.get("status")!="ok" for r in result.get("results",[])):
            raise VendorError("Light did not confirm the change.")

    def govee(self,feature=None):
        d=self.selected
        payload={"device":d["id"],"sku":d["sku"]}
        if feature:
            payload["capability"]=feature
        return self.request("/device/"+("control" if feature else "state"),
                            {"requestId":str(uuid.uuid4()),"payload":payload})

    def read_govee(self):
        d=self.selected
        caps={c["instance"]:c["type"] for c in d["caps"]}
        values={c["instance"]:c.get("state",{}).get("value") for c in self.govee()["payload"]["capabilities"]}
        state=values.get("powerSwitch")
        on=state in (1,"1",True)
        attrs={}
        kind="light" if d["type"].endswith(".light") else "switch"
        commands={}
        if "powerSwitch" in caps and state is not None and (kind=="light" or d["type"].endswith((".socket",".fan",".plug",".air_purifier"))):
            commands={"turn_on":True,"turn_off":True}
        if "brightness" in caps and number(values.get("brightness")):
            attrs["brightness"]=round(values["brightness"]*2.55)
        if "colorRgb" in caps and type(values.get("colorRgb")) is int:
            attrs.update(rgb_attributes([(values["colorRgb"]>>shift)&255 for shift in (16,8,0)]))
        online=values.get("online",True) not in (False,0,"0")
        if state is not None:
            self.add(kind,d["id"],self.name,"on" if on else "off",attrs,commands,online=online)
        for tag,unit in (("sensorTemperature","°C"),("sensorHumidity","%"),("battery","%")):
            if number(values.get(tag)):
                self.add("sensor",d["id"],self.name+" · "+tag,values[tag],{"unit_of_measurement":unit},{},component=tag,online=online)

    def write_govee(self,uid,comp,action,args,allowed):
        mode,value=light_args(action,args)
        instance={"power":"powerSwitch","brightness":"brightness","color":"colorRgb"}[mode]
        cap=next((c for c in self.selected["caps"] if c["instance"]==instance),None)
        if not cap:
            raise VendorError("Control unavailable.")
        if mode=="color":
            value=(value[0]<<16)|(value[1]<<8)|value[2]
        self.govee(dict(instance=instance,type=cap["type"],value=int(value)))

    def read_switchbot(self):
        d=self.selected
        uid=d["id"]
        raw=self.request("/devices/"+segment(uid)+"/status")["body"]
        family=d["type"].lower()
        power=raw.get("power")
        if power in ("on","off"):
            light=any(t in family for t in ("light","bulb","lamp"))
            commands={"turn_on","turn_off"} if light or "plug" in family else set()
            attrs={}
            if light and number(raw.get("brightness")):
                attrs["brightness"]=round(raw["brightness"]*2.55)
            self.add("light" if light else "switch",uid,self.name,power,attrs,commands)
        for key,unit in (("temperature","°C"),("humidity","%"),("battery","%"),("CO2","ppm"),
                         ("moveDetected",""),("openState",""),("doorState",""),("lightLevel","")):
            if isinstance(raw.get(key),(str,int,float)):
                self.add("sensor",uid,self.name+" · "+key,raw[key],{"unit_of_measurement":unit},{},component=key)

    def write_switchbot(self,uid,comp,action,args,allowed):
        mode,val=light_args(action,args)
        method="turnOn" if action=="turn_on" else "turnOff"
        param="default"
        if mode!="power":
            if mode!="brightness" or "brightness" not in self.rows[0]["attributes"]:
                raise VendorError("Control unavailable.")
            method,param="setBrightness",str(val)
        self.request("/devices/"+segment(uid)+"/commands",
                     dict(command=method,parameter=param,commandType="command"))
