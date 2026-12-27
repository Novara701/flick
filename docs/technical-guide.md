# Technical notes

## Pairing

The browsers exchange WebRTC offers, answers and ICE candidates through `/signal`. Files and clipboard text travel over an encrypted data channel. Camera frames and motion readings stay on the phone.

Anyone with a current QR code can join. The pairing secret is in the URL fragment, which Flick clears on load. Six-digit codes require approval on the device that generated the code.

- A room accepts up to eight guests and lasts two hours.
- Pairing codes rotate every ten minutes.
- A device drops out after a minute without a heartbeat.

## Transfers

Flick sends 16 KiB chunks and checks the received file against the sender’s SHA-256 digest. If the connection drops, the receiver reports its last offset so the sender can resume. Reloading either tab ends the session.

Files must be smaller than 4 GiB. Flick uses the browser’s origin-private file system for large transfers when available. Otherwise each connection has a 256 MiB memory budget. Browser storage quotas may lower these limits.

ZIP downloads preserve the original bytes. Without a streaming save picker, download files individually above 256 MiB combined. Flick does not support ZIP64.

## Phone troubleshooting

If a photo won’t open, download the original from your gallery and select it through **Other files**.

Video support depends on the browser’s codecs. For HEIC files up to 32 MiB, Flick falls back to a local copy of [heic-to](https://github.com/hoppergee/heic-to) for previews. Its LGPL notice is available at `/heic-license.txt`. You can still save the original.

If the camera or motion sensor won’t start, use HTTPS and check browser permissions. You can also pair with the six-digit code and tap **Send**.

## Local development

`npm run dev` builds the app and starts a local server with in-memory SQLite. The server listens on all interfaces. Use the printed network address on a trusted LAN. Set `PUBLIC_ORIGIN` if the QR code points to the wrong address. After edits, run `npm run build` and refresh.

## Pairing storage

The Vercel function stores temporary pairing data in a private Blob as a SQLite snapshot. It reads the latest snapshot on each poll and uses the previous ETag to prevent concurrent writes from overwriting each other. Read-only polls skip writes. The snapshot expires at the next UTC expiration boundary after a full day without writes.

Connect the production store with OIDC. Use a separate store for previews. Blob operations increase with the number of open tabs, even when no files are moving.

The optional Cloudflare Worker build uses a D1 binding named `DB`. Apply [the schema](../drizzle/0000_pairing.sql) before starting the Worker.

## Connections

Try the same Wi-Fi first. Some networks block direct connections and require a TURN relay. **Session settings** shows whether a relay is configured. When the browser exposes the route, Flick labels it **Direct** or **TURN relay**.

Set one pair of server-side environment variables and restart the service.

| Provider | Variables |
| --- | --- |
| [Cloudflare Realtime](https://developers.cloudflare.com/realtime/turn/generate-credentials/) | `TURN_KEY_ID` and `TURN_KEY_SECRET` |
| coturn with `use-auth-secret` | `TURN_URLS` (comma-separated endpoints) and `TURN_SECRET` |

Keep long-lived credentials on the server. Flick issues temporary credentials to browsers. Restrict access and set bandwidth quotas before enabling a relay on a public instance.

## Tests

Run `npm test` for unit tests. For browser tests, start the server with `PUBLIC_ORIGIN=http://localhost:3000 npm run dev` and run a command below in another terminal.

| Command | Coverage |
| --- | --- |
| `node tests/phone.mjs` | QR scanning with a virtual camera, simulated motion and batch sends |
| `node tests/browser.mjs` | Chrome pairing, touch gestures, downloads, ZIP and reconnection |
| `node tests/media.mjs` | HEIC previews, non-seekable files and partial selection failures |
| `node tests/reliability.mjs` | Recipient selection, cancellation and resuming a 64 MiB transfer |
| `python3 tests/firefox.py` | Manual pairing and photos in Firefox with geckodriver and Selenium |
| `node tests/webkit.mjs` | Transfers between Playwright WebKit and Chrome |
