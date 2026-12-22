# Case context browser smoke test

From `frontend/`, install dependencies with `npm ci` and run
`npx playwright install chromium` for the test browser. Install the backend
development dependencies in a Python virtual environment as described in the
root README. Then run:

```sh
CASEFILE_TEST_PYTHON=/path/to/venv/bin/python bash tests/run-case-context-smoke.sh
```

The script starts a local API and serves the built frontend on loopback only,
using a fresh disposable SQLite database. It refuses to start if ports 8000
or 5173 are occupied; never run its browser script against customer data.
Optionally set `CASEFILE_TEST_CHROMIUM` to an existing Chromium executable.

Checks: real audit history and change values, directional link labels and
navigation, future action type fallback, API errors and retries, empty states,
and rejecting late responses after a case switch. No external API is needed.
