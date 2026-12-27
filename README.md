<p align="center"><img src="src/mark.svg" width="54" alt=""></p>
<h1 align="center">Flick</h1>
<p align="center">Send photos, videos and files between browsers with a flick of your wrist.</p>
<p align="center">
  <a href="https://flicksend.vercel.app"><strong>Open Flick</strong></a> ·
  <a href="#run-locally">Run locally</a> ·
  <a href="#hosting">Deploy</a> ·
  <a href="docs/technical-guide.md">Technical guide</a>
</p>

[![Flick’s pairing screen with the Mona Lisa and the lunar landing on either side of a sample QR code](docs/pairing.png)](https://flicksend.vercel.app)

## Send your first photo

1. **Open [Flick](https://flicksend.vercel.app) on both devices.** A computer shows a QR code automatically. For two phones, tap **Generate QR code** on one.
2. **Pair.** Tap **Scan QR code** on the other phone. You can also enter the six digits and approve the request on the first device.
3. **Send.** Pick photos or files. Swipe a preview up, tap **Send all**, or enable **Phone flick**. Hold your phone securely and make a short sideways wrist movement. Choose **This item** or **All selected** before you flick.
4. **Save.** Download individual originals or a ZIP before closing the tab. Either device can send files back.

## How it works

- **Pairing** uses short-lived invitations. Keep the QR code private. Anyone who can see an active QR can join the session.
- **Transfers** run over encrypted WebRTC data channels. Flick verifies received files with SHA-256 and resumes interrupted transfers while both tabs remain open.
- **Privacy** means QR frames and motion readings stay on your device. The signaling service handles pairing metadata and network negotiation. File contents and clipboard text stay off the signaling server.
- **Connectivity** depends on a working WebRTC route. Try the same Wi-Fi first. Some mobile and corporate networks require a [TURN relay](docs/technical-guide.md#enable-permanent-turn-service).

## Run locally

Use Node 20.19 or later from this directory.

```sh
npm ci
npm run dev
```

Open the printed local URL. The development server listens on all interfaces. For a trusted LAN, open the printed network address on both devices. If your machine has several adapters, specify the correct reachable address with `PUBLIC_ORIGIN`. Run `npm run build` after edits and refresh. The server reloads the new bundle automatically. Use HTTPS for real deployments. Browsers can restrict WebRTC, clipboard and file APIs on insecure LAN origins.

## Hosting

The Vercel build publishes only browser assets from `dist/static`. The `/signal` route runs as a Vercel Function with a private Vercel Blob store. For another deployment, connect a new private store to the production project using OIDC and deploy with `vercel --prod`. The store initializes on the first pairing request. Use a separate store for preview environments.

See the [technical guide](docs/technical-guide.md) for storage lifetime, browser limits, the Cloudflare Worker build, and relay configuration.

## Checks

```sh
npm test
npm run build:vercel
npm run build
npm run validate
```

The [browser test suite](docs/technical-guide.md#verification) covers QR pairing, phone gestures, bidirectional transfers, previews, and reconnection.
