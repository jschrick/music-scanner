# Hitster Scanner

A small, dependency-free Progressive Web App for a home-made music quiz in the
style of *Hitster*. Each song card carries a QR code with a Spotify track
link. Point a tablet at a card and the song starts **immediately** on your
Spotify speaker. **Title, artist and cover are never shown**, so the guessing
stays fair. When the song ends, the playlist that was running before simply
continues.

- Static HTML/CSS/ES modules. No backend, no build step, hosted on GitHub Pages.
- Spotify login via **Authorization Code Flow with PKCE**: no client secret
  anywhere, and the Client ID is entered on the device, not committed to code.
- Native **`BarcodeDetector`** API for QR scanning (Chrome on Android), no third-party libraries.
- Installable PWA with a full-screen, dark, touch-first UI.
- Unit tests for all logic that does not need a browser (`node --test`, zero dependencies).

---

## How it works

```
QR payload ──► parseTrackId ──► ScanGate (5 s de-dupe) ──► PlaybackService
                                                             │
          POST /me/player/queue?uri=spotify:track:<id>  ◄────┤ 1. queue the track
          POST /me/player/next                          ◄────┤ 2. skip to it
          GET  /me/player/currently-playing             ◄────┤ 3. verify; if another queued
                                                             │    track came first, skip again
                                                             │    (max. 3 attempts)
```

The scanned song is queued instead of replacing the playback context.
Spotify therefore returns to your playlist afterwards. Spotify responses are
reduced to IDs and flags in `player-api.js`, so track metadata never reaches
the UI or a log.

Error handling:

| Situation | Behaviour |
|---|---|
| No active device (`404 NO_ACTIVE_DEVICE`) | Re-activates the remembered device. If that is offline, shows a device picker, then retries. |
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
  game/                  PlaybackService (queue/skip/verify), GameController (flow)
  scanner/               Camera (getUserMedia) and QR detection loop
  storage/               Namespaced localStorage persistence, settings
  ui/                    Views: settings screen, game view, device picker, strings
tests/                   node:test unit tests
tools/render_icons.py    Regenerates the PNG icons from the design
```

Layering is strict: `ui/` renders and reports intents; `game/` decides; `spotify/`
talks HTTP; `core/` is pure and has no dependencies. Every class receives its
collaborators through its constructor, which keeps it testable without a browser.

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
3. Under **Redirect URIs**, enter the Pages URL from step a **exactly**,
   including the trailing slash, e.g. `https://<your-user>.github.io/<repo>/`.
   The settings screen of the app also shows this value with a copy button.
4. Under **Which API/SDKs are you planning to use?**, tick **Web API**, then save.
5. Open the app's **User Management** tab and add the Spotify account(s) that will
   play (name and e-mail of the Spotify account). This applies to your own account too.
6. Copy the **Client ID** from the app's *Basic Information* page. The client secret is not needed.

### c) Enter the Client ID

The Client ID is **not** stored in the repository. On the tablet:

1. Open the Pages URL in Chrome. The settings screen appears.
2. Paste the Client ID into step 1 and tap **Speichern**.

It is kept in the browser's `localStorage` on that device only.

### d) Set up the tablet

1. In the settings screen, tap **Mit Spotify anmelden** and confirm the Spotify consent
   screen. You only have to do this once; the refresh token keeps you logged in.
2. Open Spotify on the device that should play the music, e.g. a speaker, another
   phone or the tablet itself, and start any playlist.
3. Optional: tap **Gerät wählen** to remember that device. The app reactivates it
   automatically when Spotify reports no active device.
4. Tap **Spiel starten** and allow camera access.
5. In Chrome's menu, choose **Add to Home screen** (or **Install app**) to get a
   full-screen app icon.

> **Tip:** Play the music on a **separate** speaker. If the tablet itself plays the
> music, the Spotify app's media notification on the tablet shows the title.

## Playing

| Control | Action |
|---|---|
| Hold a card in the frame | Plays the song, vibrates and shows "läuft …" for 2 s, then scans again |
| **Pause / Weiter** | Pauses or resumes the current playback |
| **Nochmal** | Restarts the last scanned song from the beginning |
| **Gerät** | Switches to another Spotify Connect device |
| ⚙ | Opens the settings (log out, change Client ID or device) |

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

- **Track relinking.** If Spotify substitutes a regional version of a track, the
  playing ID differs from the scanned one. The app then skips up to three times and
  reports "Song startet nicht". This is rare for mainstream tracks.
- **Queue.** Spotify's queue API cannot remove items. If several songs were queued
  manually in Spotify before scanning, they have to be skipped (up to three are
  handled automatically).

## Privacy

Everything stays on the device: the Client ID, OAuth tokens and the remembered
device live in `localStorage` under the `hitster-scanner:` prefix. **Alle Daten auf
diesem Gerät löschen** in the settings removes them. The app talks only to
`accounts.spotify.com` and `api.spotify.com`.
