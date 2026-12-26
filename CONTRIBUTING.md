# Contributing

## Local development

Use Python 3.9 or newer for the CLI and read-only connection check. The dashboard is a static HTML page and needs no build step. No Python packages are required. Node.js 18 or newer is optional for the dashboard behavior tests.

Run the complete local test set:

```sh
python3 -m unittest discover -v
node --test tests/dashboard.test.mjs
```

The tests use mocked Home Assistant responses and a loopback-only redirect test. They do not need credentials, a Home Assistant instance, or real devices. Do not add real tokens, URLs containing credentials, or private device details to test fixtures.

## Issues and proposed changes

For a bug report, describe the expected and actual behavior, the relevant command or browser, and sanitized error text. For a change proposal, explain its scope and how it was tested. Before sharing logs or screenshots, remove access tokens, private URLs, entity names, and other household details. Never attach or paste a Home Assistant token.

Keep changes focused, preserve the no-dependency setup where possible, and include or update tests for behavior changes.

## Before proposing a change

- Run both test commands above using runtimes already installed.
- For dashboard changes, serve the static page locally and check keyboard use, narrow viewports, and browser console output when possible.
- Keep Home Assistant fixtures synthetic and clearly test-only. Never include real tokens, private instance URLs, entity identifiers, logs, or screenshots with personal device details.
- Update `README.md`, `SECURITY.md`, `ACCESSIBILITY.md`, or `CHANGELOG.md` when behavior, security guidance, accessibility, or user-visible features change.

## Release checklist

This checklist is for a future maintainer; no release is implied.

1. Agree on a version and release notes; ensure `CHANGELOG.md` accurately reflects shipped changes.
2. Run `python3 -m unittest discover -v` and `node --test tests/dashboard.test.mjs`; inspect the diff and verify no credentials or private instance data are included.
3. Confirm documentation, MIT license notices, supported capabilities, and known limitations match the code.
4. Review and approve the release through the repository's normal process before creating any tag or publishing artifacts.
