# Security

## Credentials and transport

Home Assistant long-lived access tokens are bearer credentials. Anyone who obtains a token can act with its account permissions.

- Prefer HTTPS for both dashboard and CLI connections.
- The dashboard requires per-connection confirmation before using `http://` / `ws://`, including a bare IPv4 address. Editing the target disconnects the prior connection, clears the token input, and resets confirmation.
- Python commands and their request helpers refuse HTTP by default. `--allow-insecure-http` (or `allow_insecure_http=True` when using the Python API) is explicit and intended only for a trusted private network.
- The CLI reads `HA_TOKEN` from the process environment. Use a hidden prompt, do not place the token in command arguments, shell history, source, or logs, and unset it after use.
- Python clients reject empty credentials, spaces, controls (including CR/LF), and non-ASCII characters before constructing an HTTP header.
- The static dashboard sends the token directly to Home Assistant; it has no backend and does not persist it. Browser memory, extensions, debugging tools, and password managers are outside the page's control.
- The project does not collect telemetry or send credentials to project services.

## Request boundaries

Authenticated Python requests validate HTTP(S) URLs, reject embedded URL credentials/query strings, refuse redirects, cap responses at 2 MB, cap timeouts at 120 seconds, and avoid including response bodies in HTTP errors. The dashboard scopes tokens, requests, subscription IDs, and event handlers to one WebSocket connection; response failures are generic and pending requests time out.

The dashboard only invokes allow-listed actions for light, fan, and supported climate target-temperature controls. Generic switches and all sensors are read-only; other domains, including locks, covers, and alarm entities, are not shown. This reduces accidental actions but is not a substitute for Home Assistant permissions or network controls.

## Reporting a vulnerability

Do not report vulnerabilities with real tokens, private URLs, entity IDs, screenshots, or household details. Use GitHub's private vulnerability reporting for this repository if it is enabled; otherwise contact a repository maintainer through a private channel available to you. Include sanitized reproduction steps and impact. Do not open a public issue containing secrets.
