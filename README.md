# smart-home-control

A browser dashboard and Python CLI for [Home Assistant](https://www.home-assistant.io/). Check device states and control lights and switches on your local network.

## Setup

Create a long-lived access token in your Home Assistant profile, then set:

```bash
export HA_URL="http://homeassistant.local:8123"
export HA_TOKEN="your-token"
```

## Usage

```bash
python3 check_connection.py          # read-only connection check
python3 smart_home.py list           # list lights and switches
python3 smart_home.py on light.kitchen
python3 smart_home.py off switch.fan
```

Open `index.html` in a browser for the dashboard. The token stays in the page's memory and is never saved.
