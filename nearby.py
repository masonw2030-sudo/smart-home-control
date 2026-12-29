"""User-initiated local service discovery. No enumeration of addresses or port probes."""
import ipaddress
import json
import re
import select
import socket
import struct
import time
from urllib.parse import urlsplit

NETWORKS = tuple(map(ipaddress.ip_network, ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")))
SERVICES = ("_http", "_wled", "_shelly", "_tasmota", "_esphomelib", "_home-assistant",
            "_openhab-server", "_airplay", "_raop", "_googlecast", "_hap")
TARGETS = ("urn:schemas-upnp-org:device:MediaRenderer:1",
           "urn:schemas-upnp-org:device:MediaRenderer:2",
           "urn:schemas-upnp-org:device:ZonePlayer:1")
# A description is accepted only from the IPv4 address that advertised it.
MEDIA_PORTS = {80, 1400, 2869, 5000, 52235, 8080, 8200, 8888, 9197, *range(49152,49162)}


def private(address):
    try:
        ip = ipaddress.IPv4Address(address)
        return isinstance(address,str) and ip.packed[-1] not in (0,255) and any(ip in net for net in NETWORKS)
    except (ValueError,TypeError):
        return False


def service_path(path):
    return (isinstance(path,str) and len(path) <= 220 and
            re.fullmatch(r"/[A-Za-z0-9_./~-]+",path) is not None and
            "//" not in path and ".." not in path and "/./" not in path)


def clean(text):
    return " ".join("".join(c for c in str(text) if c.isprintable()).split())[:48]


def parse_ssdp(packet, address):
    if not private(address) or len(packet)>8192:
        return None
    lines=packet.decode("latin-1").split("\r\n")
    if not lines[0].startswith("HTTP/1.1 200 "):
        return None
    headers={}
    for line in lines[1:]:
        if not line:
            break
        field, _, value=line.partition(":")
        headers[field.lower()]=value.strip()
    if headers.get("st") not in TARGETS:
        return None
    try:
        url=urlsplit(headers.get("location",""))
        if (url.scheme!="http" or url.hostname!=address or url.username is not None or
                url.password is not None or url.query or url.fragment or
                not service_path(url.path) or (url.port or 80) not in MEDIA_PORTS):
            return None
    except ValueError:
        return None
    is_sonos="ZonePlayer" in headers["st"] or "sonos" in headers.get("server","").lower()
    return dict(provider="speaker", address=address, name="Sonos speaker" if is_sonos else "Network player",
                symbol="speaker", port=url.port or 80, path=url.path, label="Speaker or TV")


def question(service):
    # RFC 6762 legacy unicast answer to our temporary source port.
    labels=(service,"_tcp","local")
    return (struct.pack("!6H",0,0,1,0,0,0)+b"".join(bytes([len(p)])+p.encode() for p in labels)
            +b"\0"+struct.pack("!HH",12,1))


def _name(data,at):
    parts=[]
    end=None
    total=0
    for _ in range(64):
        n=data[at]
        if n==0:
            return parts, end if end is not None else at+1
        if n&0xc0==0xc0:
            ptr=((n&63)<<8)|data[at+1]
            if ptr>=at:
                raise ValueError
            if end is None:
                end=at+2
            at=ptr
        else:
            total+=n+1
            if n>63 or total>255 or at+1+n>len(data):
                raise ValueError
            parts.append(data[at+1:at+1+n].decode("utf-8","replace"))
            at+=1+n
    raise ValueError


def parse_mdns(data, address):
    """Decode only known service types. Never follow records to other hosts."""
    if not private(address) or len(data)>9000:
        return []
    try:
        _,flags,questions,an,ns,ar=struct.unpack_from("!6H",data)
        if not flags&0x8000 or questions>32 or an+ns+ar>128:
            return []
        at=12
        for _ in range(questions):
            _,at=_name(data,at)
            at+=4
        seen={}
        for _ in range(an+ns+ar):
            labels,at=_name(data,at)
            kind,cls,ttl,length=struct.unpack_from("!HHIH",data,at)
            at+=10
            end=at+length
            if end>len(data):
                return []
            pos=at
            at=end
            if not ttl or cls&0x7fff!=1 or kind not in (12,16,33):
                continue
            if kind==12:
                labels,after=_name(data,pos)
                if after>end:
                    continue
            if len(labels)!=4 or [s.lower() for s in labels[2:]]!=["_tcp","local"]:
                continue
            service=labels[1].lower()
            if service not in SERVICES:
                continue
            key=(service,clean(labels[0]))
            info=seen.setdefault(key,{})
            if kind==16:
                while pos<end:
                    count=data[pos]
                    pos+=1
                    if pos+count>end:
                        break
                    k,_,v=data[pos:pos+count].decode("utf-8","replace").partition("=")
                    if k.lower() in ("fn","md","gen","model","app","friendly_name"):
                        info[k.lower()]=clean(v)
                    pos+=count
            if kind==33 and length>=7:
                info["port"]=struct.unpack_from("!H",data,pos+4)[0]
        return [x for (service,name),attrs in seen.items()
                if (x:=advertisement(service,name,attrs,address))]
    except (ValueError,IndexError,struct.error):
        return []


def advertisement(service,name,attrs,address):
    label=clean(attrs.get("fn") or attrs.get("friendly_name") or name)
    hint=(name+" "+attrs.get("app","")+" "+attrs.get("model","")).lower()
    kind=symbol=detail=""
    if service in ("_airplay","_raop","_googlecast"):
        kind,symbol="route","speaker"
        detail="Cast" if service=="_googlecast" else "AirPlay"
        if service=="_raop":
            label=label.split("@")[-1]
    elif service=="_hap":
        kind,symbol,detail="pair","cube","HomeKit · pairing required"
    elif service=="_home-assistant":
        kind,symbol,detail="ha","cube","Home hub"
    elif service=="_openhab-server":
        kind,symbol,detail="openhab","cube","Home hub"
    elif service=="_esphomelib":
        kind,symbol,detail="esp","sensor","Sensor or switch · web API required"
    elif service=="_wled" or "wled" in hint:
        kind,symbol,detail="wled","light","Light"
    elif service=="_shelly" or "shelly" in hint:
        modern=service=="_shelly" or attrs.get("gen","1")!="1" or "plus" in hint or "pro" in hint
        kind,symbol,detail="shelly" if modern else "shelly1","switch","Switch or sensor"
    elif service=="_tasmota" or "tasmota" in hint:
        kind,symbol,detail="tasmota","switch","Switch"
    if not kind or not label:
        return None
    if kind in ("wled","shelly","shelly1","tasmota") and attrs.get("port",80)!=80:
        return None
    return dict(name=label,address=address,provider=kind,symbol=symbol,label=detail)


WIZ_PORT=38899
WIZ_QUERY=b'{"method":"getPilot","params":{}}'


def wiz_advertisement(packet,address):
    if not private(address) or len(packet)>4096:
        return None
    try:
        payload=json.loads(packet)
        data=payload["result"]
        if payload["method"]!="getPilot" or type(data["state"]) is not bool:
            return None
        lamp="dimming" in data
        label="WiZ light" if lamp else "WiZ device"
        return dict(name=label,address=address,provider="wiz",symbol="light" if lamp else "plug",label=label)
    except (ValueError,KeyError,TypeError,RecursionError):
        return None


def discover(duration=2.8):
    """One short multicast window, opened only from the Wi-Fi picker."""
    results={}
    sent=False
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as udp:
        udp.bind(("",0))
        udp.setsockopt(socket.IPPROTO_IP,socket.IP_MULTICAST_TTL,1)
        messages=[(question(s),("224.0.0.251",5353)) for s in SERVICES]
        for target in TARGETS:
            msg=("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\n"
                 'MAN: "ssdp:discover"\r\nMX: 2\r\nST: '+target+"\r\n\r\n")
            messages.append((msg.encode(),("239.255.255.250",1900)))
        # One bounded, read-only WiZ pilot query on the local broadcast domain.
        try:
            udp.setsockopt(socket.SOL_SOCKET,socket.SO_BROADCAST,1)
            messages.append((WIZ_QUERY,("255.255.255.255",WIZ_PORT)))
        except OSError:
            pass
        for data,target in messages:
            try:
                udp.sendto(data,target)
                sent=True
            except OSError:
                continue
        if not sent:
            raise OSError("Local network unavailable.")
        # Readiness can change after select, and a single UDP destination
        # can reject a query while other devices are still replying.
        udp.setblocking(False)
        receive_error=None
        end=time.monotonic()+duration
        for _ in range(384):
            left=end-time.monotonic()
            try:
                if left<=0 or not select.select([udp],[],[],left)[0]:
                    break
                data,(addr,port)=udp.recvfrom(9096)
            except (BlockingIOError,InterruptedError,ConnectionResetError,ConnectionRefusedError) as error:
                receive_error=error
                continue
            if port==WIZ_PORT:
                item=wiz_advertisement(data,addr)
                entries=[item] if item else []
            elif port==5353:
                entries=parse_mdns(data,addr)
            else:
                item=parse_ssdp(data,addr)
                entries=[item] if item else []
            for entry in entries:
                k=(addr,entry["provider"])
                if k not in results or entry["name"]=="Sonos speaker":
                    results[k]=entry
        if receive_error is not None and not results:
            raise receive_error
        for (ip,kind),r in list(results.items()):
            if kind=="route" and (ip,"speaker") in results:
                player=results[ip,"speaker"]
                player["name"]=r["name"]
                del results[ip,kind]
            elif kind=="shelly1" and (ip,"shelly") in results:
                del results[ip,kind]
    return sorted(results.values(),key=lambda x:(x["provider"] in ("route","pair"),x["name"].lower()))[:48]
