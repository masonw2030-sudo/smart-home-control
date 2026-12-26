"""Subset of the UPnP MediaRenderer specification for speakers on the local link."""
import http.client
import math
import re
import time
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree as ET

from nearby import clean, private, service_path, MEDIA_PORTS


class SpeakerError(Exception):
    pass


ACTIONS = {
    "media_play": ("Play",16384), "media_pause": ("Pause",1), "media_stop": ("Stop",4096),
    "media_next_track": ("Next",32), "media_previous_track": ("Previous",16),
    "volume_set": ("SetVolume",4), "volume_mute": ("SetMute",8)
}
TYPES = ("AVTransport","RenderingControl")
SERVICES = {name: f"urn:schemas-upnp-org:service:{name}:" for name in TYPES}
STATES={"PLAYING":"playing","PAUSED_PLAYBACK":"paused","STOPPED":"stopped",
        "NO_MEDIA_PRESENT":"idle","TRANSITIONING":"buffering"}


def xml(payload):
    if len(payload)>512_000 or b"\0" in payload or b"<!DOCTYPE" in payload.upper() or b"<!ENTITY" in payload.upper():
        raise SpeakerError("Unexpected speaker description.")
    try:
        root=ET.fromstring(payload.decode("utf-8-sig"))
        for element in root.iter():
            element.tag=element.tag.rsplit("}",1)[-1]
        return root
    except (UnicodeError,ValueError,ET.ParseError,RecursionError):
        raise SpeakerError("The speaker sent an unreadable response.") from None


def txt(node,key):
    return (node.findtext(key) or "").strip()


class Player:
    def __init__(self,address,port,path):
        if not private(address) or port not in MEDIA_PORTS or not service_path(path):
            raise SpeakerError("Invalid local speaker address.")
        self.ip=address
        self.port=port
        self.path=path
        self.name=""
        self.model=""
        self.actions={}
        self.maximum=100
        self.deadline=0
        self.ready=False

    def resource(self,ref):
        # Only same-host, same-port relative or absolute control/description paths.
        if not ref or len(ref)>320 or any(ord(c)<33 or ord(c)>126 for c in ref):
            raise SpeakerError("Unexpected speaker service address.")
        try:
            url=urlsplit(urljoin(f"http://{self.ip}:{self.port}{self.path}",ref))
            if (url.scheme=="http" and url.hostname==self.ip and (url.port or 80)==self.port and
                    url.username is None and url.password is None and not url.query and not url.fragment
                    and service_path(url.path)):
                return url.path
        except ValueError:
            pass
        raise SpeakerError("The speaker advertised an external service address.")

    def fetch(self,path,action=None,payload=None):
        remaining=self.deadline-time.monotonic()
        if remaining<=0:
            raise SpeakerError("Speaker timed out.")
        conn=http.client.HTTPConnection(self.ip,self.port,timeout=min(2.2,remaining))
        try:
            headers={"Connection":"close","Accept":"text/xml, application/xml, */*"}
            if action:
                headers.update({'Content-Type':'text/xml; charset="utf-8"', 'SOAPACTION':'"'+action+'"'})
            conn.request("POST" if action else "GET",path,body=payload,headers=headers)
            result=conn.getresponse()
            if not 200<=result.status<300:
                raise SpeakerError("This speaker declined the request. Check its local controls and playback source.")
            return xml(result.read(512001))
        except (OSError,http.client.HTTPException):
            raise SpeakerError("Speaker unavailable. Check power and Wi-Fi.") from None
        finally:
            conn.close()

    def configure(self):
        root=self.fetch(self.path)
        self.name=clean(txt(root,".//roomName") or txt(root,".//friendlyName"))
        self.model=clean(txt(root,".//modelName"))
        found=set()
        self.actions.clear()
        for service in root.iter("service"):
            urn=txt(service,"serviceType")
            kind=next((key for key,prefix in SERVICES.items() if urn in (prefix+"1",prefix+"2",prefix+"3")),None)
            if not kind or kind in found:
                continue
            found.add(kind)
            try:
                path=self.resource(txt(service,"controlURL"))
                spec=self.fetch(self.resource(txt(service,"SCPDURL")))
            except SpeakerError:
                continue
            if kind=="RenderingControl":
                for var in spec.iter("stateVariable"):
                    if txt(var,"name")=="Volume":
                        maximum=txt(var,"allowedValueRange/maximum")
                        if re.fullmatch(r"[0-9]{1,5}",maximum) and 0<int(maximum)<=65535:
                            self.maximum=int(maximum)
            permitted=({"GetVolume","SetVolume","GetMute","SetMute"} if kind=="RenderingControl" else
                       {"Play","Pause","Stop","Next","Previous","GetTransportInfo","GetCurrentTransportActions"})
            for action in spec.iter("action"):
                method=txt(action,"name")
                if method in permitted:
                    self.actions[method]=(urn,path)
        if not self.actions:
            raise SpeakerError("This player does not advertise compatible local controls.")
        self.ready=True

    def call(self,method,**params):
        if method not in self.actions:
            raise SpeakerError("That control is unavailable on this speaker.")
        urn,path=self.actions[method]
        request=ET.Element("s:Envelope",{"xmlns:s":"http://schemas.xmlsoap.org/soap/envelope/",
            "s:encodingStyle":"http://schemas.xmlsoap.org/soap/encoding/"})
        command=ET.SubElement(ET.SubElement(request,"s:Body"),"u:"+method,{"xmlns:u":urn})
        ET.SubElement(command,"InstanceID").text="0"
        for key,value in params.items():
            ET.SubElement(command,key).text=str(value)
        reply=self.fetch(path,urn+"#"+method,ET.tostring(request,encoding="utf-8",xml_declaration=True))
        action=reply.find(".//"+method+"Response")
        if action is None:
            raise SpeakerError("The speaker did not confirm this action.")
        return {node.tag:(node.text or "").strip() for node in action}

    def state(self):
        self.deadline=time.monotonic()+9
        if not self.ready:
            self.configure()
        attrs={}
        state="idle"
        available=set(self.actions)
        got_data=False
        for method,key in (("GetTransportInfo","CurrentTransportState"),("GetVolume","CurrentVolume"),
                           ("GetMute","CurrentMute"),("GetCurrentTransportActions","Actions")):
            if method not in self.actions:
                continue
            try:
                args={"Channel":"Master"} if method in ("GetVolume","GetMute") else {}
                value=self.call(method,**args).get(key)
            except SpeakerError:
                value=None
            if method=="GetTransportInfo" and value in STATES:
                state=STATES[value]
                got_data=True
            elif method=="GetVolume" and value and value.isdigit() and len(value)<=5:
                attrs["volume_level"]=min(1,int(value)/self.maximum)
                got_data=True
            elif method=="GetMute" and value and value.lower() in ("0","1","false","true"):
                attrs["is_volume_muted"]=value.lower() in ("1","true")
                got_data=True
            elif method=="GetCurrentTransportActions" and value is not None:
                allowed={x.strip().lower() for x in value.split(",")}
                available={x for x in available if x.startswith("Set") or x.lower() in allowed}
        if not got_data:
            raise SpeakerError("No readable playback or volume state. Check local control permissions.")
        if "volume_level" not in attrs:
            available.discard("SetVolume")
        if "is_volume_muted" not in attrs:
            available.discard("SetMute")
        attrs["supported_features"]=sum(bit for act,bit in ACTIONS.values() if act in available)
        if self.model:
            attrs["model"]=self.model
        return state,attrs

    def send(self,service,args,flags):
        if not isinstance(service,str) or service not in ACTIONS or not isinstance(args,dict):
            raise SpeakerError("Unsupported speaker control.")
        method,flag=ACTIONS[service]
        if not flag&flags:
            raise SpeakerError("Playback changed. Check available controls.")
        self.deadline=time.monotonic()+2.5
        if method=="SetVolume":
            level=args.get("volume_level")
            if set(args)!={"volume_level"} or type(level) not in (int,float) or not 0<=level<=1 or not math.isfinite(level):
                raise SpeakerError("Volume must be between 0 and 100 percent.")
            self.call(method,Channel="Master",DesiredVolume=round(level*self.maximum))
        elif method=="SetMute":
            muted=args.get("is_volume_muted")
            if set(args)!={"is_volume_muted"} or type(muted) is not bool:
                raise SpeakerError("Choose mute or unmute.")
            self.call(method,Channel="Master",DesiredMute=int(muted))
        elif args:
            raise SpeakerError("Unexpected playback arguments.")
        else:
            self.call(method,**({"Speed":1} if method=="Play" else {}))
