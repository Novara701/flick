# Flick

Flick pairs browsers and sends original files or pasted text over ordered, encrypted WebRTC data channels. One browser hosts the canvas and up to eight guests can join. Computers show a QR code. On phones, tap **Scan QR code** to join or **Generate QR code** to host. Either phone can send once paired. The rear camera reads the code locally and stops after pairing or leaving the scanner. You can also choose a QR screenshot or enter the six digits and approve the connection on the host.

## Run locally

Use Node 20.19 or later from this directory.

```sh
npm ci
npm run dev
```

Open the printed local URL. The development server listens on all interfaces. For a trusted LAN, open the printed network address on both devices. If your machine has several adapters, specify the correct reachable address with `PUBLIC_ORIGIN`. Run `npm run build` after edits and refresh. The server reloads the new bundle automatically. Use HTTPS for real deployments. Browsers can restrict WebRTC, clipboard and file APIs on insecure LAN origins.

## Transfer and storage

- On mobile, **Choose Photos & Videos** opens the system media picker. **Other files** opens general storage. If your gallery only has a remote copy, download it first and choose it from the Files app. Tap a thumbnail, then flick its preview up to send that item. **Send all** queues the entire selection. Drag files into a connected desktop canvas, choose a recipient, and confirm. The clipboard action sends only text you enter or paste.
- For a physical gesture, choose a recipient and files, then enable **Phone flick**. Hold the phone securely, pause briefly and make a short wrist movement left or right, then stop. By default each flick sends the visible item. Choose **All selected** for a batch. Motion identifies the gesture and the chosen device is the destination in either direction. Sensor and camera access require a secure context such as HTTPS. Motion readings stay on the phone.
- Mobile selection copies small files into independent local blobs while the picker is valid. It stages larger files in the browser’s origin-private storage when possible and otherwise streams the original. The transfer reads sequentially even when retrying. Copies are released after completion, removal or cancellation.
- Signaling uses same-origin HTTPS requests with short polling. D1 stores temporary session metadata, SDP including ICE candidates, and rate-limit buckets. The local runner uses in-memory SQLite. Pairing secrets are in the QR fragment, removed from the address bar on load. Anyone with an active QR can join. Keep it private. Six-digit requests require approval. Pairing codes rotate after ten minutes. Sessions last two hours and stale presence expires after a minute. Stale rows are purged on subsequent pairing activity.
- Files use 16 KiB messages, SCTP buffer throttling, a 2 MiB receiver credit window and incremental SHA-256. After a temporary interruption the guest renegotiates, and the receiver reports its offset. Keep both tabs open and awake. Reloading loses session state. No file or note payload is routed through the signaling API.
- Files must be smaller than 4 GiB. For larger transfers the receiver uses browser origin-private storage if available and writable. Otherwise a 256 MiB in-memory budget applies per connection. Browser quotas can impose lower limits. The app removes temporary files on clear or session teardown and sweeps leftovers older than three hours on the next load. Save files before leaving. A cleared canvas retains session history without downloads.
- ZIP export stores original bytes without recompression. Large ZIPs use the browser save picker where available. ZIP64 is not supported. Without a streaming picker, download files individually above 256 MiB combined. When native HEIC decoding fails for files up to 32 MiB, the browser loads the unmodified [heic-to](https://github.com/hoppergee/heic-to) CSP module locally for preview only. Its LGPL notice is served at `/heic-license.txt`. Video playback depends on browser codecs. Unsupported files remain downloadable.
- Each client trusts the pairing service and its selected peer. Encrypted transport does not establish a person's identity or make received files safe to execute. Only accept devices you recognize.

## Hosting

The build bundles the client, font and photos in a Cloudflare Worker module. Bind a D1 database as `DB` and apply `drizzle/0000_pairing.sql` before serving. Sites provisions that binding using the hosting manifest. On an owner-private deployment, sign in as the owner on both devices before scanning. There is no public file link.

### Enable permanent TURN service

Direct connections use Google STUN. For managed TURN, sign in to [Cloudflare Realtime](https://dash.cloudflare.com/?to=/:account/realtime/turn), create a TURN key for Flick and store its ID and secret in the two server-side Site secrets below. Redeploy the Site after setting secrets, then reload both clients. [Cloudflare’s setup guide](https://developers.cloudflare.com/realtime/turn/generate-credentials/) explains credential generation. The provider can charge for traffic above its [included allowance](https://developers.cloudflare.com/realtime/sfu/platform/pricing/).

The Worker exchanges the key for short-lived credentials over HTTPS. Only temporary credentials are returned to authenticated Site visitors. Alternatively, set the shared-secret pair for a reachable coturn server with `use-auth-secret`. The local Node runner reads the same variables. Never put secrets in the frontend, repository, chat or QR code. In **Session settings**, check that TURN is configured. A connected device shows **Direct** or **TURN relay** when its browser exposes the selected ICE route. A configured fallback may stay unused when a direct route works.

| Binding | Value |
| --- | --- |
| `TURN_KEY_ID` | Cloudflare Realtime TURN key ID |
| `TURN_KEY_SECRET` | The corresponding TURN key secret, not an account-wide API token |
| `TURN_URLS` | Comma-separated relay endpoints, for example `turn:turn.example.org:3478?transport=udp,turns:turn.example.org:5349?transport=tcp` |
| `TURN_SECRET` | The same strong random secret configured at the relay, stored in a secret manager |
| `PORT` | Optional development port, default 3000 |
| `PUBLIC_ORIGIN` | Optional full origin for QR links in the development runner |

The Worker generates expiring TURN credentials. No relay account or secret is bundled. Without these settings, networks requiring a relay will fail to connect. For a public deployment, restrict relay issuance to authorized users, enforce bandwidth quotas and block relay access to internal networks.

## Verification

Run `npm test`, `npm run build` and `npm run validate`. Start the local server with `PUBLIC_ORIGIN=http://localhost:3000 npm run dev` for browser tests. The pairing screens use the supplied Mona Lisa and lunar photographs. The pairing artwork is decorative and is never added to the canvas by the app.

| Command | Coverage |
| --- | --- |
| `node tests/phone.mjs` | Two mobile Chrome contexts, virtual camera pairing, permission denial, motion in both directions, individual and batch sends and reverse transfers |
| `node tests/browser.mjs` | Installed Chrome, actual QR decoding, touch input, download integrity, ZIP, text, reverse large file, disconnect and re-pair |
| `node tests/media.mjs` | HEIC previews and integrity, non-seekable files, type detection and mixed failed selections |
| `node tests/reliability.mjs` | Three Chrome contexts, targeted drop, remote cancel, forced channel closure and byte-verified 64 MiB resume |
| `python3 tests/firefox.py` | Installed Firefox, geckodriver and Selenium, manual pairing and photo rendering |
| `node tests/webkit.mjs` | Playwright WebKit and Chrome. Install the matching Playwright WebKit browser first |

Before releasing to other users, repeat QR pairing on physical Android Chrome and iPhone Safari, including the native multi-photo picker, flick, individual download, disconnect and re-pair. Check desktop Edge and macOS Safari, gallery permission changes, sleep and wake, limited disk space, and different networks with a configured relay. Automated desktop tests do not certify those environments.
