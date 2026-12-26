# Smart Home Control

A small MIT-licensed, dependency-free Home Assistant client. The command-line tools use Home Assistant's HTTP API; the single-page dashboard uses its WebSocket API. Both show real entities from your instance—there is no demo mode or simulated device list.

## Before you connect

Add and configure your devices in Home Assistant first. This project can only show devices that Home Assistant has discovered and enabled. The dashboard and CLI currently support `light.*` and `switch.*` entities.

Create a Home Assistant long-lived access token from your user profile under **Security**. Treat it like a password: anyone with it can act with your Home Assistant account's permissions. Use a trusted computer, do not share or commit the token, and revoke it in Home Assistant when finished.

Set the instance URL and enter the token at a hidden prompt in your shell. The token is held in the shell environment for these commands; neither Python tool saves it:

```bash
export HA_URL="http://192.168.1.50:8123"
read -r -s -p "Home Assistant token: " HA_TOKEN
printf '\n'
export HA_TOKEN

python3 check_connection.py --allow-insecure-http
python3 smart_home.py list --allow-insecure-http
python3 smart_home.py on light.kitchen --allow-insecure-http
python3 smart_home.py off switch.fan --allow-insecure-http
python3 smart_home.py list --domain light --json --allow-insecure-http

unset HA_TOKEN
```

`check_connection.py` is read-only: it checks the connection and reports counts of lights and switches. `smart_home.py list` displays supported entity IDs and states; `on` and `off` call the corresponding Home Assistant service for one entity. Use `python3 smart_home.py --help` for options, including JSON output and request timeout. The CLI warns when `HA_URL` uses unencrypted HTTP.

Use an `https://` `HA_URL` when available; HTTPS commands do not need an extra option. Both Python commands refuse to send the token over HTTP unless you explicitly append `--allow-insecure-http` (for example, `python3 check_connection.py --allow-insecure-http` or `python3 smart_home.py list --allow-insecure-http`). That opt-in is per invocation and is intended only for a trusted private network. HTTP sends the bearer token and device data unencrypted.

## Dashboard

From the project directory, serve the static page on the local computer:

```sh
python3 -m http.server --bind 127.0.0.1 8000
```

Open `http://127.0.0.1:8000` in a browser. Enter either a bare IPv4 address (the dashboard uses port `8123`) or a full Home Assistant `http://` or `https://` URL, then paste the access token and connect. HTTPS is preferred. Before every HTTP connection—including a bare IPv4 address—the dashboard requires checking an explicit warning that the token will be sent unencrypted. Changing the destination or attempting a connection clears that acknowledgment. The dashboard lists actual lights and switches, with search, domain filters, refresh, and on/off controls. State changes made elsewhere require a manual refresh; live push updates are not implemented. Unsupported entities and unavailable/unknown states are not controllable.

The dashboard connects directly from your browser to Home Assistant; it has no backend. A separate browser origin or reverse proxy may require allowing that exact origin in Home Assistant's HTTP CORS configuration. If the page is served from the command above, the origin is `http://127.0.0.1:8000`; avoid wildcard origins. Do not expose the local web server or the dashboard to an untrusted network.

HTTP does not encrypt the access token or traffic. Use HTTPS for remote access and a trusted private network for local HTTP. An HTTPS-hosted dashboard cannot connect to an insecure HTTP Home Assistant URL because browsers block mixed content. The page does not write the token to storage and clears the input on connect/disconnect; browser memory, extensions, and password-manager behavior cannot be guaranteed to be erased or disabled. Reload or disconnect to end the session, and revoke tokens that are no longer needed.

## Tests

No third-party packages are required. The tests use mocked Home Assistant responses and a loopback-only redirect test; they never connect to a real Home Assistant instance or control real devices.

```sh
python3 -m unittest discover -v
node --test tests/dashboard.test.mjs
```

The Python suite uses only the standard library. The dashboard behavior tests require an already-installed Node.js runtime (version 18 or newer); no package installation is needed. They exercise the page's WebSocket protocol with a test double, including authentication, listing, service calls, reconnects, and timeouts. A live Home Assistant instance is intentionally not required or contacted.
