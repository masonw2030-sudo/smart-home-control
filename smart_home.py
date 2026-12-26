"""A small, dependency-free Home Assistant light and switch controller."""

import argparse
import json
import math
import os
import re
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

ENTITY_ID = re.compile(r"(light|switch)\.[a-z0-9_]+\Z")
DOMAINS = ("light", "switch")
MAX_RESPONSE_BYTES = 2_000_000
MAX_TIMEOUT_SECONDS = 120


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        return None


class HomeAssistantError(Exception):
    """A safe, user-facing Home Assistant request error."""


def validate_token(token):
    """Reject credentials that cannot be safely placed in an HTTP header."""
    if (
        not isinstance(token, str)
        or not token
        or not token.isascii()
        or any(ord(character) < 0x21 or ord(character) > 0x7E for character in token)
    ):
        raise HomeAssistantError(
            "HA_TOKEN must be a non-empty printable ASCII credential"
        )
    return token


def validate_base_url(value):
    """Validate and normalize an HTTP(S) Home Assistant base URL."""
    try:
        parsed = urlsplit(value)
        parsed.port
    except ValueError:
        raise HomeAssistantError("HA_URL must be a valid http(s) URL") from None
    if (
        parsed.scheme not in ("http", "https")
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
    ):
        raise HomeAssistantError(
            "HA_URL must be an http(s) URL without credentials, query, or fragment"
        )
    return value.rstrip("/")


class HomeAssistantClient:
    def __init__(self, base_url, token, timeout=10, allow_insecure_http=False):
        self.base_url = validate_base_url(base_url)
        self.token = validate_token(token)
        if (
            not math.isfinite(timeout)
            or timeout <= 0
            or timeout > MAX_TIMEOUT_SECONDS
        ):
            raise HomeAssistantError(
                f"Timeout must be greater than zero and at most {MAX_TIMEOUT_SECONDS} seconds"
            )
        if urlsplit(self.base_url).scheme == "http" and not allow_insecure_http:
            raise HomeAssistantError(
                "Refusing to send the token over HTTP; pass --allow-insecure-http "
                "only on a trusted network"
            )
        self.timeout = timeout

    def request(self, path, payload=None):
        data = None if payload is None else json.dumps(payload).encode("utf-8")
        request = Request(
            self.base_url + path,
            data=data,
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json",
            },
        )
        try:
            with build_opener(NoRedirect()).open(request, timeout=self.timeout) as response:
                body = response.read(MAX_RESPONSE_BYTES + 1)
            if len(body) > MAX_RESPONSE_BYTES:
                raise HomeAssistantError("Home Assistant response is too large")
            return json.loads(body)
        except HomeAssistantError:
            raise
        except HTTPError as exc:
            exc.close()
            raise HomeAssistantError(
                f"Home Assistant returned HTTP {exc.code}. Check the URL, access token, "
                "and API permissions."
            ) from None
        except (URLError, TimeoutError, OSError):
            raise HomeAssistantError(
                "Could not reach Home Assistant. Check the URL, network, TLS, and timeout."
            ) from None
        except (json.JSONDecodeError, UnicodeDecodeError):
            raise HomeAssistantError("Home Assistant returned invalid JSON") from None

    def states(self):
        result = self.request("/api/states")
        if not isinstance(result, list):
            raise HomeAssistantError("Home Assistant returned an unexpected states response")
        return [
            item
            for item in result
            if isinstance(item, dict)
            and isinstance(item.get("entity_id"), str)
            and item["entity_id"].startswith(("light.", "switch."))
        ]

    def control(self, action, entity_id):
        if action not in ("on", "off"):
            raise HomeAssistantError("Action must be 'on' or 'off'")
        if not ENTITY_ID.fullmatch(entity_id or ""):
            raise HomeAssistantError(
                "Use a light or switch entity ID, such as light.kitchen"
            )
        domain = entity_id.split(".", 1)[0]
        return self.request(
            f"/api/services/{domain}/turn_{action}", {"entity_id": entity_id}
        )


def build_parser():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("list", "on", "off"))
    parser.add_argument("entity", nargs="?", help="light or switch entity ID")
    parser.add_argument(
        "--domain", choices=DOMAINS, help="limit list output to one entity domain"
    )
    parser.add_argument(
        "--json", action="store_true", help="print the Home Assistant response as JSON"
    )
    parser.add_argument(
        "--timeout", type=float, default=10, help="request timeout in seconds (default: 10)"
    )
    parser.add_argument(
        "--allow-insecure-http",
        action="store_true",
        help="allow sending the access token over unencrypted HTTP",
    )
    return parser


def main(argv=None):
    parser = build_parser()
    args = parser.parse_args(argv)
    if (
        not math.isfinite(args.timeout)
        or args.timeout <= 0
        or args.timeout > MAX_TIMEOUT_SECONDS
    ):
        parser.error(f"--timeout must be greater than zero and at most {MAX_TIMEOUT_SECONDS}")
    if args.action == "list" and args.entity:
        parser.error("The list action does not take an entity")
    if args.action != "list" and (not args.entity or args.domain):
        parser.error("on/off require one entity and do not accept --domain")

    base_url = os.environ.get("HA_URL", "").strip()
    token = os.environ.get("HA_TOKEN", "")
    if not base_url or not token:
        parser.error("Set HA_URL and HA_TOKEN in the environment before running this tool")

    try:
        client = HomeAssistantClient(
            base_url,
            token,
            args.timeout,
            allow_insecure_http=args.allow_insecure_http,
        )
        if urlsplit(client.base_url).scheme == "http":
            print("Warning: HTTP sends the access token unencrypted.", file=sys.stderr)
        if args.action == "list":
            states = client.states()
            if args.domain:
                states = [item for item in states if item["entity_id"].startswith(args.domain + ".")]
            if args.json:
                print(json.dumps(states, indent=2))
            else:
                for item in states:
                    print(f"{item['entity_id']}: {item.get('state', 'unknown')}")
                if not states:
                    print("No matching lights or switches found.")
        else:
            result = client.control(args.action, args.entity)
            if args.json:
                print(json.dumps(result, indent=2))
            else:
                print(f"Turned {args.entity} {args.action}.")
    except HomeAssistantError as exc:
        print(f"Home Assistant request failed: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
