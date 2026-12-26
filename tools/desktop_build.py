"""Build the local double-click app with an isolated interpreter and embedded UI."""
from pathlib import Path
import platform
import plistlib
import shutil
import subprocess
import sys
import os
import hashlib

from package import FILES


def build():
    mac = sys.platform == "darwin"
    if not (mac or sys.platform == "win32"):
        raise SystemExit("Use a Mac or Windows runner.")
    target = "Mac" if mac else "Windows"
    print(target, platform.machine(), flush=True)
    if mac and platform.machine().lower() != "arm64":
        raise SystemExit("Expected an Apple silicon runner.")
    inputs = ["--add-data="+name+os.pathsep+"." for name in FILES
              if Path(name).suffix in {".js", ".html", ".css", ".svg"}]
    subprocess.run([sys.executable,"-m","PyInstaller","--noconfirm","--clean","--onedir",
                   "--windowed","--noupx","--name","Forma","--icon","docs/icon.png",
                   "--osx-bundle-identifier","app.forma.home",*inputs,"desktop.py"],check=True)
    output = Path("desktop-build")
    output.mkdir(exist_ok=True)
    name = "Forma-"+target
    zipped = output/(name+".zip")
    if mac:
        app = Path("dist/Forma.app")
        plist=app/"Contents"/"Info.plist"
        info=plistlib.loads(plist.read_bytes())
        info["NSLocalNetworkUsageDescription"]="Forma looks for compatible speakers, lights and home devices when you choose Wi-Fi."
        info["CFBundleShortVersionString"]="2.2.12"
        info["CFBundleVersion"]="221"
        plist.write_bytes(plistlib.dumps(info))
        subprocess.run(["codesign","--force","--sign","-",str(app)],check=True)
        subprocess.run(["codesign","--verify","--deep","--strict",str(app)],check=True)
        subprocess.run(["ditto","-c","-k","--keepParent",str(app),str(zipped)],check=True)
        subprocess.run(["ditto","-x","-k",str(zipped),"build/launch-test"],check=True)
        binary = Path("build/launch-test/Forma.app/Contents/MacOS/Forma")
    else:
        shutil.make_archive(str(output/name),"zip",root_dir="dist",base_dir="Forma")
        shutil.unpack_archive(zipped,"build/launch-test")
        binary = Path("build/launch-test/Forma/Forma.exe")
    subprocess.run([str(binary.resolve()),"--check-build"],check=True,timeout=90)
    with zipped.open("rb") as handle:
        digest = hashlib.file_digest(handle,"sha256").hexdigest()
    (output/(zipped.name+".sha256")).write_text(f"{digest}  {zipped.name}\n",encoding="ascii",newline="\n")
    print(f"{zipped.name} passed boot, local registration and embedded resource checks. {zipped.stat().st_size} bytes. {digest}")


if __name__ == "__main__":
    build()
