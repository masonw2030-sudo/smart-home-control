#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v python3 >/dev/null || ! python3 -c 'import sys,hashlib;sys.exit(sys.version_info<(3,11) or not hasattr(hashlib,"scrypt"))'; then
    echo "Forma needs Python 3.11 or later with scrypt. Install Python from https://www.python.org/downloads/"
    echo "If Python is already installed, run python3 server.py --open from this folder."
    exit 1
fi
exec python3 server.py --open
