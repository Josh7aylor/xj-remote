# XJ remote

A static phone UI for a home-built BLE controller using the Nordic UART UUID
layout. This repository contains the web app only. The controller firmware,
vehicle wiring and hardware configuration are not included.

## Run locally

Serve the directory over HTTP on localhost for development, for example
`python3 -m http.server 8000`. Open `http://localhost:8000`. For an iPhone,
use an HTTPS origin accessible to the phone in Bluefy. Bluetooth permissions
are origin-specific. A normal browser without Web Bluetooth shows a preview.
No deployment is part of this change.

Run the simulated connection tests with Node 18 or later:

```sh
node --test
node --check bluetooth-link.js
node --check sw.js
```

## Connection behaviour

Connect opens the device chooser when no in-session board is selected. A
successful connection saves the browser's device ID for this origin. On load,
the page tries `getDevices()` if available and only restores the exact saved
ID. If lookup is unavailable, permission is missing or the ID changes, use
Connect or Bluetooth diagnostics → Choose board. The chooser needs a user
gesture. Disconnect stops retries for the current page session. Reopening the
page allows restoration again.

After an unexpected disconnect, the foreground page retries at 1, 2, 4, 8
and 16 seconds. Each attempt rediscovers the service and characteristics and
resubscribes to notifications. Backgrounding pauses scheduled retries. Browser
suspension can interrupt any work, and no background or proximity guarantee
is made. Diagnostics shows capability checks and the last 50 events in memory.
Clear log removes the visible history. Do not share logs without reviewing
browser error messages for identifiers.

The app assumes service 6e400001-b5a3-f393-e0a9-e50e24dcca9e,
write characteristic ending in 002 and notify characteristic ending in 003.
Commands remain the existing newline-terminated lock, unlock, lights and spare
strings. A successful GATT write does not prove a relay moved. The UI waits
for the board's textual response and does not automatically resend commands.

## Phone and bench test plan

Use a bench controller or a stationary, safely secured vehicle. Keep a
physical key available. Do not test on public roads or change wiring.

1. Open the same HTTPS origin in Bluefy. Expand Bluetooth diagnostics and
   record Web Bluetooth, saved-device lookup and secure-context capabilities.
2. Choose the intended board. Confirm the log reaches notification subscription
   and connected. Verify a benign command against the actual board state.
3. Reload the page. If saved-device lookup is unsupported, confirm Connect
   opens the chooser. Otherwise confirm only the saved board is restored.
4. Move out of range or power-cycle the bench board. Return within range and
   check the retry log and fresh notifications. Leave it unavailable long
   enough to verify the bounded retry limit, then tap Connect.
5. Background and foreground Bluefy, and repeat after an iPhone screen lock.
   Check whether the OS suspended the page. Test Disconnect and verify no
   automatic reconnection until Connect is tapped.
6. Check a failed command reply and verify the UI reports uncertainty without
   retrying. Test offline reload after a successful online load and service
   worker activation. Confirm the page and Bluetooth module are cached.

## Higher-value follow-up work

### Power management

Measure actual parked current and supply behaviour before selecting sleep
settings. The board model, regulator, ignition sense and relay fail-safe design
are unknown. Espressif documents that explicit light/deep sleep does not
maintain Bluetooth connections, while modem sleep plus automatic light sleep
can maintain them on supported configurations. Deep sleep needs a validated
wake source and reconnect path. Use a hardware-reviewed automotive supply,
low-voltage protection and safe relay defaults. Any firmware change should
first be tested for brownouts, repeated wake cycles, lost communications and
unexpected relay actuation. No power settings are changed here.

### Read-only OBD diagnostics

First establish the Jeep's model year, market, ECU protocol and compatible
interface. An XJ may predate generic OBD support in its market. SAE J1979 covers
emissions-related diagnostic data, with availability dependent on the vehicle.
A future adapter can expose an explicit allowlist of supported read requests,
with timeouts, rate limits and clear unsupported-data states. Start with
supported-PID discovery and current data where supported. Exclude clearing
codes, actuator tests, programming and arbitrary command entry. Keep OBD
traffic separate from relay commands. No OBD transport or firmware is present
in this repository, so no vehicle queries are implemented here.

## References

- Web Bluetooth specification: https://bluetooth.spec.whatwg.org/
- Chrome Web Bluetooth guide: https://developer.chrome.com/docs/capabilities/bluetooth
- Bluefy listing: https://apps.apple.com/au/app/bluefy-web-ble-browser/id1492822055
- Espressif sleep modes: https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/system/sleep_modes.html
- SAE J1979: https://saemobilus.sae.org/standards/j1979_202505-e-e-diagnostic-test-modes
