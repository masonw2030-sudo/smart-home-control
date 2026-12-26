# Contributing

## Local development

Use Python 3 for the CLI and read-only connection check. The dashboard is a static HTML page and needs no build step. No Python packages are required. Node.js 18 or newer is optional for the dashboard behavior tests.

Run the complete local test set:

```sh
python3 -m unittest discover -v
node --test tests/dashboard.test.mjs
```

The tests use mocked Home Assistant responses and a loopback-only redirect test. They do not need credentials, a Home Assistant instance, or real devices. Do not add real tokens, URLs containing credentials, or private device details to test fixtures.

## Issues and proposed changes

For a bug report, describe the expected and actual behavior, the relevant command or browser, and sanitized error text. For a change proposal, explain its scope and how it was tested. Before sharing logs or screenshots, remove access tokens, private URLs, entity names, and other household details. Never attach or paste a Home Assistant token.

Keep changes focused, preserve the no-dependency setup where possible, and include or update tests for behavior changes.
