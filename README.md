# Music Scanner

A small, dependency-free Progressive Web App for a home-made music quiz,
themed for a 50th birthday. Each song card carries a QR code with a Spotify
track link. Point a tablet at a card and the song starts **immediately** on your
Spotify speaker. **Title, artist and cover are never shown**, so the guessing
stays fair. When the song ends, the playlist that was running before continues
where it was interrupted.

- Static HTML/CSS/ES modules. No backend, no build step, hosted on GitHub Pages.
- Spotify login via **Authorization Code Flow with PKCE**: no client secret
  anywhere, and the Client ID is entered on the device, not committed to code.
- Native **`BarcodeDetector`** API for QR scanning (Chrome on Android), no third-party libraries.
- Installable PWA with a full-screen, touch-first UI.
- Unit tests for all logic that does not need a browser (`node --test`, zero dependencies).

---

## How it works

### Game flow

```
 camera view ──scan──► play song ──► "now playing" view ──"Nächste Karte scannen"──┐
      ▲                                                                            │
      └────────────────────────────────────────────────────────────────────────────┘
```

QR detection only runs while the camera view is visible. The "now playing" view
shows a spinning record, never the song.

### Playing a card without touching the queue

The Spotify Web API can only **append** to the queue. It cannot insert at the
front, reorder or remove. Queueing the scanned song would therefore mean
skipping over everything the user had queued. Instead, the song is started
directly and the interrupted playlist is restored afterwards:

```
scan ─► GET /me/player               remember playlist, track and position
     ─► PUT /me/player/play          { uris: [scanned track] }   (queue untouched)
     ─► GET /me/player (poll)        verify the track is playing
        … song plays …               checks get rarer far from the end,
                                     precise shortly before it
     ─► PUT /me/player/play          { context_uri, offset, position_ms }
                                     1.2 s before the end: back to the playlist
```

Details:

- Scanning several cards in a row always returns to the **original** playlist position.
- If someone changes the music in Spotify in the meantime, the app does not interfere.
- If the interrupted track came from the queue rather than the playlist, the
  playlist itself is started.

Spotify responses are reduced to IDs, URIs and numbers in `player-api.js`, so
track metadata never reaches the UI or a log.

### Error handling

| Situation | Behaviour |
|---|---|
| No active device (`404 NO_ACTIVE_DEVICE`) | Re-activates the last used device. If that is offline, shows a device picker, then retries. |
| `403 PREMIUM_REQUIRED` | Clear message that Spotify Premium is required. |
| Other `403` | Hint to check *User Management* in the developer dashboard. |
| `429` | Waits for `Retry-After` (up to 30 s, 2 retries), then shows a message. |
| `401` | Refreshes the token once and retries transparently. |
| Same QR code within 5 s | Ignored. |

## Project structure

```
index.html               Markup for both screens and the device picker
manifest.webmanifest     PWA manifest
sw.js                    Service worker (app shell only, never caches Spotify)
src/
  main.js                Composition root and hash router (#settings / #play)
  config.js              Constants; intentionally free of credentials
  core/                  Pure logic: track-ID parsing, scan de-duplication
  spotify/               PKCE auth, HTTP client, typed player endpoints, errors
  game/                  PlaybackService (play/resume), ResumeScheduler, GameController (flow)
  scanner/               Camera (getUserMedia) and QR detection loop
  storage/               Namespaced localStorage persistence, settings
  ui/                    Views, device picker, confetti, all German UI strings
tests/                   node:test unit tests
tools/render_icons.py    Regenerates the PNG icons from the design
```

Layering is strict: `ui/` renders and reports intents; `game/` decides; `spotify/`
talks HTTP; `core/` is pure and has no dependencies. Every class receives its
collaborators through its constructor, which keeps it testable without a browser.

**Personalising:** all texts, including the "50" and the title, live in
[`src/ui/strings.js`](src/ui/strings.js); colours are CSS variables at the top of
[`src/styles.css`](src/styles.css).

---

## Setup

### Requirements and Spotify limits (as of November 2026)

- **Spotify Premium.** It is required for playback control. Since February 2026 the
  *owner* of a development-mode app needs an active Premium subscription too,
  otherwise the app stops working.
- **Users.** A development-mode app can authorise **at most 5 Spotify accounts**, and
  each one must be added by hand (step b).
- **Redirect URIs** must use HTTPS. Plain HTTP is only allowed for loopback
  addresses (`http://127.0.0.1:PORT`), and `localhost` is rejected. GitHub Pages
  provides HTTPS, so this is satisfied automatically.
- **Tablet.** An Android tablet with Chrome is needed. `BarcodeDetector` is not
  available in desktop Chrome on Windows/Linux, nor in Firefox.

### a) Publish on GitHub Pages

1. Create a **public** repository on GitHub, e.g. `music-scanner`.
2. Upload all files of this project to the repository root (or `git push`).
3. Open *Settings → Pages*. Set *Source* to **Deploy from a branch**, *Branch* to **main**,
   *Folder* to **/ (root)**, then click *Save*.
4. After a minute the app is live at `https://<your-user>.github.io/<repo>/`.

### b) Create the Spotify app

1. Open the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and log in.
2. Click **Create app**. Name and description are free text.
3. Under **Redirect URIs**, enter the Pages URL from step a **exactly**, including
   the trailing slash, e.g. `https://<your-user>.github.io/<repo>/`.
4. Under **Which API/SDKs are you planning to use?**, tick **Web API**, then save.
5. Open the app's **User Management** tab and add the Spotify account(s) that will
   play (name and e-mail of the Spotify account). This applies to your own account too.
6. Copy the **Client ID** from the app's *Basic Information* page. The client secret is not needed.

### c) Connect the tablet

The Client ID is **not** stored in the repository; it is entered once on the tablet
and kept in that browser's `localStorage` only.

1. Open the Pages URL in Chrome.
2. Paste the Client ID and tap **Mit Spotify verbinden**. Confirm the Spotify consent
   screen. You only have to do this once; the refresh token keeps you logged in.
3. In Chrome's menu, choose **Add to Home screen** (or **Install app**) to get a
   full-screen app icon.

### d) Before the party

1. Open Spotify on the device that should play the music and start the
   background playlist.
2. Open the app, tap **Spiel starten** and allow camera access.
3. Do a quick test (see below).

> **Tip:** Play the music on a **separate** speaker. If the tablet itself plays the
> music, the Spotify app's media notification on the tablet shows the title.

### Quick test: is the queue preserved?

Whether Spotify keeps the user queue when a track is started directly is not
documented. A two-minute check with your own setup:

1. In Spotify, queue two songs manually ("Add to queue").
2. Scan a card. The card's song must start at once.
3. Open the queue in the Spotify app. Both queued songs must still be listed.
4. Seek the scanned song to its last seconds. The playlist must resume, followed by the queued songs.

## Playing

| Control | Action |
|---|---|
| Hold a card in the frame | Plays the song, vibrates, closes the camera and shows the "now playing" view |
| **Pause / Weiter** | Pauses or resumes the music |
| **Nächste Karte scannen** | Opens the camera again |
| ✕ (camera view) | Back to the "now playing" view without scanning |
| ⚙ | Settings: start the game or log out |

Keep the app open in the foreground during the game: it is what switches back to
the playlist after each song. The screen stays on automatically while the app is open.

Accepted QR contents:

- `https://open.spotify.com/track/<id>`, also with `?si=…` and locale segments such as `/intl-de/`
- `spotify:track:<id>`
- `?t=<id>`, bare or as the query of any URL

Anything else shows a friendly "Kein Spotify-Song" message.

---

## Development

Requires Node.js ≥ 20 for the tooling only. The app itself has no dependencies.

```bash
npm test            # unit tests (node:test)
npm run typecheck   # TypeScript check of the JSDoc types (downloads tsc via npx)
npm start           # serves the folder on http://127.0.0.1:5173
```

To log in against a local server, add `http://127.0.0.1:5173/` as an additional
redirect URI in the dashboard. Open the app via `127.0.0.1`, not `localhost`.
QR detection itself needs an Android device; use Chrome's
[remote debugging](https://developer.chrome.com/docs/devtools/remote-debugging) to
reach the local server via port forwarding.

CI (`.github/workflows/ci.yml`) runs tests and type check on every push and pull request.

### Known limitations

- **App must stay open.** Returning to the playlist is driven by the app. If it is
  closed or in the background when a scanned song ends, Spotify continues with
  the queue or autoplay instead.
- **Last second.** The switch back happens about 1.2 s before the scanned song
  ends, so its very end is cut off.
- **Track relinking.** If Spotify substitutes a regional version of a track, the
  playing ID differs from the scanned one and the app reports "Song startet nicht".
  This is rare for mainstream tracks.

## Privacy

Everything stays on the device: the Client ID, OAuth tokens and the last used
device live in `localStorage` under the `music-scanner:` prefix. **Abmelden** in
the settings removes all of it. The app talks only to `accounts.spotify.com` and
`api.spotify.com`.
