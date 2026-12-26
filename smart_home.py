"""A small Home Assistant light and switch controller."""
import argparse
import json
import os
import re
import sys
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("action", choices=("list", "on", "off"))
parser.add_argument("entity", nargs="?", help="light or switch entity ID")
args = parser.parse_args()
url = os.environ.get("HA_URL", "").rstrip("/")
token = os.environ.get("HA_TOKEN", "")
if not url or not token:
  parser.error("Set HA_URL and HA_TOKEN before running this tool")
if args.action == "list" and args.entity:
  parser.error("The list action does not take an entity")
if args.action != "list" and not re.fullmatch(r"(light|switch)\.[a-z0-9_]+", args.entity or ""):
  parser.error("Use a light or switch entity ID, such as light.kitchen")
path = "/api/states" if args.action == "list" else f"/api/services/{args.entity.split('.')[0]}/turn_{args.action}"
data = None if args.action == "list" else json.dumps({"entity_id": args.entity}).encode("utf-8")
request = Request(url + path, data=data, headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
try:
  with urlopen(request, timeout=10) as response:
    result = json.load(response)
except (HTTPError, URLError, TimeoutError, ValueError) as exc:
  print(f"Home Assistant request failed: {exc}", file=sys.stderr)
  sys.exit(1)
if args.action == "list":
  for item in result:
    if item.get("entity_id", "").startswith(("light.", "switch.")):
      print(f"{item['entity_id']}: {item['state']}")
else:
  print(f"Sent {args.action} to {args.entity}")
