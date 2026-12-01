/**
 * Telling hand-queued songs apart from the playlist in Spotify's queue.
 *
 * `GET /me/player/queue` returns one flat list (about 20 entries, no paging):
 * songs queued by hand first, then the upcoming playlist songs, possibly
 * followed by autoplay/radio. There is no flag saying which is which, and the
 * Web API can neither clear nor reorder the queue, only append to it.
 *
 * Pure functions without browser dependencies.
 *
 * @module core/queue
 */

/**
 * @typedef {object} QueueSnapshot
 * @property {string[]} playlistUris The playlist's items in playlist order.
 * @property {string | null} currentUri The item that was playing.
 * @property {string[]} queueUris What the queue endpoint returned, in order.
 * @property {boolean} shuffle Playlist order unknown when shuffling.
 * @property {boolean} repeatContext After the last item the playlist starts over.
 */

/**
 * Picks the songs that were queued by hand.
 *
 * In playlist order, everything before the next playlist song is manual.
 * When that order is unknown (shuffle, the current song is not part of the
 * playlist, or the playlist is at its end), every entry that is not in the
 * playlist counts as manual. Hand-queued songs that are also in the playlist
 * are then missed, and autoplay songs after the playlist's end are mistaken
 * for manual ones; both are accepted trade-offs.
 *
 * @param {QueueSnapshot} snapshot
 * @returns {string[]} The manual songs, in queue order.
 */
export function findManualQueue({ playlistUris, currentUri, queueUris, shuffle, repeatContext }) {
  if (!shuffle && currentUri) {
    const index = playlistUris.indexOf(currentUri);
    const next = index < 0 ? undefined : (playlistUris[index + 1] ?? (repeatContext ? playlistUris[0] : undefined));
    if (next) {
      const end = queueUris.indexOf(next);
      // Not found: the visible part of the queue consists of manual songs only.
      return end < 0 ? [...queueUris] : queueUris.slice(0, end);
    }
  }
  const inPlaylist = new Set(playlistUris);
  return queueUris.filter((uri) => !inPlaylist.has(uri));
}

/**
 * Determines which remembered manual songs are no longer at the front of the
 * queue. Songs still there are not queued again, so nothing is duplicated if
 * Spotify kept the queue.
 *
 * @param {string[]} manualUris Remembered manual songs, in their original order.
 * @param {string[]} queueUris The queue now.
 * @returns {string[]} The songs to queue again, in their original order.
 */
export function missingFromFront(manualUris, queueUris) {
  const front = queueUris.slice(0, manualUris.length);
  const missing = [];
  for (const uri of manualUris) {
    const at = front.indexOf(uri);
    if (at >= 0) front.splice(at, 1);
    else missing.push(uri);
  }
  return missing;
}
