# Home Assistant Control

A small, local-first client for an existing Home Assistant instance. The dependency-free static dashboard connects directly from a modern browser; an optional Python CLI supports simple scripts. There is no backend, account system, demo mode, or simulated device data.

This is a focused companion for quick state checks and a few common controls, not a replacement for Home Assistant's full UI. Use the Home Assistant UI for integrations, entity configuration, automations, history, diagnostics, and controls not listed here.

## Capability overview

| Entity | Dashboard | CLI |
| --- | --- | --- |
| `light.*` | Live state, on/off; brightness and color temperature when advertised by the entity | List state; on/off |
| `fan.*` | Live state, on/off | Not supported |
| `climate.*` | Live state; target temperature when the entity advertises support and a valid range | Not supported |
| `sensor.*`, `binary_sensor.*` | Live, read-only state; attention filter for `unknown`/`unavailable` | Not supported |
| `switch.*` | Live, read-only state | List state; on/off |
| Locks, alarms, covers and other domains | Not shown or controlled | Not supported |

The dashboard only offers controls for the listed entity capabilities. Unknown or unavailable entities cannot be controlled. “Unavailable” is Home Assistant's reported entity state; it does not prove that a physical device is offline. Generic switches are read-only in the dashboard because their physical effects cannot be inferred safely.

**Needs attention** filters the supported entities whose state is exactly `unknown` or `unavailable`. Search and domain filters still apply. Counts distinguish entities matching the active filters, total supported entities, and entities needing attention.

## Start the dashboard

1. Use a modern browser and Python 3.9 or newer. No Python packages, Node modules, or build step are needed to run the dashboard.
2. Check that your entities are already added and enabled in Home Assistant. Create a long-lived access token from your Home Assistant user profile's **Security** page.
3. In the project directory, run a loopback-only static server:

   **Windows PowerShell**
   ```powershell
   py -m http.server 8000 --bind 127.0.0.1
   ```

   **macOS / Linux**
   ```sh
   python3 -m http.server 8000 --bind 127.0.0.1
   ```

4. Open `http://127.0.0.1:8000` in the browser running on the same computer. Enter the Home Assistant host as a bare IPv4 address (default port `8123`) or a complete `http://` / `https://` URL. Explicit URL ports and paths are retained.
5. Prefer HTTPS. For local HTTP only, check the per-connection acknowledgment that the token will be sent unencrypted. Paste the token and connect. Editing the destination disconnects and clears the prior authorization; the warning must be acknowledged again.

This repository's automated tests run in the available Python 3.12 and Node.js 26 environments. The instructions above are examples for PowerShell, macOS, and Linux; those operating systems themselves have not been independently tested here.

### Trust and browser-origin notes

The dashboard sends the token from the browser directly to Home Assistant over WebSocket; this project has no server-side token proxy. Use HTTPS for remote access. If using HTTP, use only a trusted private network and explicitly accept that the token and traffic are unencrypted. An HTTPS-hosted page cannot connect to an HTTP Home Assistant endpoint because browsers block mixed content.

Home Assistant may need to allow the exact dashboard origin in its HTTP CORS configuration. For the loopback server above, that origin is `http://127.0.0.1:8000`; do not use wildcard origins. Keep the static server bound to loopback and do not expose it to an untrusted network. The page does not store tokens in browser storage and clears the input after connecting/disconnecting, but cannot control browser memory, extensions, or password-manager behavior. Revoke tokens when no longer needed.

## Troubleshooting

- **Browser cannot connect:** verify the Home Assistant host, port, proxy path, and TLS certificate. Check WebSocket support and allow the exact dashboard origin if Home Assistant CORS requires it.
- **Authentication fails:** create a new long-lived token in Home Assistant and enter it again. Never paste a token into an issue or log.
- **Snapshot works, but live updates do not:** the dashboard falls back to a snapshot and manual Refresh if subscription fails. Check WebSocket/proxy support and the browser console.
- **An entity is missing:** add and enable it in Home Assistant first. Only domains in the capability table are displayed.
- **An entity needs attention:** `unknown` and `unavailable` are Home Assistant states, not proof that hardware is physically offline.
- **A control is disabled:** the entity may be unknown/unavailable, the capability may not be advertised, or a request may still be pending. Use Home Assistant's full UI for other controls.
- **An HTTPS page refuses HTTP Home Assistant:** browsers block mixed content. Use HTTPS for Home Assistant too; do not work around this browser security boundary.

## Optional CLI

The CLI requires Python 3.9+ and no external packages. Use HTTPS where possible. For a token prompt that avoids shell history, choose the snippet for your shell:

**Bash**
```bash
export HA_URL="https://homeassistant.example:8123"
read -r -s -p 'Home Assistant token: ' HA_TOKEN
printf '\n'
export HA_TOKEN
```

**zsh**
```zsh
export HA_URL="https://homeassistant.example:8123"
read -r -s 'HA_TOKEN?Home Assistant token: '
print
export HA_TOKEN
```

Run read-only checks and list operations:
```sh
python3 check_connection.py
python3 smart_home.py list
python3 smart_home.py list --domain light --json
```

`check_connection.py` only performs a read-only states request and prints counts of lights and switches. `smart_home.py list` reports light and switch states. Its `on` and `off` actions call the matching service:
```sh
python3 smart_home.py on light.kitchen
python3 smart_home.py off switch.fan
unset HA_TOKEN
```

Both Python entry points and their library request paths refuse authenticated HTTP requests unless `--allow-insecure-http` is explicitly supplied for that invocation. Use this only on a trusted private network; the tools print an unencrypted-HTTP warning. See `python3 smart_home.py --help` for other options.

Python clients reject empty, non-ASCII, whitespace, and control-character tokens before constructing HTTP headers. Keep tokens in environment variables or enter them through a hidden prompt; never include them in shared logs or reports.

## Read-only smoke test with your own instance

This checklist uses only reads; do not press dashboard control buttons during the smoke test.

1. Add and enable at least one real light, fan, climate entity, sensor, and binary sensor in Home Assistant if available. No example entities are generated by this project.
2. Start the local server and connect with the host and token for your own instance. Confirm that the dashboard shows only supported entities from that instance.
3. Confirm sensors are read-only; use search and domain filters, then reset filters. Toggle **Needs attention** to find only supported entities reported as `unknown` or `unavailable`.
4. In Home Assistant's own UI, change a tested entity state. Confirm the dashboard updates from `state_changed`. Remove or disable an entity there and confirm the dashboard removes it. These actions are performed in your Home Assistant, not by this smoke-test checklist.
5. Optionally run `python3 check_connection.py` and `python3 smart_home.py list` with your token environment set. These commands do not change device state.
6. Disconnect or reload the page and confirm that entity state is cleared and the token input is empty.

Do not include tokens, private URLs, entity identifiers, or household details when sharing test results.

## Architecture

```text
Modern browser ── WebSocket auth + subscribe_events(state_changed) + get_states ──> Home Assistant
      │                   └── allow-listed service calls for advertised controls ──> Home Assistant
      └── static index.html only; no backend, storage, analytics, or telemetry

Optional Python CLI ── authenticated HTTP GET/POST ──> Home Assistant
```

The dashboard subscribes to `state_changed` before requesting its initial snapshot, buffers events while the snapshot is in flight, and reconciles by Home Assistant update timestamps. Home Assistant uses the outbound subscription request ID for both its success result (which may be `null`) and subsequent event messages. Manual Refresh remains available if the event subscription is rejected. All state, request IDs, pending requests, and event handlers are scoped to the active connection.

## Tests

Run tests using runtimes already installed; no downloads or package installs are needed:
```sh
python3 -m unittest discover -v
node --test tests/dashboard.test.mjs
```

Python tests use the standard library, mocked responses, and an isolated loopback redirect check. Dashboard protocol tests use a local WebSocket test double. Neither suite needs credentials or connects to a real Home Assistant instance. Browser rendering can be checked by serving the page as above; automated browser tests are not included.

GitHub Actions runs both suites on pushes and pull requests. It does not contact a Home Assistant instance.

## Project notes

- [Security](SECURITY.md)
- [Accessibility scope and limitations](ACCESSIBILITY.md)
- [Community conduct](CODE_OF_CONDUCT.md)
- [Unreleased changelog](CHANGELOG.md)
- [Roadmap](ROADMAP.md)
- [Contributing and release checklist](CONTRIBUTING.md)
- [Bug report template](.github/ISSUE_TEMPLATE/bug_report.md) · [Feature request template](.github/ISSUE_TEMPLATE/feature_request.md) · [Pull request template](.github/pull_request_template.md)

This project is MIT-licensed; see [LICENSE](LICENSE).
