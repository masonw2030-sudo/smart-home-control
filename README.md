# Forma · Smart home control

Draw a home in metres, stack its storeys, and see which rooms have lights on. Forma starts with an empty floor and no devices. It runs in your browser with no build step, package downloads, cloud account or external assets.

![Forma sign-in screen with the architectural illustration](docs/login.webp)

## Start on your Mac, Raspberry Pi or PC

[Download ZIP](https://github.com/masonw2030-sudo/smart-home-control/archive/refs/heads/main.zip) and extract the folder. With Python 3.11+ installed, open Terminal in that folder and run

```sh
python3 server.py
```

Open [localhost:8050](http://localhost:8050) on that computer. Choose **Create account** and use a unique username and password of at least 12 characters. Keep Terminal running. Press Ctrl+C to stop the server. On Mac you can also double-click **Start.command** from a trusted checkout to open the browser automatically.

Local accounts work offline using the Python standard library. Each profile has separate plans, favourites and room assignments. Sessions last up to 12 hours and expire when the server restarts. Use the profile initial in the top bar to **Sign out** before sharing your computer. There is no password recovery. Back up your layout and remember your password.

**Planner without accounts** — open index.html directly with the other files beside it. This separate file mode uses browser storage. Export a layout to transfer it between modes.

### Optional Google sign-in

1. Follow [Google's setup guide](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid). Configure the audience and branding, add any required test users and create a Web application OAuth client.
2. Add both `http://localhost` and `http://localhost:8050` as authorised JavaScript origins. No client secret is used.
3. Stop Forma and restart from the project folder using the public client ID from Google.

```sh
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r requirements-google.txt
export GOOGLE_CLIENT_ID='replace-with-your-client-id.apps.googleusercontent.com'
python3 server.py
```

Visit [localhost:8050](http://localhost:8050) and sign out if needed. The Google button only loads when configured. Google authentication needs internet access. The server verifies the signed ID token using Google's library and keys the profile by Google's subject identifier. Google profiles remain separate from password profiles. Signing in on another computer does not sync the home.

## Build your home

![Example of the 3D planner with two storeys drawn during the automated test](docs/levels.webp)

The screenshot shows a test layout. Your first plan opens empty.

1. Drag across the grid in **Draw room** mode. Or use **Rooms → Add** to enter dimensions and coordinates. Rectangles default to a 50 cm snap and may share edges. Manual dimensions accept 10 cm steps with a minimum room width and depth of 50 cm.
2. Use **Move** to drag a room. The pencil edits its size, position, name, custom colour and finish. Choose plain flooring, boards or tiles. Undo and redo cover the last 60 layout edits in this session. Use ⌘Z or Ctrl+Z to undo, add Shift to redo, or press Escape to cancel a drag.
3. **Storeys → Add** creates the next level. Each storey has its own height. Choose **Copy rooms** to reuse the current layout with new room IDs. Devices stay assigned to the original rooms.
4. Choose **All levels** and drag to orbit. Use the mouse wheel or + and − to zoom, Shift-drag to pan, and **2D** for a top view. The grid button shows or hides the grid. Fit restores the camera.
5. Use the download icon beside your home name to export or import layout JSON. Save a backup before clearing browser data or moving files. Local storage for file URLs varies by browser.

## Personalise your workspace

![Room finishes and custom colours in the planner](docs/plan.webp)

Use the sliders icon in the header to open **Personalise**. Rename your home, pick one of six accent colours and customise how your plan appears. Changes are saved with the layout and included in JSON backups.

| Setting | Choices |
| --- | --- |
| Drag snapping | 10 cm, 50 cm or 1 m |
| Room labels | Name, area, dimensions or hidden |
| Walls | Full, low or glass |
| Space between levels | Actual height or 1, 2 or 4 metres of extra visual separation |

The separation setting helps you inspect stacked rooms without changing ceiling measurements. Grid visibility and snapping are independent.

## Connect real devices

The planner works offline. Device control needs a reachable [Home Assistant](https://www.home-assistant.io/installation/) server. Pair hardware in its [integrations](https://www.home-assistant.io/integrations/) first. Bluetooth devices need compatible hardware or a proxy on the Home Assistant side. Forma does not scan your network or pair radios directly.

Choose **Connect home**, enter the trusted server URL and a long-lived access token from your Home Assistant profile. Prefer HTTPS with a valid certificate. HTTP exposes the token to anyone able to observe that traffic. Never paste credentials into GitHub. Use a trusted local copy of Forma. The dashboard clears the token input and does not write tokens to browser storage. Reloading requires signing in again.

| Entity | Controls |
| --- | --- |
| Lights | Power and brightness when an active light reports it |
| Fans | Power and percentage speed when supported |
| Switches, input booleans and humidifiers | Power |
| Scenes | Activate after confirmation |
| Other exposed entities | Current state and unit, read-only |

Use **Devices** to search, favourite or assign entities to rooms. A room turns gold when an assigned light reports on. Select a room for quick controls on the first four assigned entities. Choose **View devices** to filter the full list. Pairing, room assignments in Home Assistant and physical device configuration are unchanged. Commands operate real equipment. Check what a switch or scene controls before using it.

In account mode, stop the server before backing up the private SQLite file at `~/.forma/profiles.sqlite3`. Passwords use salted scrypt hashes. Plans and preferences are not encrypted at rest. Protect your operating system account and backups. The server accepts only localhost connections. Do not expose it to the internet. Favourites and assignments are saved separately per server URL and excluded from layout exports. In file mode, anyone sharing the browser profile can see the saved data. Activity displays the last 150 session events and can include private sensor states. Reload to clear it. If disconnected, reconnect manually. The app never retries control commands automatically.

## Troubleshooting

- **Cannot open the page** — keep the server running, use localhost on the same computer and make sure no other app is using port 8050.
- **Unsaved changes** — retry after restarting the connection. If another tab saved a newer version or the session expired, export your layout before reloading. Reimport it only if you want to replace the newer layout.
- **Google button missing** — check that you started the server in the shell where you set GOOGLE_CLIENT_ID. The local password form works independently.
- **No devices** — confirm Home Assistant is running, check the URL and token, and clear search and room filters. The activity tab shows connection errors.

## Local API and tests

The loopback API accepts JSON from the same origin. POST `/api/register` or `/api/login` with name and password, or POST `/api/google` with a Google credential. Requests use an HTTP-only session cookie. GET `/api/home` returns name, data, session tag and version. POST the updated object to the same endpoint to save. A stale version returns 409. POST `/api/logout` with the session tag to end the session. Home Assistant credentials are handled independently by the browser.

Run `python3 test_server.py` to check account isolation, session expiry by logout, stale writes, origin restrictions and the Google verification boundary with a mock verifier.

## Development

- `app.js` handles editing, validation, history and layout storage.
- `model.js` projects 3D wall and floor geometry onto Canvas and maps pointer positions back to the active floor.
- `devices.js` uses the [Home Assistant WebSocket API](https://developers.home-assistant.io/docs/api/websocket/) for authentication, snapshots, state events and service calls.
- The original Python utilities use the HA_URL and HA_TOKEN environment variables. Run `python3 check_connection.py` for a read-only check or `python3 smart_home.py list` to list lights and switches.

Run the browser smoke test in a virtual environment with Python 3.11 or later. It uses a temporary Chromium profile and a loopback WebSocket fixture. No home credentials are required.

```sh
python3 -m pip install playwright 'websockets>=14'
python3 -m playwright install chromium
python3 test_app.py
```

[MIT licence](LICENSE)
