# Flick

**Swipe or flick files between your phone and computer, straight from the browser.** No app, no account. Transfers use an encrypted WebRTC data channel.

**[Open Flick →](https://flicksend.vercel.app)**

![Flick pairing screen](docs/pairing.png)

## Features

- **Two ways to send:** swipe a photo up, or turn on **Phone flick** and snap your wrist sideways.
- **Easy pairing:** scan a QR code, or type a six-digit code that the host approves.
- **Phone ↔ computer or phone ↔ phone**, with up to eight guests in a session.
- **Photos, files and text:** send one item or a whole batch, share clipboard text, and download as a ZIP.
- **Reliable transfers:** SHA-256 verification, and resume after a dropped connection.
- **Private by design:** camera frames and motion readings never leave your phone.

## How to use

1. Open [Flick](https://flicksend.vercel.app) on both devices.
2. Pair them:
   - **Phone and computer:** scan the computer's QR code with your phone.
   - **Two phones:** tap **Generate QR code** on one and **Scan QR code** on the other.
3. Pick a photo or file, then swipe up, flick, or tap **Send**.
4. Save what you receive before closing the tab.

> Keep both tabs open until the transfer finishes. Reloading either one ends the session.

## How it works

```mermaid
flowchart LR
    A[Device A] <-->|pairing: offers, answers, ICE| S["/signal"]
    B[Device B] <-->|pairing: offers, answers, ICE| S
    A <==>|files and text over WebRTC| B
```

The server only introduces the two browsers. Files travel directly between them, or through a TURN relay (still encrypted) when a network blocks direct connections.

## Run locally

Requires Node.js 20.19 or later.

```sh
git clone https://github.com/Novara701/flick.git
cd flick
npm ci
npm run dev
```

Open the printed local address (port `3000` by default). To test with a phone on the same trusted network, use the printed network address. Camera and motion features need HTTPS, so over plain HTTP pair with the six-digit code and tap **Send**.

After editing, run `npm run build` and refresh.

## Configuration

All variables are optional.

| Variable | Purpose |
| --- | --- |
| `PORT` | Local server port |
| `PUBLIC_ORIGIN` | Fixes the address in the QR code if it's wrong |
| `TURN_KEY_ID`, `TURN_KEY_SECRET` | Cloudflare Realtime TURN |
| `TURN_URLS`, `TURN_SECRET` | coturn with `use-auth-secret` |

Set only one TURN pair. Before enabling a relay on a public instance, restrict access and set bandwidth quotas.

## Deployment

- **Vercel:** `vercel.json` is included. Connect a **private** Blob store (via OIDC) for temporary pairing data, and use a separate store for previews.
- **Cloudflare Workers (optional):** run `npm run build`, bind a D1 database as `DB`, and apply `drizzle/0000_pairing.sql`.

## Scripts and tests

| Command | What it does |
| --- | --- |
| `npm run dev` | Build and start the local server |
| `npm run build` | Type-check and build the Worker bundle |
| `npm run build:vercel` | Type-check and build static files for Vercel |
| `npm start` | Serve an existing build (in-memory pairing data) |
| `npm test` | Run unit tests |
| `npm run validate` | Check the built app serves its core assets |

Browser tests are described in the [technical notes](docs/technical-guide.md#tests).

## Project structure

```
src/       React and TypeScript client (UI, pairing, transfers, motion)
worker/    Signaling logic and storage adapters
api/       Vercel function for /signal
scripts/   Build, local server and validation
drizzle/   Database schema
tests/     Unit and browser tests
docs/      Technical notes and screenshot
```

## Limits

- Files must be smaller than 4 GiB. Browser memory and storage may lower this.
- Sessions last two hours, and pairing codes rotate every ten minutes.
- ZIP64 is not supported.
- Video previews depend on your browser's codecs.

See the [technical notes](docs/technical-guide.md) for details and troubleshooting.

## Credits

HEIC previews use [heic-to](https://github.com/hoppergee/heic-to) (LGPL).
