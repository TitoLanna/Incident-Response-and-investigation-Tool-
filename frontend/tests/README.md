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

Evidence integrity checks upload uniquely generated synthetic text files in the
disposable evidence directory, then alter/remove only those fixtures to check
real API match, mismatch and missing-file states. They also cover metadata-only
evidence, API failure and retry, unexpected evidence IDs, and stale responses
across case switches. Never point the script at real evidence.

The upload smoke tests exercise the actual browser file picker and multipart
endpoint, check the stored bytes and server-calculated SHA-256, verify the new
record, reload for persistence, test empty and oversized file handling and
metadata-only entry, and simulate an ambiguous write response to ensure the
form blocks a duplicate retry. Modal focus and a pending-write close guard are
also checked. All inputs are synthetic.

The high-zoom regression suite exercises three CSS viewport sizes (320×256,
640×512, 1024×450), approximating 400% and 200% desktop zoom and a short
window. It checks page-level horizontal overflow, hit-tested controls,
keyboard navigation, new-case commander and task assignment, status changes,
real evidence upload and SHA-256 verification, and populated queue/dashboard
navigation. Evidence records reflow at narrow widths; larger data tables
remain independently keyboard-scrollable. The test does not certify all WCAG
criteria, all assistive technology, or actual browser zoom across engines.
For focused runs, set `CASEFILE_HIGH_ZOOM_ONLY=yes`.
