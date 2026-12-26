"""Read-only Home Assistant connection check. No device states are changed.
Set HA_URL and HA_TOKEN in your environment, then run:
python3 check_connection.py [--allow-insecure-http]
The access token is never printed or saved. Add devices in Home Assistant first.
"""

import argparse
import json
import math
import os
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

MAX_BYTES = 2_000_000
MAX_TIMEOUT_SECONDS = 120


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        return None


def validate_url(value):
    parts = urlsplit(value)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ValueError("Enter an http(s) Home Assistant URL.")
    if parts.username or parts.password or parts.query or parts.fragment:
        raise ValueError("URL must not contain credentials, query or fragment.")
    parts.port
    return value.rstrip("/")


def validate_token(token):
    """Reject credentials that cannot be safely placed in an HTTP header."""
    if (
        not isinstance(token, str)
        or not token
        or not token.isascii()
        or any(ord(character) < 0x21 or ord(character) > 0x7E for character in token)
    ):
        raise ValueError("Access token must be a non-empty printable ASCII credential.")
    return token


def read_states(url, token, allow_insecure_http=False, timeout=10):
    url = validate_url(url)
    token = validate_token(token)
    if (
        not math.isfinite(timeout)
        or timeout <= 0
        or timeout > MAX_TIMEOUT_SECONDS
    ):
        raise ValueError(
            f"Timeout must be greater than zero and at most {MAX_TIMEOUT_SECONDS} seconds."
        )
    if urlsplit(url).scheme == "http" and not allow_insecure_http:
        raise ValueError(
            "Refusing to send the token over HTTP without explicit opt-in."
        )
    request = Request(
        url + "/api/states",
        headers={"Authorization": "Bearer " + token, "Accept": "application/json"},
    )
    opener = build_opener(NoRedirect())
    with opener.open(request, timeout=timeout) as response:
        data = response.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("Response is too large.")
    states = json.loads(data)
    if not isinstance(states, list):
        raise ValueError("Unexpected response from Home Assistant.")
    return states


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--allow-insecure-http",
        action="store_true",
        help="allow sending the access token over unencrypted HTTP",
    )
    args = parser.parse_args(argv)
    url = os.environ.get("HA_URL", "").strip()
    token = os.environ.get("HA_TOKEN", "")
    if not url or not token:
        print("Set HA_URL and HA_TOKEN first.", file=sys.stderr)
        return 2
    try:
        url = validate_url(url)
        if urlsplit(url).scheme == "http":
            if not args.allow_insecure_http:
                print(
                    "Refusing to send the token over HTTP; use HTTPS or pass "
                    "--allow-insecure-http on a trusted network.",
                    file=sys.stderr,
                )
                return 2
            print(
                "Warning: HTTP sends the token unencrypted.",
                file=sys.stderr,
            )
        states = read_states(
            url, token, allow_insecure_http=args.allow_insecure_http
        )
    except HTTPError as exc:
        exc.close()
        print(
            f"HTTP {exc.code}. Check URL and token; redirects are not followed.",
            file=sys.stderr,
        )
        return 1
    except (URLError, TimeoutError, OSError, ValueError):
        print("Connection failed. Check the URL, network, TLS and token.", file=sys.stderr)
        return 1
    ids = [item.get("entity_id", "") for item in states if isinstance(item, dict)]
    lights = sum(isinstance(item, str) and item.startswith("light.") for item in ids)
    switches = sum(isinstance(item, str) and item.startswith("switch.") for item in ids)
    light_label = "light" if lights == 1 else "lights"
    switch_label = "switch" if switches == 1 else "switches"
    print(f"Connected. Found {lights} {light_label} and {switches} {switch_label}.")
    print("If a device is missing, add or enable it in Home Assistant first.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
