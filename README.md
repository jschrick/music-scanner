# Music Scanner

A small, dependency-free Progressive Web App for a home-made music quiz,
themed for a 50th birthday. Each song card carries a QR code with a Spotify
track link (or is a card of the original board game, resolved via `cards.json`).
Point a tablet at a card and the song starts **immediately** on your Spotify
speaker. **Title, artist and cover are never shown**, so the guessing stays fair.
When the song ends, the party playlist
continues with the same song at the same position, and songs guests queued by
hand are kept.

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
 camera ──scan──► song plays ──song ends──► playlist continues
    ▲                                              │
    └──────────────── "Karte scannen" ◄────────────┘
```

The game screen has a single button, "Karte scannen". A round has no button to
end it; it ends with the card's song.

QR detection only runs while the camera view is visible. The "now playing" view
shows a spinning record, never the song.

### Rounds

All Spotify logic of a round lives in [`src/game/round-service.js`](src/game/round-service.js):

```
startRound(card)     IDLE → IN_ROUND
  GET  /me/player, GET /me/player/queue   snapshot: playlist, song, position, repeat,
                                          shuffle, queue → localStorage
  PUT  /me/player/volume (several)        fade the playlist out (skipped if unsupported)
  PUT  /me/player/play { uris }           the card's song
  PUT  /me/player/volume                  volume back
  PUT  /me/player/repeat?state=track      safety net, see below
  GET  /me/player (poll, ≤ 5 s)           verify it plays

checkRoundEnd()      GET /me/player       ~0.7 s before the song ends: endRound()
                                          (RoundWatcher: every ≤ 5 s, precisely near the end)

endRound()           IN_ROUND → IDLE      at the song's end (or via restoreLastContext)
  PUT  /me/player/shuffle                 as before the round
  PUT  /me/player/play { context_uri, offset: { uri }, position_ms }
  PUT  /me/player/repeat                  as before the round
  GET  /playlists/{id}/items, GET /me/player/queue
  POST /me/player/queue (each)            re-queue hand-queued songs Spotify dropped
```

Details:

- **Song end:** while the app is in the foreground, it returns to the playlist
  shortly before the card's song ends. In the background, browsers freeze the
  app's timers; the card's song is therefore set to repeat, so it plays on
  instead of drifting into autoplay or radio. As soon as the app is back in the
  foreground, it notices that the song started over and returns. Pausing or
  someone starting other music in the Spotify app is left alone. Can be switched
  off in [`src/config.js`](src/config.js) (`ROUND.autoEnd`).
- **Crossfade:** if *Crossfade* is on in Spotify's playback settings, enter its
  length as `ROUND.crossfadeMs` in [`src/config.js`](src/config.js). Otherwise
  Spotify starts the card song over before the app switches, and it is heard
  restarting for a few seconds until the app notices.
- **Second card while a card song still plays:** the new song starts, the
  snapshot stays, so the return still goes to the original playlist position.
- **Reload mid-round:** the snapshot is in `localStorage`; the app reopens in the
  round and returns as usual.
- **No playlist before the round** (nothing playing, an album, Liked Songs):
  the end of the round only pauses.
- **Fallback:** the snapshot of the latest round is kept after it ends.
  *Settings → Playlist-Stelle wiederherstellen* plays the playlist there again
  (`restoreLastContext()`), e.g. if the automatic return went wrong.
- **Interrupted song was hand-queued** (not part of the playlist): Spotify cannot
  start a playlist "at" such a song and would go back to the playlist song before
  it. When the round starts, the app reads the playlist (alongside the fade) and
  remembers the playlist song due after the queue; the return starts that song
  from its beginning. The interrupted song is not continued; the rest of the
  queue, which Spotify keeps, follows that playlist song.
- **Interrupted song removed from the playlist:** it restarts from its first song,
  with a short notice.
- **The queue.** The Web API can only append to the queue, never clear or
  reorder it, and `GET /me/player/queue` returns hand-queued and upcoming
  playlist songs in one list (about 20 entries). Everything before the next
  playlist song counts as queued by hand. With shuffle, the playlist order is
  unknown, so everything that is not in the playlist counts. After the return,
  only songs that are now missing at the front are queued again, so nothing is
  duplicated if Spotify kept the queue. Can be switched off in
  [`src/config.js`](src/config.js) (`ROUND.restoreQueue`), as can the fade.

Responses are reduced to IDs, URIs and numbers in `player-api.js`, so track
metadata never reaches the UI or a log.

### Error handling

| Situation | Behaviour |
|---|---|
| No active device (`404 NO_ACTIVE_DEVICE`, or the remembered device is offline) | Re-activates the last used device. If that is offline, shows a device picker, then retries. |
| `403 PREMIUM_REQUIRED` | Clear message that Spotify Premium is required. |
| Other `403` | Hint to check *User Management* in the developer dashboard. |
| `429` | Waits for `Retry-After` (up to 30 s, 2 retries), then shows a message. |
| `401` | Refreshes the token once and retries transparently. |
| Same QR code within 5 s | Ignored. |
| Volume control refused (`403`) | The fade is skipped silently. |
| Problems that do not stop the game (playlist from the top, queue not restored, repeat not set) | Short notice that disappears by itself. |

## Project structure

```
index.html               Markup for both screens and the device picker
manifest.webmanifest     PWA manifest
sw.js                    Service worker (app shell only, never caches Spotify)
src/
  main.js                Composition root and hash router (#settings / #play)
  config.js              Constants; intentionally free of credentials
  core/                  Pure logic: card parsing, queue filtering, scan de-duplication
  spotify/               PKCE auth, HTTP client, typed player endpoints, errors
  game/                  RoundService (Spotify side of a round), RoundWatcher (song end), GameController (flow)
  scanner/               Camera (getUserMedia) and QR detection loop
  storage/               Namespaced localStorage persistence, settings
  ui/                    Views, device picker, confetti, all German UI strings
tests/                   node:test unit tests
cards.example.json       Template for cards.json (board-game cards → Spotify)
NOTES.md                 Behaviour of Spotify to verify on a real device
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
   At most 5 accounts; the app owner needs Premium.
6. Copy the **Client ID** from the app's *Basic Information* page. The client secret is not needed.

The app asks for these scopes: `user-read-playback-state`, `user-modify-playback-state`,
`user-read-currently-playing` (control), `playlist-read-private`,
`playlist-read-collaborative` (to tell the playlist apart from hand-queued songs).
A session from an older version without the playlist scopes is asked to log in once more.

In development mode, a playlist can only be read if the logged-in account owns
it or collaborates on it. For other playlists the game still works, but
hand-queued songs are not restored if Spotify drops them.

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

### Quick test

1. Start the party playlist, queue two songs manually ("Add to queue").
2. Scan a card. The card's song must start at once. Seek it to its last seconds.
3. The playlist continues by itself with the interrupted song at the same spot,
   followed by the two queued songs.
4. Scan another card, then tap **Playlist-Stelle wiederherstellen** in the settings right away: same result.

[`NOTES.md`](NOTES.md) lists the Spotify behaviour this relies on and how to check it in detail.

## Playing

| Control | Action |
|---|---|
| Hold a card in the frame | Plays the song, vibrates, closes the camera and shows the "now playing" view |
| **Karte scannen** | Opens the camera for the next card |
| ✕ (camera view) | Back to the "now playing" view without scanning |
| ⚙ | Settings: start the game, log out, or **Playlist-Stelle wiederherstellen** (back to where the last card interrupted the playlist) |

Keep the app open in the foreground: it is what returns to the playlist when a
song ends. If it is closed or in the background, the song repeats until the app
is back. The screen stays on automatically while the
app is open.

Accepted QR contents:

- `https://open.spotify.com/track/<id>`, also with `?si=…` and locale segments such as `/intl-de/`
- `spotify:track:<id>`
- `?t=<id>`, bare or as the query of any URL
- Links of the original board game's cards (`hitstergame.com/...`), if listed in `cards.json`

Anything else shows a friendly "Kein Spotify-Song" message.

### `cards.json` (optional)

Cards of the board game carry a link with a card ID instead of a Spotify link.
To use them, copy [`cards.example.json`](cards.example.json) to `cards.json` next
to `index.html` and list each card: the key is the link's path, lower case,
without slashes at either end.

```json
{
  "de/00118": { "uri": "spotify:track:4uLU6hMCjMI75M1A2tKUQC" }
}
```

Unknown game cards show "Karte unbekannt".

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

- **Queue detection is a heuristic** (see "Rounds"). With shuffle, songs queued
  by hand that are also in the playlist are not recognised. At the very end of a
  playlist that does not repeat, autoplay suggestions may be mistaken for
  hand-queued songs. Only the first ~20 queue entries are visible to the API.
- **Interrupted song from the queue:** if a hand-queued song was playing when the
  card was scanned, the playlist cannot resume at it and starts from the top.
- **Track relinking.** If Spotify substitutes a regional version of a track, the
  app accepts it via `linked_from`.
- **Song end needs the app in the foreground** (see "Rounds"). The return
  happens about 0.7 s before the end (plus the crossfade), so the very end of
  the song is cut off.
- **Seeking the card song back to its very beginning** in the Spotify app looks
  like the song having started over, and ends the round. Seeking to anywhere
  else is fine, including to the last seconds.

## Privacy

Everything stays on the device: the Client ID, OAuth tokens, the last used
device and the running round live in `localStorage` under the `music-scanner:` prefix. **Abmelden** in
the settings removes all of it. The app talks only to `accounts.spotify.com` and
`api.spotify.com`.
