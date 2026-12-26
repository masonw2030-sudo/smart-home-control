"""Core Audio output list. Never enumerate microphones or start an audio capture."""
import ctypes as ct
import sys

UINT, PTR = ct.c_uint32, ct.c_void_p


def key(code):
    return int.from_bytes(code.encode("ascii"),"big")


class Property(ct.Structure):
    _fields_=[("selector",UINT),("scope",UINT),("element",UINT)]


class Outputs:
    def __init__(self):
        ca = ct.CDLL("/System/Library/Frameworks/CoreAudio.framework/CoreAudio")
        cf = ct.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
        self.size=ca.AudioObjectGetPropertyDataSize
        self.read=ca.AudioObjectGetPropertyData
        self.write=ca.AudioObjectSetPropertyData
        self.convert=cf.CFStringGetCString
        self.release=cf.CFRelease
        args=[UINT,ct.POINTER(Property),UINT,PTR]
        self.size.argtypes=args+[ct.POINTER(UINT)]
        self.read.argtypes=args+[ct.POINTER(UINT),PTR]
        self.write.argtypes=args+[UINT,PTR]
        self.convert.argtypes=[PTR,PTR,ct.c_long,UINT]
        self.convert.restype=ct.c_bool
        self.release.argtypes=[PTR]
        self.release.restype=None

    def length(self,device,name,scope):
        slot=Property(key(name),key(scope),0)
        size=UINT()
        if self.size(device,ct.byref(slot),0,None,ct.byref(size)):
            return 0
        return size.value

    def get(self,device,name,storage):
        slot=Property(key(name),key("glob"),0)
        size=UINT(ct.sizeof(storage))
        if self.read(device,ct.byref(slot),0,None,ct.byref(size),ct.byref(storage)):
            raise OSError("Audio output unavailable")
        return storage

    def label(self,device):
        ref=self.get(device,"lnam",PTR()).value
        if not ref:
            return ""
        buf=ct.create_string_buffer(1024)
        try:
            if self.convert(ref,buf,len(buf),0x08000100):
                return buf.value.decode("utf-8","replace")[:90]
            return ""
        finally:
            self.release(ref)

    def list(self):
        size=self.length(1,"dev#","glob")
        if not 0<size<=4096 or size%4:
            return []
        devices=self.get(1,"dev#",(UINT*(size//4))())
        selected=self.get(1,"dOut",UINT()).value
        kinds={"blue":"Bluetooth","blea":"Bluetooth","airp":"AirPlay","bltn":"Built-in",
               "hdmi":"HDMI","usb ":"USB","virt":"Virtual"}
        rows=[]
        for dev in devices:
            if dev and self.length(dev,"stm#","outp"):
                try:
                    label=self.label(dev)
                    transport=self.get(dev,"tran",UINT()).value.to_bytes(4,"big").decode("ascii","replace")
                    if label:
                        rows.append(dict(name=label,id=dev,kind=kinds.get(transport,"Audio"),active=dev==selected))
                except OSError:
                    continue
        return rows

    def choose(self,device,name):
        if type(device) is not int or not any(r["id"]==device and r["name"]==name for r in self.list()):
            raise ValueError("Select an available output first.")
        slot=Property(key("dOut"),key("glob"),0)
        value=UINT(device)
        if self.write(1,ct.byref(slot),0,None,ct.sizeof(value),ct.byref(value)):
            raise OSError("macOS declined the output change.")


def outputs():
    return Outputs().list() if sys.platform=="darwin" else []


def choose(body):
    if sys.platform!="darwin" or body.get("confirmed") is not True:
        raise ValueError("Select an available output first.")
    Outputs().choose(body.get("output"),body.get("name"))
