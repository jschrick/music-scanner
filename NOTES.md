# Spotify behaviour to verify on a real device

The round logic ([`src/game/round-service.js`](src/game/round-service.js)) relies
on Spotify behaviour that is not documented. The code is written so that each
open question below is handled either way, but the answers decide which code
path runs and whether the heuristics hold. Check them once with the real speaker
and fill in the results.

**Status: not yet tested on a device.** Everything below is unverified.

How to observe: open *Einstellungen → Diagnose* in the app. Each round logs
`round.snapshot` (context, song, position, repeat, shuffle, queue length),
`round.playing`, `round.ended` and `queue.restored` (`manual=…`, `requeued=…`),
using shortened IDs only.

## 1. Is the hand-made queue kept across `play { uris }` and `play { context_uri }`?

1. Start the party playlist without shuffle. Queue two songs by hand (M1, M2).
2. Scan a card. In the Spotify app, look at the queue: are M1 and M2 still listed?
3. Tap **Playlist-Stelle wiederherstellen** in the settings. Check the queue again, and the
   diagnostics line `queue.restored`.

| Observation | Result |
|---|---|
| M1, M2 in the queue during the round | _open_ |
| M1, M2 in the queue after the return, before the app re-queues | _open_ |
| `queue.restored requeued=` | _open_ (expected `0` if Spotify keeps the queue, `2` if it drops it) |
| M1, M2 duplicated afterwards | _open_ (must be "no") |

If Spotify keeps the queue, re-queueing never happens and `ROUND.restoreQueue`
could be switched off to save the requests.

## 2. What does `GET /me/player/queue` return while repeat is on the card's song?

Look at the queue in the Spotify app during a round (it mirrors the endpoint),
or call the endpoint from the browser console.

| Observation | Result |
|---|---|
| The card's song repeated as first entries | _open_ |
| M1, M2 still at the front | _open_ |

Only relevant for the snapshot when a second card is scanned in a round. The
snapshot is not retaken then, so no code change is expected either way.

## 3. With shuffle on, are `offset.uri` and `position_ms` applied?

1. Turn shuffle on in Spotify, let a playlist song play for a minute.
2. Scan a card, then tap **Playlist-Stelle wiederherstellen** in the settings.

| Observation | Result |
|---|---|
| Same song resumes | _open_ |
| Same position (±2 s) | _open_ |
| Shuffle still on afterwards | _open_ |

If the offset is ignored with shuffle, a fix is to switch shuffle off before
`play` and on again afterwards (`#returnTo` in `round-service.js`); the
current code restores shuffle *before* `play`.

## 4. Further checks from the acceptance criteria

| Check | Result |
|---|---|
| Song starts within ~2 s after the scan (fade is 1 s) | _open_ |
| App in the foreground: playlist returns by itself at the card song's end, end not cut audibly | _open_ |
| App in the background: card song repeats, nothing else starts; returns once the app is back | _open_ |
| Reload mid-round, then the round end returns correctly | _open_ |
| Song added to the playlist during a round plays later | _open_ |
| Speaker without volume control (e.g. some Cast devices): no error | _open_ |
| `GET /playlists/{id}/items` answers 200 for the party playlist (owned or collaborative) | _open_ |
| Items carry the song under `item` (new) or `track` (old) | _open_ (both are accepted) |
