# Vipassana Voice

Vipassana Voice is a privacy-oriented Chrome extension for dictating into text
fields across the web, including AI chat interfaces. It connects to a
self-hosted Whisper service or another OpenAI-compatible transcription
endpoint you choose. The browser client and transcription service can be
deployed independently.

## Features

- Shows one floating voice control beside the currently focused field
- Supports text, search, email, URL, and telephone inputs, textareas, and rich-text editors
- Excludes password, one-time-code, payment, disabled, and read-only fields
- Keeps native placement within the ChatGPT composer
- Survives ChatGPT composer rerenders without duplicating the control
- Supports custom transcription prompts
- Supports optional API-token authentication
- Can derive a compatible translation endpoint from the configured URL
- Offers configurable keyboard shortcuts and optional recording downloads
- Stores settings with Chrome sync storage
- Assigns one correlation identifier to every dictation attempt
- Separates microphone, recorder, permission, transport, HTTP/ASR, response, messaging, and insertion failures

## Install

Download the extension ZIP from the GitHub **Releases** tab and extract it. Open
`chrome://extensions`, enable **Developer mode**, and select the extracted
folder with **Load unpacked**.

### Build from source

Use Node.js 22 with npm and a current version of Chrome.

1. From the repository root, install the locked dependencies with `npm ci`.
2. Build the extension with `npm run build`.
3. Open `chrome://extensions` in Chrome.
4. Enable **Developer mode**.
5. Choose **Load unpacked** and select this project's `build` directory.

Chrome does not permit extensions to run on browser-internal pages such as
`chrome://` URLs or on the Chrome Web Store.

## Configure and dictate

1. Open the Vipassana Voice popup and enter the full URL of your transcription
   endpoint (for example, `https://asr.example.com/v1/audio/transcriptions`).
   The extension ships without an endpoint or a hosted transcription service.
2. Select **Save and Authorize Endpoint** and approve the Chrome permission
   prompt. Enter an API token if your server requires one. Existing installations
   retain their saved URL; re-authorize it in the popup if Chrome asks.
3. Open a regular webpage, focus a text field, and click the floating microphone.
   Grant microphone access if prompted, then click again to stop and insert the
   transcription. If you reload the extension, refresh any open pages where you
   want to use it.

Custom endpoints are normalized when **Save and Authorize Endpoint** is
selected. HTTPS is required except for explicit `localhost`, `127.0.0.1`, or
`[::1]` development endpoints. Transcription requests always originate from
the extension service worker; webpage CORS behavior is not used as a second
transport path.

## Permissions and privacy

- Chrome displays an all-sites access warning because the extension detects
  focused fields and inserts transcriptions on webpages. It does not upload
  existing field contents.
- When you dictate, the extension sends the recording, the configured prompt
  and language where applicable, and a diagnostic attempt ID to the selected
  transcription or translation endpoint. If configured, the API token is sent
  as a bearer credential. The operator of that endpoint controls how it handles
  the request and any retention.
- Settings, including an optional API token, are saved using Chrome sync
  storage. If you enable recording downloads, the browser also saves an audio
  copy locally.

## Diagnostics

Each recording receives a unique attempt ID. The same ID is included in
content-script diagnostics, service-worker diagnostics, user-visible failure
messages, and the outbound `X-Vipassana-Attempt-ID` request header. Endpoint
query strings, API tokens, audio, and transcript text are never included in
diagnostic records.

Failures use stable subsystem codes:

- `WTC-MIC-*`: microphone permission, availability, mute, or device loss
- `WTC-REC-*`: MediaRecorder construction, startup, runtime, or stop failure
- `WTC-AUD-*`: empty, unsupported, or unserializable audio
- `WTC-CFG-*`: invalid endpoint, unsupported scheme, or missing permission
- `WTC-MSG-*`: extension message or payload failure
- `WTC-NET-*`: timeout, redirect, response-read, or pre-HTTP transport failure
- `WTC-ASR-*`: an HTTP/ASR response or invalid successful response
- `WTC-UI-*`: browser editor discovery, selection, or insertion failure

The worker deliberately aborts synchronous ASR requests after 25 seconds,
before Chrome's approximate 30-second extension-worker fetch boundary. A
backend that legitimately needs longer responses should expose an asynchronous
upload/job/poll exchange instead of relying on a single long-running fetch.

## Development

```bash
npm start
npm test -- --watchAll=false --runInBand
npm run build
CHROME_PATH=/path/to/chrome-for-testing npm run test:integration
```

`test:integration` starts a controlled loopback ASR endpoint and loads the
production build in Chrome for Testing. It verifies successful correlation,
HTTP classification, cross-origin redirect rejection, the real 25-second
timeout, and transport-failure classification. No remote API credentials are
required. If Chrome for Testing is already installed in the Puppeteer or
Playwright cache, the script can find it without `CHROME_PATH`.

When reporting a bug, include the Chrome and extension versions, reproduction
steps, and any `WTC-*` code and attempt ID. Remove credentials, private URLs,
audio, and transcript text before sharing logs.

### Dependency audit for v0.3.1

`npm audit --omit=dev` reported two moderate findings and no high or critical
findings. The full audit flagged a critical `websocket-driver` dependency
through `react-scripts` → `webpack-dev-server` → `sockjs` (including
[GHSA-xv26-6w52-cph6](https://github.com/advisories/GHSA-xv26-6w52-cph6) and
[GHSA-v36f-rjg3-3v46](https://github.com/advisories/GHSA-v36f-rjg3-3v46)).
This dependency is used by the local development server. It is absent from the
packaged extension, which contains the static production build and does not
include the development server or `node_modules`.

The extension is built with React and Chrome Manifest V3. Branding source is
kept in `public/icon.svg`; the checked-in PNG icon sizes can be regenerated with
`python3 scripts/generate-icons.py` when Pillow is installed.

## Independent fork

Vipassana Voice is an independent fork of
[Whisper to ChatGPT](https://github.com/Ordinath/Whisper_to_ChatGPT) by
Ordinath. The original project and contributors are credited in
[`NOTICE`](NOTICE). The public repository starts with the release source; the
original development history is retained separately. Vipassana Voice is not
affiliated with or endorsed by OpenAI; ChatGPT and Whisper are trademarks of
their respective owners.

## License

Project code is MIT-licensed. See [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE).
The bundled Ubuntu Mono font is distributed under the
[Ubuntu Font Licence 1.0](public/licenses/Ubuntu-Font-Licence.txt).
