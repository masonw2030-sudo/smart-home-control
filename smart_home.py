"""Control a single light or switch in Home Assistant. Reads HA_URL and HA_TOKEN."""
import argparse
import json
import os
import re
import sys
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, build_opener

from check_connection import NoRedirect, read_states, validate_url


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("list", "on", "off"))
    parser.add_argument("entity", nargs="?", help="light or switch entity ID")
    args = parser.parse_args()
    url, token = os.getenv("HA_URL", "").strip(), os.getenv("HA_TOKEN", "")
    if not url or not token:
        parser.error("Set HA_URL and HA_TOKEN before running this tool")
    if args.action == "list" and args.entity:
        parser.error("The list action does not take an entity")
    if args.action != "list" and not re.fullmatch(r"(light|switch)\.[a-z0-9_]+", args.entity or ""):
        parser.error("Use a light or switch entity ID, such as light.kitchen")
    try:
        url = validate_url(url)
        if urlsplit(url).scheme == "http":
            print("Warning: HTTP sends your token unencrypted.", file=sys.stderr)
        if args.action == "list":
            for item in read_states(url,token):
                if isinstance(item,dict) and str(item.get("entity_id","")).startswith(("light.","switch.")):
                    print(f"{item['entity_id']}: {item.get('state','unknown')}")
            return 0
        domain = args.entity.split(".")[0]
        request = Request(
            f"{url}/api/services/{domain}/turn_{args.action}",
            data=json.dumps({"entity_id":args.entity}).encode(),
            headers={"Authorization":f"Bearer {token}", "Content-Type":"application/json"},
        )
        with build_opener(NoRedirect()).open(request,timeout=10):
            print(f"Sent {args.action} to {args.entity}")
    except HTTPError as exc:
        print(f"HTTP {exc.code}. Check URL and token. Redirects are disabled.",file=sys.stderr)
        return 1
    except (OSError, ValueError):
        print("Request failed. Check URL, network and device state before retrying.",file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
