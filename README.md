# Flick

Send files between your phone and computer over WebRTC.

[Open Flick](https://flicksend.vercel.app) on both devices and scan the computer’s QR code with your phone. To pair two phones, tap **Generate QR code** on one and **Scan QR code** on the other.

![Flick pairing screen](docs/pairing.png)

Pick a photo and swipe up to send it. With **Phone flick** on, a quick sideways flick of your wrist works too. Choose **All selected** to send a batch.

Keep both tabs open until the transfer finishes. Save what you receive before closing the tab.

## Run locally

```sh
npm ci
npm run dev
```

Requires Node.js 20.19 or later. See the [technical notes](docs/technical-guide.md) for browser limits and tests.
