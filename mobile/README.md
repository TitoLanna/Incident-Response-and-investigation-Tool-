# Casefile mobile preview (iOS and Android)

One Expo SDK 58 / React Native / TypeScript application, in a directory separate
from the existing desktop web app. Expo Router provides a bottom-tab workspace
and native stack routes for incident details, status, timeline composition and
evidence. Both OSes share the same screens, API interface, design tokens and
accessibility labels; the native file and camera adapters use the OS pickers.

## Safety and scope

This is a **synthetic-data prototype, not a production security application**.
There is no sign-in, role/tenant authorization, trusted audit identity,
encrypted case caching, background sync, or remote push delivery. The displayed
demo analyst is a client-reported label. The Activity screen displays recent
case events, not device push notifications.

The default mode is an isolated, in-memory demo with clearly marked simulated
file capture, upload and integrity results. Nothing is sent over the network
and changes reset after restart. Do not select real investigations or files.

An explicit local-development API URL switches to the existing FastAPI
contract. Only loopback/private numeric addresses are accepted, or `/api` on a
local web origin. This convenience guard is not authentication. Use a
disposable database/evidence directory with synthetic data only, on a trusted
local development network. Never expose the unauthenticated backend to the
public internet or use it with actual investigation data.

## Run locally

Install the locked JavaScript dependencies.

```sh
cd mobile
npm ci
npm run typecheck
npm start
```

Use a compatible iOS or Android development build/Expo Go environment with
the SDK supported by the installed tooling. `npm run web` runs the shared
React Native Web interface for local design and integration checks. The web
preview is not proof of behavior on physical devices.

For deliberate local API testing, set
`EXPO_PUBLIC_CASEFILE_API_URL=http://127.0.0.1:8000/api` before starting on
loopback, or use the local test server's reachable address from your emulator.
For a physical-device test, use a controlled development network and the test
backend only; operating system transport policy and device reachability must
be verified. Do not change device security policy for real evidence.

The iOS/Android preview app identifiers are development placeholders; no store
signing, provisioning, store submission or distribution is configured.

## Implemented flows

- Priority queue with severity, status, incident reference, commander, keyword
  search, active/assigned/closed filters, and case declaration.
- Case overview, next open task, occurred-time UTC timeline, linked evidence,
  new note/finding/action, and valid server status transitions.
- Assigned tasks grouped by overdue/open/completed with completion state.
- Evidence list and provenance; native Files/camera selection in API mode,
  offline sample selection, metadata-only mode, multipart upload with no
  manually generated boundary, size validation and server-calculated SHA-256.
- Explicit verification of the selected evidence record, checking the returned
  record ID and recorded/computed hash; matching, mismatch, missing and retry
  states. Offline demo results are labeled simulated.
- Pending-upload duplicate submission guard, ambiguous-write warning, and
  focused-route request cancellation. Temporary picker cache copies are
  released after replacement, cancellation, or upload completion.
- Read-only recent case activity and demo account information.

## Verification

```sh
npm run typecheck
npm run export:native
npx playwright install chromium
CASEFILE_TEST_PYTHON=/path/to/backend/venv/bin/python bash tests/run-smoke.sh
```

The smoke runner reserves loopback ports 8000/8081/8082, starts a disposable
FastAPI database and two built Expo web previews, tests offline simulation and
actual API declaration, status changes, timeline notes, multipart evidence
upload and exact server hash verification, invalid verification result/retry,
and task completion. It removes the disposable database/evidence after exit.
Set `CASEFILE_TEST_CHROMIUM` for a compatible existing headless browser.

Native export validates that Metro bundles each platform; it is not a signed
binary, simulator run, or native device test. Before real use, the backend must
supply authenticated individual identities, tenant/role enforcement, trusted
audit actors and evidence controls; the app needs secure session handling,
protected transport, OS camera/file-picker and accessibility testing,
upload recovery/idempotency, privacy review, and a private staging trial.
