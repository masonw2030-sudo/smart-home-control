# Forma

[Download for Apple silicon](https://github.com/masonw2030-sudo/smart-home-control/releases/latest/download/Forma-Mac.zip) · [Download for Windows x64](https://github.com/masonw2030-sudo/smart-home-control/releases/latest/download/Forma-Windows.zip) · [All editions and SHA-256 checksums](https://github.com/masonw2030-sudo/smart-home-control/releases/latest)

Connect a light, a sensor or a whole home hub. Check the readings, switch on the lights and organise devices by room. Forma runs on your computer and opens in your browser. Local accounts work offline. There is no Forma subscription, cloud account or separate server to run.

![Forma's Devices screen showing a light, a relay, energy readings and Bluetooth sensors](docs/devices.webp)

*Screenshots come from the running app. The automated tests supplied the example devices, readings and floor plans. Your home starts empty.*

## Get started

| Download | Launch |
| --- | --- |
| [Mac · Apple silicon](https://github.com/masonw2030-sudo/smart-home-control/releases/latest/download/Forma-Mac.zip) | Extract the archive and open **Forma.app**. Built and smoke-tested on macOS 26 ARM64. |
| [Windows · x64](https://github.com/masonw2030-sudo/smart-home-control/releases/latest/download/Forma-Windows.zip) | Extract the whole folder and open **Forma.exe**. Keep the other files beside it. |
| [Core · portable](https://github.com/masonw2030-sudo/smart-home-control/releases/latest/download/Forma-Core.zip) | All connections, account security, activity, recovery and room planning. Requires Python 3.11+ with scrypt. Also suitable for Raspberry Pi and Linux. |
| [Full · portable and offline materials](https://github.com/masonw2030-sudo/smart-home-control/releases/latest/download/Forma-Full.zip) | Core with 38 high-resolution surface scans. About 1 GB extracted. Includes the optional library for either desktop app. |

The two desktop packages include Python and the local companion that connects to your devices. No Terminal setup or Python installation is needed. These are independent open-source builds without Apple notarisation or a Windows publisher certificate. The OS may show a warning or block launch. Use the portable edition with your own Python installation if you prefer. Check each download against the matching SHA-256 file on the release page.

1. Choose **Continue as guest** to start without an account. For saving, choose **Create account** with a username or email and a unique password of at least 12 characters. An email here is a local account name. Google sign-in is separate.
2. In **Devices**, choose an integration. Start in **Monitor only** to check the readings. To send commands, reconnect and clear that checkbox after checking which equipment you are controlling.
3. Star frequently used devices. Press **⌘K** or **Ctrl+K** to search connected devices. Use the list button for a denser view. Open **Details** to see a device identifier.
4. Select the coloured connection indicator to review or disconnect sources. Click your profile initial to change the inactivity setting, change a local password, sign out or quit the desktop app.

Both desktop builds use a private loopback address. Closing all app tabs lets the companion exit after about five minutes. **Quit Forma** ends all sessions in that running copy immediately. The browser must run on the same computer. Do not forward the port.

### Guest mode

Each guest tab starts empty. You can connect devices and edit rooms, including using the Full surface library. The app keeps changes in memory without writing a profile, browser storage or cookies. Reloading, leaving or closing the tab discards the session. Guest sessions also expire after 15 minutes without input or 12 hours total. Real device commands still take effect. Select **Guest → Leave guest mode** to return.

To go straight to a guest tab from the extracted Full or Core folder, use `python3 server.py --guest --port 0`. This selects a free local port even if an older copy is still running.

## Take a look

![Choose from eight connection options with monitoring enabled by default](docs/connections.webp)

| Find a device | Check changes |
| --- | --- |
| ![Compact list view with power and brightness controls](docs/list.webp) | ![Activity timeline showing test readings and connection changes](docs/activity.webp) |
| **Choose access** | **Manage connections** |
| ![Read-only WLED connection with an optional saved address](docs/pair.webp) | ![Connected sources showing transport and permissions](docs/sources.webp) |
| **Local account** | **Automatic sign-out** |
| ![Sign in to a profile on this computer](docs/login.webp) | ![Security settings with a five-minute inactivity policy](docs/security.webp) |

<details>
<summary>Small-screen layouts</summary>

The interface adapts to narrow browser windows. These are phone-size browser tests. The desktop companion stays private to the computer running it.

<p>
  <img src="docs/mobile-login.webp" width="310" alt="Narrow local sign-in screen">
  <img src="docs/mobile-connections.webp" width="310" alt="Narrow integration picker">
</p>
</details>

## Connect a home

Start with **Devices** or **Connect home**. Choose an integration. The initial connection reads states only. **Monitor only** is selected by default. Leave it selected to disable commands for this source. For direct LAN integrations the server also rejects commands in this mode. For Home Assistant the restriction applies in Forma's interface. Use the least-privileged Home Assistant account available.

| Local integration | What Forma can read and control |
| --- | --- |
| [Home Assistant](https://developers.home-assistant.io/docs/api/websocket/) | All visible entities. Controls for compatible lights, switches, fans, input booleans, humidifiers, scenes, thermostat targets, media playback and volume. Other entities are read-only. |
| [WLED](https://kno.wled.ge/interfaces/json-api/) | Global power and brightness, main segment colour when supported |
| [Shelly Gen 2+](https://shelly-api-docs.shelly.cloud/gen2/) | Switches, light outputs, dimming, selected power, voltage, current, temperature, humidity and illuminance readings |
| [ESPHome web API](https://esphome.io/web-api/) | Choose one switch, light, sensor or binary sensor per connection by exact component name. Supports basic light brightness. |
| [Tasmota](https://tasmota.github.io/docs/Commands/) | Individual relay outputs reported as POWER or POWER1, POWER2 and so on in Status 11 |
| [openHAB](https://www.openhab.org/docs/configuration/restdocs.html) | Switch and dimmer commands plus selected number, colour, contact, player, date/time and shutter readings |

These clients use local APIs and require no paid Forma subscription. Hardware, hubs and manufacturer services are separate. Some firmware, access policies or device classes are unsupported. Do not switch a relay until you know what equipment it operates.

### Bluetooth LE

Use **Devices → Bluetooth LE → Choose sensor** in a browser with Web Bluetooth. The browser asks which device you want to share. Forma requests only the Battery and Environmental Sensing services, reads supported values every 30 seconds while visible and never writes to the sensor. The Bluetooth identifier stays in the browser. A digest can be saved with favourites or room assignments. Browser permissions may persist until revoked in site settings.

If the option is unavailable, try Chrome on a supported computer. Many products use proprietary services. Those may be available via a supported hub.

### Direct LAN connections

- Enter a **single private IPv4 address** such as the address shown for your device in your router. Only 10.x, 172.16–31.x and 192.168.x addresses ending in 1–254 are accepted. No DNS names, port overrides, redirects, automatic discovery or arbitrary device paths.
- Direct devices use HTTP port 80 or HTTPS port 443. openHAB uses 8080 or 8443. HTTPS verifies the certificate against the IP. An optional openHAB API token is accepted only over verified HTTPS. Direct connections to other devices require an already accessible API. Keep authentication enabled and use an authenticated hub integration if necessary.
- **Remember address on this profile** stores the name, address, protocol and component selection locally, only after a successful connection. Saved shortcuts require review. They never contain tokens or control permissions. Use **Forget** to remove one.
- Up to 16 direct connections per local session. Visible tabs refresh these every 15 seconds. Inactive direct links expire on the server after 30 minutes. The connections panel lists each source, transport and control mode. Disconnect when finished.
- HTTP traffic is unencrypted. Prefer HTTPS. Never forward a device or Forma port to the internet. Do not use an untrusted network.

### Home Assistant

Use your trusted server URL and a long-lived access token from your Home Assistant profile. Prefer HTTPS. HTTP exposes your token on the network. The browser connects directly over WebSocket, subscribes to live state changes and clears the token field. Forma never writes it to the profile. Reloading requires reconnecting. Pair [Bluetooth devices](https://www.home-assistant.io/integrations/bluetooth/) and other [integrations](https://www.home-assistant.io/integrations/) in Home Assistant first. This is also useful for devices without standard Web Bluetooth readings.

Use the device filters to search by source, room, type, name, entity ID or favourites. Assign several entities at once with **Assign devices** in the selected room. Devices retain their existing configuration on the hub. Assigned lighting turns the room gold when any of its lights reports on. Up to four controls appear in the planner, prioritising favourites. The **Activity** tab holds the last 150 events in memory. A command acknowledgement is not physical verification. Check device feedback before retrying. The app never resends commands automatically.

## Portable setup and account details

Install [Python 3.11 or newer](https://www.python.org/downloads/) with scrypt support. On macOS run **Start.command**. On Windows with the Python launcher use **Start.cmd**. Alternatively, open a terminal in the extracted folder and run

```sh
python3 server.py --open
```

Open [localhost:8050](http://localhost:8050) on that computer. Choose **Continue as guest** or create a local account. A local password must be at least 12 characters. Keep Terminal running. Press Ctrl+C to stop the server. If port 8050 is busy, add `--port 8051` to the command and use the displayed address.

Local accounts work offline using the Python standard library. Each profile has separate plans, favourites and room assignments. Sessions sign out after 15 minutes of inactivity by default and always expire within 12 hours or on restart. Open your profile initial to change a local password, choose **Security & sign-in** for a 5, 15, 30 or 60 minute inactivity limit, or sign out before sharing your computer. Password changes end the other sessions. Automatic sign-out applies on the server, and an open dashboard checks the session every 15 seconds. There is no email password reset.

**Layout history** holds up to 15 previous versions on this computer. Changes to device preferences alone do not consume a version. Restoring a plan is undoable. Importing a backup changes the layout only. Stale saves from other tabs are rejected. If you see a save conflict, download your current layout before reloading.

**Planner without accounts** — open index.html directly with the other files beside it. This separate file mode uses browser storage. It supports Home Assistant, Web Bluetooth where available, built-in finishes and JSON layout transfer. Direct LAN connections, account security and the offline scan library need the local server.

### Optional Google sign-in

1. Follow [Google's setup guide](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid). Configure the audience and branding, add any required test users and create a Web application OAuth client.
2. Add both `http://localhost` and `http://localhost:8050` as authorised JavaScript origins. No client secret is used.
3. For the desktop app, quit Forma and save the client ID as plain text in `~/.forma/google-client-id.txt` in your home directory. Open Forma again. If the default port is busy the desktop app uses another port and disables Google for that launch.
4. For the portable edition, stop Forma and restart from the project folder using the public client ID from Google.

```sh
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r requirements-google.txt
export GOOGLE_CLIENT_ID='replace-with-your-client-id.apps.googleusercontent.com'
python3 server.py --open
```

Visit [localhost:8050](http://localhost:8050) and sign out if needed. The Google button only loads when configured. Google authentication needs internet access. The server verifies the signed ID token using Google's library and keys the profile by Google's subject identifier. Google profiles remain separate from password profiles. Signing in on another computer does not sync the home.

## Build your home

![Example of the 3D planner with two storeys drawn during the automated test](docs/levels.webp)

Select **Floor plan** to start your own layout.

1. Drag across the grid in **Draw room** mode. Or use **Rooms → Add** to enter dimensions and coordinates. Rectangles default to a 50 cm snap and may share edges. Manual dimensions accept 10 cm steps with a minimum room width and depth of 50 cm.
2. Use **Move** to drag a room. The pencil edits its size, position, name, custom colour and finish. Choose plain flooring, boards or tiles. Undo and redo cover the last 60 layout edits in this session. Use ⌘Z or Ctrl+Z to undo, add Shift to redo, or press Escape to cancel a drag.
3. **Storeys → Add** creates the next level. Each storey has its own height. Choose **Copy rooms** to reuse the current layout with new room IDs. Devices stay assigned to the original rooms.
4. Choose **All levels** and drag to orbit. Use the mouse wheel or + and − to zoom, Shift-drag to pan, and **2D** for a top view. The grid button shows or hides the grid. Fit restores the camera.
5. Use the download icon beside your home name to export or import layout JSON. Save a backup before clearing browser data or moving files. Local storage for file URLs varies by browser.

## Personalise your workspace

![Room finishes and custom colours in the planner](docs/plan.webp)

| Workspace options | Restore a previous version |
| --- | --- |
| ![Name, opening screen, accent colours, walls and snapping](docs/preferences.webp) | ![Restoring a saved plan from layout history](docs/history.webp) |

Use the sliders icon in the header to open **Personalise**. Choose whether the app starts on Devices or Floor plan. This preference and card or list view are saved separately from the plan. Rename your home, pick one of six accent colours and customise how your plan appears. Changes are saved with the layout and included in JSON backups.

| Setting | Choices |
| --- | --- |
| Drag snapping | 10 cm, 50 cm or 1 m |
| Room labels | Name, area, dimensions or hidden |
| Walls | Full, low or glass |
| Space between levels | Actual height or 1, 2 or 4 metres of extra visual separation |

The separation setting helps you inspect stacked rooms without changing ceiling measurements. Grid visibility and snapping are independent.

## Storage and privacy

- Forma listens on 127.0.0.1 and validates the localhost host and POST origin. The account server is for one trusted computer. Anyone using this computer can register a local profile. It is not a shared internet service or a network firewall.
- Stop the server before backing up `~/.forma/profiles.sqlite3`. Passwords are salted and hashed with scrypt. Layouts, prior versions and preferences are local and **not encrypted at rest**. Hostnames, device identifiers and IP addresses can be part of saved preferences. Protect your computer and backups.
- Do not commit credentials to the repository. Google login, when configured, uses Google services. An openHAB API token lives in the local server's connection memory until the link is dropped or expires. No tokens are exported in layout backups.
- JSON saves a re-editable layout. PNG saves the current view. Both can reveal private room names and structure. Share them carefully.

## Full library

To use the library with an installed desktop build, extract **Forma-Full.zip**, quit the app and move the included `materials` folder into the `.forma` folder in your home directory. On a Mac use Finder **Go → Go to Folder** and enter `~/.forma`. On Windows enter `%USERPROFILE%\.forma` in Explorer. Reopen Forma. The portable Full build can read its own materials in place.

| Browse the library | Inspect a material |
| --- | --- |
| ![Choosing a surface for a room](docs/materials.webp) | ![Adjusting light and zoom for a plywood surface](docs/inspect.webp) |

In **Add room** or **Edit room**, choose **Browse surface library**. Filter or search the 38 CC0 materials from [Poly Haven](https://polyhaven.com/license). Tap a tile to assign it. **Inspect surface** loads that material’s three full maps. Adjust light direction and magnification to inspect the surface. The planner uses small previews. Your layout stores material IDs, so Core can still open a Full plan with plain fallback colours.

The scans remain CC0. See `materials/CREDITS.txt` in Full for the artists and sources. From a source checkout, use `python3 tools/materials.py` to download the locked library once, then `python3 tools/package.py --assets materials` to build both ZIPs under `dist/`. Building thumbnails requires ImageMagick. Core alone builds with `python3 tools/package.py`. No image tools are required to run a packaged edition.

## Troubleshooting

- **Sign-in fails** — open the address printed by this copy of Forma. Use the same computer and OS user that created the account. Allow localhost cookies for saved profiles. Create a local account first if you have only used Guest. The email field does not sign you in to Google.

- **Cannot open the page** — keep the server running, use localhost on the same computer and make sure no other app is using port 8050.
- **Unsaved changes** — retry after restarting the connection. If another tab saved a newer version, export your layout before reloading. An expired session requires signing back in to the original account before recovering an unsaved layout. Reimport it only if you want to replace the newer layout.
- **Google button missing** — check that you started the server in the shell where you set GOOGLE_CLIENT_ID. The local password form works independently.
- **No devices** — check the selected API, device address and any credentials. Clear search and room filters. The activity tab shows connection errors.

## Local API and tests

The loopback API accepts JSON from the same origin. POST `/api/register` or `/api/login` with name and password, or POST `/api/google` with a Google credential. Requests use an HTTP-only session cookie. GET `/api/home` returns name, data, session tag and version. POST the updated object to the same endpoint to save. A stale version returns 409. POST `/api/logout` with the session tag to end the session. Home Assistant credentials are handled independently by the browser. The local device endpoint accepts typed actions for supported integrations. It does not proxy arbitrary URLs. See `bridges.py` and `test_bridges.py` for the request schema.

Run `python3 -m unittest test_server test_bridges` to check account isolation, session expiry by logout, stale writes, origin restrictions and the Google verification boundary with a mock verifier.

## Development

- `app.js` handles editing, validation, history and layout storage.
- `model.js` projects 3D wall and floor geometry onto Canvas and maps pointer positions back to the active floor.
- `devices.js` uses the [Home Assistant WebSocket API](https://developers.home-assistant.io/docs/api/websocket/) for authentication, snapshots, state events and service calls.
- The original Python utilities use the HA_URL and HA_TOKEN environment variables. Run `python3 check_connection.py` for a read-only check or `python3 smart_home.py list` to list lights and switches.

The [browser and account checks](https://github.com/masonw2030-sudo/smart-home-control/actions/workflows/checks.yml) include a 2,002-entity Home Assistant fixture, LAN and Bluetooth test doubles, session expiry and an isolated temporary database. [Desktop checks](https://github.com/masonw2030-sudo/smart-home-control/actions/workflows/desktop.yml) extract each application, run its executable, create an isolated account and verify its UI files. The [package tests](https://github.com/masonw2030-sudo/smart-home-control/actions/workflows/package.yml) load each edition, open a material and verify image requests and archives. Physical devices and live Google authentication require testing with the relevant equipment and credentials.

Run the browser smoke test in a virtual environment with Python 3.11 or later. It uses a temporary Chromium or WebKit profile and a loopback WebSocket fixture. No home credentials are required.

```sh
python3 -m pip install playwright 'websockets>=14'
python3 -m playwright install chromium webkit
python3 test_app.py
FORMA_ENGINE=webkit python3 test_app.py
```

[MIT licence](LICENSE)
