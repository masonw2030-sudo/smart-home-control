# Forma 2.4.0

[Download for Apple silicon](https://github.com/masonw2030-sudo/smart-home-control/releases/download/v2.4.0/Forma-Mac.zip) · [Download for Windows x64](https://github.com/masonw2030-sudo/smart-home-control/releases/download/v2.4.0/Forma-Windows.zip) · [Base packages and SHA-256 checksums](https://github.com/masonw2030-sudo/smart-home-control/releases/tag/v2.4.0) · [Latest interface update](https://github.com/masonw2030-sudo/smart-home-control/releases/latest)

Pick from **84 device types**, control a TV, check a wash cycle or play your own audio on connected speakers. Organise it all by room in your own multi-storey floor plan. Forma runs on your computer and opens in your browser. Local accounts work offline. No Forma subscription or remote server is required. Manufacturer accounts are optional and use the internet.

![Home overview with favourites, scenes, power readings and recent activity](docs/home23.webp)

*Screenshots come from the running app. The automated tests supplied the example devices, readings, profiles, floor plans and an example one-file update. Your home starts empty.*

## TV remotes and saved connections in 2.4

- Choose **Samsung TV over Wi-Fi** for low-latency arrows and OK. Use the arrow keys and Enter or the on-screen pad. Keep **Save TV on this profile** checked to reconnect from Devices after reopening Forma. Choose **Forget** to remove the shortcut and pairing key. Guest mode stays temporary.
- On a SmartThings TV, turn off **Monitor only** when connecting to enable commands. Open the remote and choose **Use a Samsung Wi-Fi remote** to link the same television. The selection stays on your profile. Reconnect the saved TV after restarting. Samsung may ask for approval again.
- With the 2.4 engine, compatible TVs can supply SmartThings keypad controls, sound events, sound level and light readings. Support depends on the capabilities, status and permissions Samsung exposes. A local Wi-Fi pairing alone provides key presses. No microphone recording is used.
- Open a hub and select **Hide hub in Forma**, or use **Hide hub links** on a TV with linked devices. Open **Connections → Hidden devices** to restore cards. This leaves SmartThings pairings intact.
- The desktop launcher opens a separate app window with a supported installed Chromium browser, otherwise it uses the default browser. The quick update changes the interface. Install a complete 2.4 package for the new launcher, saved pairing keys and SmartThings capabilities.

## Home

**Already using 2.2?** Sign in to the main profile and open **Updates → Check for updates**. The 2.4 interface installs over the original 2.2 engine. Only changed interface files download. Reconnect your devices after the verified reload. Versions with automatic installation enabled can skip 2.2.13 and still receive this update.

**Household enforcement** needs the local 2.3 engine. The older engine still shares full access across profiles. After the interface update, open **Updates** for the optional Mac, Windows or Portable patch for the original 2.2.1 packages. Download it from this project, verify the ZIP checksum, quit Forma, back up `~/.forma`, extract it and follow its README. Patches use Python 3.11+, verify staged files and keep the old installation beside the updated app. Full copies its existing material library locally and needs about 1 GB free. Restart Forma from the usual location. If you use another base, have modified files or cannot run the helper, use the matching new package. Respect platform security warnings.

- **Home → Overview** shows live availability, rooms, favourites and activity. Edit dashboard to resize, reorder or hide widgets. Select Home dashboard in Personalise to start there. Press ⌘K or Ctrl+K to find devices, scenes and actions.
- **Routines** combines controllable lights and compatible playback actions into scenes. Add a time or state crossing and an optional exact-state condition. Enable each automation after connecting devices. They run only in this open, awake tab. Use a single tab. Missed times are skipped, automatic runs are limited to one per minute per rule, and a failed step stops later actions. Accepted commands do not guarantee physical completion.
- **Insights** tracks up to 12 numeric readings with 240 samples and 370 daily energy totals per track. Estimates from W/kW use the average power over observed intervals. Wh/kWh inputs should be cumulative consumption meters. Decreases reset the baseline. Hidden tabs, reloads and gaps over six minutes interrupt collection. Activity history is opt-in and retains 100 events. Temporary guests keep all of this in memory only.
- **Network** shows the connection path through each source, last Wi-Fi results, controller-reported manufacturers and protocols, and troubleshooting. Choose Matter to connect a Home Assistant controller with the Matter integration. Pair products in that controller first. Registry permissions determine which entities can be identified as Matter. This is a logical map, not router topology.
- **Media** opens existing TV remotes, launches apps offered as input sources by Home Assistant, and groups compatible Home Assistant speakers. Hardware and integration support vary. System output selection requires OS or browser permission.
- **Security** shows credential storage and link protection. Configure device access for signed-out guests separately from individual profiles. Monitor mode blocks server writes and TV pairing. No connections blocks device requests. Restricted profiles must sign back in to switch. These roles govern Forma, not other apps, independent controller credentials or OS access. Existing profiles retain full access. Check signed-out guest access when restricting a household member. Local notifications require an open app and live sources. Desktop alerts additionally require browser permission.

[Home Assistant Matter](https://www.home-assistant.io/integrations/matter/) · [WebSocket API](https://developers.home-assistant.io/docs/api/websocket/) · [Speaker groups](https://www.home-assistant.io/actions/media_player.join/) · [Media sources](https://www.home-assistant.io/actions/media_player.select_source/)

| Connection map | Routine editor |
| --- | --- |
| ![A Matter light, a meter and two speakers connected through a controller](docs/network23.webp) | ![A power reading triggers a light command](docs/routine23.webp) |

## Earlier releases

### What’s new in 2.2.13

A single-file update adds retry checks when connectivity returns and prepares the update panel for app patches. The next interface release includes these changes too.

### What’s new in 2.2.12

Wi-Fi and Bluetooth now use matching, name-only discovery lists. Select a device, review the connection, then choose its type yourself — even when Forma already recognises it. Previously permitted Bluetooth devices appear in the list, and Search for devices opens the browser's permission picker for new devices. Paired Bluetooth audio outputs on macOS also appear when available.

The Bluetooth type is a physical label, not permission to invent controls: supported standard GATT readings are shown as read-only, and audio uses the system output. Wi-Fi control layouts remain limited to the commands reported by each integration. Computers are excluded.

## What’s new in 2.2.11

Refined Forma wordmark spacing on startup and in the header. Compatible interface updates now install automatically in the main profile, after pending saves and commands finish. Only verified changed interface files download.

If you use the original 2.2.0 or 2.2.1 interface, install the latest compatible release once through **Profile → Updates → Install and reload** to enable automatic installation.

## What’s new in 2.2.1

The original 2.2.1 packages introduced the new icon. Later quick updates work with the same installation, including Full.

| Opening Forma | Identifying a Wi-Fi switch |
| --- | --- |
| ![Blue house logo on the startup screen](docs/launch.webp) | ![Device choices for a switch with power control](docs/identify.webp) |

Forma briefly shows the house logo while opening the app. Your home loads in parallel. The screen stays up if the session needs more time. Reduced motion keeps the logo still.

When Forma can read a new device but can’t identify its type, choose what it is. For example, choose **Table lamp** for a lamp plugged into a relay. A relay can switch power, while brightness and colour require a light that supports them. **Not now** keeps the connection. Choose **Change type** on its panel later. A hub with several unknown devices opens one searchable list.

## Get started

| Download | Launch |
| --- | --- |
| [Mac · Apple silicon](https://github.com/masonw2030-sudo/smart-home-control/releases/download/v2.4.0/Forma-Mac.zip) | Extract the archive and open **Forma.app**. Built and smoke-tested on Apple silicon. |
| [Windows · x64](https://github.com/masonw2030-sudo/smart-home-control/releases/download/v2.4.0/Forma-Windows.zip) | Extract the whole folder and open **Forma.exe**. Keep the other files beside it. |
| [Core · portable](https://github.com/masonw2030-sudo/smart-home-control/releases/download/v2.4.0/Forma-Core.zip) | All connections, account security, activity, recovery and room planning. Requires Python 3.11+ with scrypt. Also suitable for Raspberry Pi and Linux. |
| [Full · portable and offline materials](https://github.com/masonw2030-sudo/smart-home-control/releases/download/v2.4.0/Forma-Full.zip) | Core with 38 high-resolution surface scans. About 1 GB extracted. Includes the optional library for either desktop app. |

The two desktop packages include Python and the local companion that connects to your devices. No Terminal setup or Python installation is needed. These are independent open-source builds without Apple notarisation or a Windows publisher certificate. The OS may show a warning or block launch. Use the portable edition with your own Python installation if you prefer. Check each download against the matching SHA-256 file on the release page.

1. Choose **Continue as guest** to start without an account. For saving, choose **Create account** with a username or email and a unique password of at least 12 characters. An email here is a local account name. Google sign-in is separate.
2. In **Devices**, choose **Wi-Fi**, **Bluetooth**, **Speakers** or **Accounts**. Or start with **Choose device type** and search for an appliance by name. Start in **Monitor only** to check the readings. To send commands, reconnect and clear that checkbox after checking which equipment you are controlling.
3. Open the control strip on a device card to see its full panel. Use **Change type** to choose another compatible layout or return to automatic detection. Star frequently used devices. Press **⌘K** or **Ctrl+K** to search connected devices. Use the list button for a denser view. Use the sliders icon on a card to change its name, colour and icon. Open **Details** to see its identifier.
4. Select the coloured connection indicator to review or disconnect sources. Click your profile initial for **Household profiles**, **Saved device keys**, **Updates**, inactivity settings, password changes or sign-out.

Both desktop builds use a private loopback address. Closing all app tabs lets the companion exit after about five minutes. **Quit Forma** ends all sessions in that running copy immediately. The browser must run on the same computer. Do not forward the port.

### Guest mode

Each guest tab starts empty. You can connect devices and edit rooms, including using the Full surface library. The app keeps changes in memory without writing a profile, browser storage or cookies. Reloading, leaving or closing the tab discards the session. Guest sessions also expire after 15 minutes without input or 12 hours total. Real device commands still take effect. Select **Guest → Leave guest mode** to return.

To go straight to a guest tab from the extracted Full or Core folder, use `python3 server.py --guest --port 0`. This selects a free local port even if an older copy is still running.

## Choose the controls

| Find the right type | Open the controls |
| --- | --- |
| ![Search the device catalogue](docs/catalogue.webp) | ![Samsung Wi-Fi remote with a number pad switch, volume, channel and navigation keys](docs/remote.webp) |
| ![Wash cycle stage, finish time and controls](docs/washer.webp) | ![Lights, relays and connected sensors](docs/devices.webp) |

The catalogue has 84 choices across entertainment, lighting, climate, window coverings, laundry and cleaning, kitchen, power, utilities, measurements and safety. Related products share control layouts with different presets, labels and important readings. Choosing a type never invents a device or adds permissions. Select a live, compatible device or connect one first. The appearance editor also lets you choose an icon, colour and display name.

- **TV over Wi-Fi** — Go to **Devices → TV → Samsung TV over Wi-Fi**. Turn on the TV. Enter its private IPv4 address, check the target and certificate details, choose **Pair remote** and approve Forma on the TV if prompted. Select the paired device to open the remote. Use the direction pad, **123**, volume, channels, source, transport and menu keys. Check the screen for the actual result. This path requires a compatible Tizen remote service over secure WebSocket on port 8002. The service must present a certificate the local TLS stack can verify against the approved certificate. Live connections end on sign-out. Local password profiles on 2.4 can store a TV-issued key encrypted and bound to the address and certificate. Powering the TV off can close the link. There is no network wake function.
- **SmartThings TVs** — Use supported volume, mute, playback, channel up/down, channel number and reported input choices. The Samsung account API and a paired remote can expose different buttons.
- **Home Assistant** — Open a TV panel and choose **Link a remote for navigation**. Select an actual remote entity and its Samsung, Android TV or Apple TV layout. Check your integration's supported keys. Some media players expose only playback controls.
- **Laundry and kitchen** — The panel prioritises the reported programme, stage, finish time and other appliance readings. Commands depend on the device state and provider. Home Connect is read-only here.
- **Sensors** — Review recent samples collected while connected. Choose additional readings from the same source. Local alerts run in the open dashboard when new readings arrive. They do not replace a smoke alarm or other safety equipment.

## Household profiles and keys

| After sign-in | Software updates |
| --- | --- |
| ![Household profile picker with individual colours](docs/household.webp) | ![Test update showing a single changed file](docs/updates.webp) |

Each new installation has one main sign-in per operating-system user and data folder. Choose **Profile → Household profiles → Add profile** to create up to 11 additional profiles. Choose a name and colour. When several profiles exist, signing in opens the picker. Full-control profiles can switch from the profile menu. Each profile has separate plans, history, preferences, device assignments and saved keys. Switching disconnects live equipment. Full-control profiles share trust and can switch to another profile. Monitor-only and disconnected roles on the new engine require signing in again to switch. Older installations keep their existing separate accounts.

**Remember my username** fills the account name on this computer. **Resume here** optionally reopens your last profile on the same browser and localhost port while the session remains valid. Both the browser cookie and this computer’s database are required. Forma does not read a hardware serial number. Sign-out, quitting from the app, a password change or auto-lock ends the session. Never enable resume on a shared computer.

Local password accounts can choose **Save encrypted key** while connecting SmartThings, Home Connect, Sonos, Govee, LIFX, SwitchBot, HTTPS Home Assistant or HTTPS openHAB. A saved connection is a shortcut. Review it before connecting. Saved keys use AES-GCM and a separate password-derived scrypt key. Changing the password re-encrypts saved keys in one transaction. Remove a saved key in **Profile → Saved device keys → Forget**, and disconnect the active link if necessary. Google and guest sessions keep credentials in memory only. Expired vendor tokens must be replaced.

Deleting the app or extracted folder leaves the local data under `~/.forma`. Reinstall and open Forma under the same computer user. Keep a backup of this folder with Forma stopped. Losing the local password or deleting the data folder can make the data unrecoverable. Live streams, browser Bluetooth approvals, playback queues and the live Activity list are session-specific. Optional saved history is separate.

## Update Forma

Open **Updates** from sign-in or the profile menu. At startup Forma checks the latest stable release on GitHub in the background. Automatic checks reuse a result for ten minutes. Manual checks are rate limited to one per ten seconds. Switch off automatic checks and installation from the main profile. GitHub sees ordinary network information including your IP address. No home data, API keys or account identity go into update requests.

For a compatible interface update, sign in to the main profile. Forma automatically installs by default after startup or a periodic check, once pending saves and device commands finish. If you turn off automatic updates, choose **Install and reload** manually. Forma checks each interface file against the release manifest, downloads only changed files from the specified repository commit and verifies size and SHA-256. It stores verified overrides in a separate local SQLite transaction and confirms the installed version before reloading. **Restore bundled interface** returns to the original files and turns off automatic updates to prevent immediately reinstalling the patch. A failed download leaves the current interface available. Close other tabs before installing. Live connections must be reopened.

The updater trusts this project's stable GitHub release and GitHub HTTPS. It does not run downloaded Python, replace signed executables or patch new native dependencies. An engine change can ship as a separate offline patch or a matching package. Only user-initiated patches can change the installed application. Versions before 2.2 need a one-time download of a new edition. The portable Full material library stays untouched during interface updates.

## Take a look

![A TV, speakers, appliances and lighting in the Forma dashboard](docs/appliances.webp)

![Device picker with nearby connections, accounts and a guide by device type](docs/connections.webp)

| Find a device | Check changes |
| --- | --- |
| ![Compact list view with power and brightness controls](docs/list.webp) | ![Activity timeline showing test readings and connection changes](docs/activity.webp) |
| **Choose access** | **Manage connections** |
| ![Read-only WLED connection with an optional saved address](docs/pair.webp) | ![Connected sources showing transport and permissions](docs/sources.webp) |
| **Local account** | **Automatic sign-out** |
| ![Sign in to a profile on this computer](docs/login.webp) | ![Security settings with a five-minute inactivity policy](docs/security.webp) |

<details>
<summary>Small-screen layouts</summary>

The screenshots below show a phone-size browser window. The desktop companion stays private to the computer running it.

<p>
  <img src="docs/mobile-home23.webp" width="255" alt="Home dashboard with six visible navigation tabs">
  <img src="docs/mobile-launch.webp" width="255" alt="Narrow launch screen">
  <img src="docs/mobile-identify.webp" width="255" alt="Narrow switch setup screen">
</p>

<p>
  <img src="docs/mobile-remote.webp" width="255" alt="Narrow TV remote">
  <img src="docs/mobile-login.webp" width="255" alt="Narrow local sign-in screen">
  <img src="docs/mobile-connections.webp" width="255" alt="Narrow integration picker">
</p>
</details>

## Connect a home

**Wi-Fi** listens for supported local services for about three seconds. It sends mDNS, SSDP and a single WiZ status query only when you request a search. Allow local network access if prompted and search again. Select a result to review its name and address. If nothing appears, try **Enter an address** to identify one device or **Manual setup** to choose its protocol. A product simply being on the same network does not guarantee a usable local API.

Forma skips recognisable computer names such as MacBook and LAPTOP in the Wi-Fi results and Bluetooth setup. Names can be incomplete, so check the device before connecting. Existing hub entries stay as they are. An unsupported address offers other setup options without creating a device.

For a supported Wi-Fi address, tick **Remember address on this profile** to save a shortcut. Reconnecting starts in **Monitor only** again. Turning on controls requires a separate choice. Returning to the tab refreshes stale local readings without repeating commands.

**Bluetooth** opens your browser's permission picker for compatible sensors. **Speakers** lets you choose an audio output, play your own files or find a compatible network player. **Accounts** works with existing tokens for devices linked to a manufacturer.

### Appliances and TV hubs

1. On a [compatible Samsung TV](https://www.samsung.com/au/support/tv-audio-video/using-smartthings-on-your-samsung-tv/) sign in with the Samsung account on your phone. Open **SmartThings → Settings → SmartThings Hub → Use SmartThings Hub**. Complete setup and pair supported accessories in the SmartThings mobile app. Some TVs and protocols need additional hardware.
2. In Forma choose **Devices → Accounts → Samsung SmartThings**. Use an [access token](https://account.smartthings.com/tokens) with permission to list and read your devices. Add execute permission only if you need controls. New [personal access tokens](https://developer.smartthings.com/docs/getting-started/authorization-and-permissions) normally expire after 24 hours.
3. Open **Linked devices** on a TV or hub card to filter its accessories. Forma groups only relationships reported by SmartThings. Samsung may report a standalone hub or omit parent information. In that case, authorised devices remain in **All hubs**. Forma cannot enable the TV feature or add a radio to an unsupported TV.
4. Check appliance mode, stage, finish time, doors, temperature and power where reported. Supported running washers, dryers and dishwashers offer confirmed pause and stop actions. Forma does not provide a dedicated oven ignition or cycle start button. Check equipment in person before using a remote control, switch or scene.

### Optional manufacturer accounts

![Connect a manufacturer account or home hub](docs/accounts.webp)

| Provider | What to enter | Coverage |
| --- | --- | --- |
| [Samsung SmartThings](https://developer.smartthings.com/docs/service-integrations/query-and-list-devices) | Personal or OAuth access token | Authorised devices, components and reported hub associations. TV channels, volume, mute, media, switch power, compatible lighting and appliance status. Includes sensor readings for power, doors, air quality and more. |
| [Home Connect](https://api-docs.home-connect.com/authorization/) | OAuth access token with IdentifyAppliance and Monitor permissions | Choose a paired Bosch, Siemens or other supported appliance. Read-only operation, door and other status fields exposed by the appliance. |
| [Sonos](https://docs.sonos.com/docs/authorize) | OAuth access token with playback-control-all | Choose a group, check playback and adjust supported playback, volume and mute actions. For local control try Wi-Fi first. |
| [LIFX](https://cloud.lifx.com/settings) | Personal access token | Connected lights, power, brightness and colour when supported |
| [Govee](https://developer.govee.com/reference/get-you-devices) | API key from Govee Home | Compatible power, dimming, RGB and sensor capabilities |
| [SwitchBot](https://github.com/OpenWonderLabs/SwitchBotAPI) | Token and secret from Developer Options | Selected plugs, lights and environmental readings with cloud service enabled |

The account forms accept credentials you already obtained from the provider. OAuth providers can require developer registration and app approval. A client ID, login password or app secret on its own cannot replace a user access token. There is no automatic token renewal. Reconnect with a fresh token after expiry. Visible tabs normally refresh manufacturer accounts once a minute and Home Connect every five minutes. Provider limits still apply.

### Local connections

Start with **Devices** or **Connect**. The initial connection reads states only. **Monitor only** is selected by default. Leave it selected to disable commands for this source. For LAN and manufacturer connections the local companion also rejects commands in this mode. For Home Assistant the restriction applies in Forma's interface. Use the least-privileged Home Assistant account available.

| Local integration | What Forma can read and control |
| --- | --- |
| [Home Assistant](https://developers.home-assistant.io/docs/api/websocket/) | All visible entities. Controls for compatible lights, switches, fans, input booleans, humidifiers, scenes, thermostat targets and modes, media inputs, playback, seeking, volume, supported blinds, vacuums and fan presets. Other entities are read-only. |
| [WiZ](https://pypi.org/project/pywizlight/) | Local WiZ lights and plugs with local communication enabled, dimming and RGB when reported |
| Network players | UPnP MediaRenderer or Sonos with advertised local services. Playback, track changes, volume and mute depend on the current source and player. |
| [Shelly Gen 1](https://shelly-api-docs.shelly.cloud/gen1/) | Relays, metering and supported sensors |
| [WLED](https://kno.wled.ge/interfaces/json-api/) | Global power and brightness, main segment colour when supported |
| [Shelly Gen 2+](https://shelly-api-docs.shelly.cloud/gen2/) | Switches, light outputs, dimming, selected power, voltage, current, temperature, humidity and illuminance readings |
| [ESPHome web API](https://esphome.io/web-api/) | Choose one switch, light, sensor or binary sensor per connection by exact component name. Supports basic light brightness. |
| [Tasmota](https://tasmota.github.io/docs/Commands/) | Individual relay outputs reported as POWER or POWER1, POWER2 and so on in Status 11 |
| [openHAB](https://www.openhab.org/docs/configuration/restdocs.html) | Switch and dimmer commands plus selected number, colour, contact, player, date/time and shutter readings |

These clients use local APIs and require no paid Forma subscription. Hardware, hubs and manufacturer services are separate. Some firmware, access policies or device classes are unsupported. Do not switch a relay until you know what equipment it operates.

### Speakers and headphones

Choose **Speakers → Open player → Choose audio** to play your own files directly in the browser. Files stay in the tab. Use the native controls to seek or change volume. System settings handle initial Bluetooth pairing. Output choices depend on the OS and browser. On Mac, selecting a different system output prompts before switching sound for all apps. Some browsers can change just the Forma player's output.

Wi-Fi speakers can offer local UPnP controls even without an account. The transport buttons act on the existing playback source. Discovery of AirPlay or Cast indicates a possible output, not an independent remote. Choose a route through the browser or operating system. HomeKit accessories require their normal pairing process.

### Bluetooth LE

| Find a sensor | Choose the main reading |
| --- | --- |
| ![Bluetooth picker with optional name search](docs/bluetooth.webp) | ![Main reading choices from a Bluetooth sensor](docs/ble-setup.webp) |

1. Open **Devices → Bluetooth → Search for devices**. If the option is unavailable, open the same local Forma address in Chrome on this computer. For speakers, pair in system settings and choose **Speakers & headphones**.
2. Select a previously authorised device by name or allow the browser to find a new device. Review the connection and choose its type.
3. Choose the main reading once. The panel groups its other readings. Reconnect by selecting the same sensor again. A saved profile remembers the choice for the same device identifier. A guest tab forgets it on reload.

Forma can read standard Bluetooth LE battery level, temperature, humidity, pressure and illuminance. It polls readable values every 30 seconds while visible and listens to supported sensors that send readings as notifications. It never sends equipment commands over this link. A battery reading alone cannot control music. Products with proprietary services may need a compatible hub.

Device Information can supply manufacturer and model. The Bluetooth identifier stays in the browser. A digest can be saved with favourites or room assignments. Browser permissions may persist until revoked in site settings.

### Direct LAN connections

- Enter a **single private IPv4 address** such as the address shown for your device in your router. Only 10.x, 172.16–31.x and 192.168.x addresses ending in 1–254 are accepted. Manual LAN entry accepts no hostnames, port overrides, redirects or arbitrary device paths. WiZ uses UDP 38899. Manual Sonos uses port 1400. Discovered network players can advertise supported local HTTP ports and relative service paths on the same address.
- Other direct devices use HTTP port 80 or HTTPS port 443. openHAB uses 8080 or 8443. HTTPS verifies the certificate against the IP. An optional openHAB API token is accepted only over verified HTTPS. Direct connections to other devices require an already accessible API. Keep authentication enabled and use an authenticated hub integration if necessary.
- **Remember address on this profile** stores the name, address, protocol and component selection locally, only after a successful connection. Saved shortcuts require review. They never contain tokens or control permissions. Use **Forget** to remove one.
- Up to 16 simultaneous local and manufacturer connections per session. Visible tabs refresh local network devices every 15 seconds. Inactive direct links expire on the server after 30 minutes. The connections panel lists each source, transport and control mode. Disconnect when finished.
- HTTP traffic is unencrypted. Prefer HTTPS. Never forward a device or Forma port to the internet. Do not use an untrusted network.

### Home Assistant

Use your trusted server URL and a long-lived access token from your Home Assistant profile. Prefer HTTPS. HTTP exposes your token on the network. The browser connects directly over WebSocket, subscribes to live state changes and clears the token field. Home Assistant tokens stay in memory by default. Optional saved keys require HTTPS and are bound to the exact server URL. Reloading requires reconnecting. Pair [Bluetooth devices](https://www.home-assistant.io/integrations/bluetooth/) and other [integrations](https://www.home-assistant.io/integrations/) in Home Assistant first. This is also useful for devices without standard Web Bluetooth readings.

Use the device filters to search by source, room, type, name, entity ID or favourites. Assign several entities at once with **Assign devices** in the selected room. Devices retain their existing configuration on the hub. Assigned lighting turns the room gold when any of its lights reports on. Up to four controls appear in the planner, prioritising favourites. The **Activity** tab holds the last 150 events in memory. A command acknowledgement is not physical verification. Check device feedback before retrying. The app never resends commands automatically.

## Portable setup and account details

Install [Python 3.11 or newer](https://www.python.org/downloads/) with scrypt support. On macOS run **Start.command**. On Windows with the Python launcher use **Start.cmd**. Alternatively, open a terminal in the extracted folder and run

```sh
python3 server.py --open
```

The Mac and Windows apps bundle local key storage, browser resume and the Samsung Wi-Fi remote. To include those options in a portable installation, run the following in its folder instead.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-local.txt -r requirements-tv.txt
.venv/bin/python server.py --open
```

On Windows use `.venv\Scripts\python.exe` in place of `.venv/bin/python`. Use that environment when launching later.

Open [localhost:8050](http://localhost:8050) on that computer. Choose **Continue as guest** or create a local account. A local password must be at least 12 characters. Keep Terminal running. Press Ctrl+C to stop the server. If port 8050 is busy, add `--port 8051` to the command and use the displayed address.

Local accounts work offline using the Python standard library. Each profile has separate plans, favourites and room assignments. Sessions sign out after 15 minutes of inactivity by default and always expire within 12 hours or on restart unless you enabled resume for that session. Open your profile initial to change a local password, choose **Security & sign-in** for a 5, 15, 30 or 60 minute inactivity limit, or sign out before sharing your computer. Password changes end the other sessions. Automatic sign-out applies on the server, and an open dashboard checks the session every 15 seconds. There is no email password reset.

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

Visit [localhost:8050](http://localhost:8050) and sign out if needed. Configure Google before setting up a new household if Google will be its main sign-in. The Google button only loads when configured. Google authentication needs internet access. The server verifies the signed ID token using Google's library and keys the profile by Google's subject identifier. Google profiles remain separate from password profiles. Signing in on another computer does not sync the home.

## Build your home

![Example of the 3D planner with two storeys drawn during the automated test](docs/levels.webp)

Select **Floor plan** to start your own layout.

1. Drag across the grid in **Draw room** mode. Or use **Rooms → Add** to enter dimensions and coordinates. Rectangles default to a 50 cm snap and may share edges. The selected 10 cm, 50 cm or 1 m grid applies to drawing, movement and new measurements. After changing spacing, use **Align to grid** on a storey with off-grid rooms. This rounds shared edges together, checks for overlaps and supports Undo.
2. Use **Move** to drag a room. The pencil edits its size, position, name, custom colour and finish. Choose plain flooring, boards or tiles. Undo and redo cover the last 60 layout edits in this session. Use ⌘Z or Ctrl+Z to undo, add Shift to redo, or press Escape to cancel a drag.
3. **Storeys → Add** creates the next level. Each storey has its own height. Choose **Copy rooms** to reuse the current layout with new room IDs. Devices stay assigned to the original rooms.
4. Choose **All levels** and drag to orbit. Use the mouse wheel or + and − to zoom, Shift-drag to pan, and **2D** for a top view. The grid button shows or hides the grid. Fit restores the camera.
5. Use the download icon beside your home name to export or import layout JSON. Save a backup before clearing browser data or moving files. Local storage for file URLs varies by browser.

## Personalise your workspace

![Room finishes and custom colours in the planner](docs/plan.webp)

| Workspace options | Restore a previous version |
| --- | --- |
| ![Name, opening screen, accent colours, walls and snapping](docs/preferences.webp) | ![Restoring a saved plan from layout history](docs/history.webp) |

Use the sliders icon in the header to open **Personalise**. Choose whether the app starts on Home, Devices or Floor plan. This preference and card or list view are saved separately from the plan. Rename your home, pick one of six accent colours and customise how your plan appears. Changes are saved with the layout and included in JSON backups.

| Setting | Choices |
| --- | --- |
| Drag snapping | 10 cm, 50 cm or 1 m |
| Room labels | Name, area, dimensions or hidden |
| Walls | Full, low or glass |
| Space between levels | Actual height or 1, 2 or 4 metres of extra visual separation |

The separation setting helps you inspect stacked rooms without changing ceiling measurements. Grid visibility and snapping are independent.

## Storage and privacy

- Forma listens on 127.0.0.1 and validates the localhost host and POST origin. The account server is for one trusted computer. The first account sets up the household. Protect access to your computer and its browser. It is not a shared internet service or a network firewall.
- Stop the server before backing up `~/.forma/profiles.sqlite3`. Passwords are salted and hashed with scrypt. Layouts, prior versions and preferences are local and **not encrypted at rest**. Hostnames, device identifiers and IP addresses can be part of saved preferences. Protect your computer and backups.
- Do not commit credentials to the repository. Google login, when configured, uses Google services. Credentials stay in memory by default. Optional saved keys and short-lived resume records are stored separately from profile JSON in the same device database. Manufacturer requests use fixed HTTPS hosts. Disconnect an account before leaving a shared computer. No tokens are exported in layout backups.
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

Run `python3 -m unittest test_server test_bridges test_connections test_local` to check account isolation, session expiry by logout, stale writes, origin restrictions and the Google verification boundary with a mock verifier. Protocol tests use local test doubles for network discovery, speaker control and vendor requests.

## Development

- `catalogue.js` and `panels.js` pair manual device types with capability-aware controls. `television.py` holds the local Samsung remote session.
- `household.py` manages profiles and optional key storage. `updates.py` checks release metadata. Bump ENGINE whenever the native runtime, server contract or file allowlist changes. The package build emits the interface manifest for the release workflow.
- `app.js` handles editing, validation, history and layout storage.
- `model.js` projects 3D wall and floor geometry onto Canvas and maps pointer positions back to the active floor.
- `devices.js` uses the [Home Assistant WebSocket API](https://developers.home-assistant.io/docs/api/websocket/) for authentication, snapshots, state events and service calls.
- The original Python utilities use the HA_URL and HA_TOKEN environment variables. Run `python3 check_connection.py` for a read-only check or `python3 smart_home.py list` to list lights and switches.

The migration test creates a previous-version household and verifies access after upgrading. Separate tests cover compatible interface updates, rollback and the Home dashboard with an isolated controller.

The [browser and account checks](https://github.com/masonw2030-sudo/smart-home-control/actions/workflows/checks.yml) include a 2,002-entity Home Assistant fixture, LAN, SmartThings, Home Connect and Bluetooth test doubles, local audio, grid alignment, session expiry and an isolated temporary database. [Desktop checks](https://github.com/masonw2030-sudo/smart-home-control/actions/workflows/desktop.yml) extract each application, run its executable, create an isolated account and verify its UI files. The [package tests](https://github.com/masonw2030-sudo/smart-home-control/actions/workflows/package.yml) load each edition, open a material and verify image requests and archives. Physical devices, live vendor services and Google authentication require testing with the relevant equipment and credentials.

Run the browser smoke test in a virtual environment with Python 3.11 or later. It uses a temporary Chromium or WebKit profile and a loopback WebSocket fixture. No home credentials are required.

```sh
python3 -m pip install playwright -r requirements-tv.txt -r requirements-local.txt
python3 -m playwright install chromium webkit
python3 test_app.py
FORMA_ENGINE=webkit python3 test_app.py
```

[MIT licence](LICENSE)
