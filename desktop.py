"""Desktop launcher. The UI and every account endpoint run on this computer."""
import http.client
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import subprocess
from threading import Thread
import time
import webbrowser

import server


def check_build():
    # Run from the actual packaged executable without touching a real profile.
    import television
    import household
    assert callable(television.client())
    assert household.AESGCM is not None
    import mac_audio
    import vendor
    import google.oauth2.id_token
    assert isinstance(mac_audio.outputs(),list)
    assert vendor.tls_context().get_ca_certs()

    import google.auth.transport.requests
    with tempfile.TemporaryDirectory() as directory, server.create_server(Path(directory), 0) as app:
        app.desktop = True
        Thread(target=app.serve_forever, daemon=True).start()
        try:
            port = app.server_port
            conn = http.client.HTTPConnection("localhost", port, timeout=8)
            conn.request("GET", "/")
            assert b"login.js" in conn.getresponse().read()
            conn.request("GET", "/guest")
            guest = conn.getresponse()
            assert b"account.js" in guest.read() and not guest.getheader("Set-Cookie")
            for path in server.STATIC:
                conn.request("GET", "/" + path)
                response = conn.getresponse()
                assert response.status == 200 and response.read(), path
            conn.request("POST", "/api/register",
                         json.dumps({"name":"app-check","password":"temporary-build-check"}),
                         {"Origin":f"http://localhost:{port}","Content-Type":"application/json"})
            response = conn.getresponse()
            assert response.status == 200 and json.loads(response.read())["session"]
            cookie = response.getheader("Set-Cookie").split(";")[0]
            conn.request("GET", "/api/home", headers={"Cookie": cookie})
            profile = json.loads(conn.getresponse().read())
            assert profile["desktop"] and profile["owner"]=="local:app-check" and profile["vault"]
            assert set(app.updates.files)==server.STATIC|{"login.html","index.html"}
            conn.request("POST", "/api/quit", json.dumps({"session":profile["session"]}),
                         {"Origin":f"http://localhost:{port}","Cookie":cookie,"Content-Type":"application/json"})
            assert conn.getresponse().status == 200 and app.quitting
            conn.close()
        finally:
            app.shutdown()
            app.db.close()


def open_window(address):
    # Use the installed browser's app window so existing sessions, Bluetooth
    # permissions, downloads and external sign-in continue to work.
    candidates=[]
    if sys.platform=="darwin":
        candidates=[Path("/Applications")/(name+".app")/"Contents/MacOS"/name
                    for name in ("Google Chrome","Microsoft Edge","Chromium")]
    elif sys.platform=="win32":
        candidates=[Path(os.environ[root])/path for root in ("ProgramFiles","ProgramFiles(x86)")
                    if root in os.environ for path in ("Microsoft/Edge/Application/msedge.exe",
                                                        "Google/Chrome/Application/chrome.exe")]
    for executable in candidates:
        if executable.is_file():
            try:
                subprocess.Popen([str(executable),"--app="+address,"--window-size=1180,820"])
                return
            except OSError:
                continue
    webbrowser.open(address)


def start():
    os.umask(0o077)
    config = server.DATA/"google-client-id.txt"
    if not server.CLIENT and config.is_file():
        value = config.read_text(encoding="utf-8").strip()
        if re.fullmatch(r"[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com",value):
            server.CLIENT = value
    try:
        app = server.create_server(port=8050,online=True)
    except OSError:
        # Do not open whatever process happens to be listening on the default port.
        app = server.create_server(port=0,online=True)
        server.CLIENT = ""
    with app:
        app.desktop = True
        app.last_page = time.monotonic()
        app.timeout = 1
        address = f"http://localhost:{app.server_port}"
        # The OS may wait on the browser launcher, so service requests immediately.
        Thread(target=open_window, args=(address,), daemon=True).start()
        try:
            while not app.quitting and time.monotonic()-app.last_page < 300:
                app.handle_request()
                app.service_actions()
        finally:
            with app.lock:
                app.db.close()


if __name__ == "__main__":
    if sys.argv[1:] == ["--check-build"]:
        check_build()
    else:
        start()
