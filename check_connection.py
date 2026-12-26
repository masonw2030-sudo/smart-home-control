"""Read-only Home Assistant connection check. No device states are changed.
Set HA_URL and HA_TOKEN in your environment, then run:
python3 check_connection.py
The access token is never printed or saved. Add devices in Home Assistant first.
"""

import json
import os
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

MAX_BYTES = 2_000_000

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl): return None
def validate_url(value):
    parts = urlsplit(value)
    if parts.scheme not in ("http", "https") or not parts.hostname: raise ValueError("Enter an http(s) Home Assistant URL.")
    if parts.username or parts.password or parts.query or parts.fragment: raise ValueError("URL must not contain credentials, query or fragment.")
    parts.port
    return value.rstrip("/")
def read_states(url, token):
    request = Request(url + "/api/states", headers={"Authorization": "Bearer " + token, "Accept": "application/json"})
    opener = build_opener(NoRedirect())
    with opener.open(request, timeout=10) as response:
        data = response.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES: raise ValueError("Response is too large.")
    states = json.loads(data)
    if not isinstance(states, list): raise ValueError("Unexpected response from Home Assistant.")
    return states
def main():
    url = os.environ.get("HA_URL", "").strip()
    token = os.environ.get("HA_TOKEN", "")
    if not url or not token:
        print("Set HA_URL and HA_TOKEN first.", file=sys.stderr)
        return 2
    try:
        url = validate_url(url)
        if urlsplit(url).scheme == "http": print("Warning: HTTP sends the token unencrypted.", file=sys.stderr)
        states = read_states(url, token)
    except HTTPError as exc:
        print(f"HTTP {exc.code}. Check URL and token; redirects are not followed.", file=sys.stderr)
        return 1
    except (URLError, TimeoutError, OSError, ValueError):
        print("Connection failed. Check the URL, network, TLS and token.", file=sys.stderr)
        return 1
    ids = [item.get("entity_id", "") for item in states if isinstance(item, dict)]
    lights = sum(isinstance(item, str) and item.startswith("light.") for item in ids)
    switches = sum(isinstance(item, str) and item.startswith("switch.") for item in ids)
    print(f"Connected. Found {lights} lights and {switches} switches.")
    print("If a device is missing, add or enable it in Home Assistant first.")
    return 0
if __name__ == "__main__": sys.exit(main())
    
