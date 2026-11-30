/**
 * Extraction of Spotify track IDs from QR code payloads.
 *
 * Pure functions without browser dependencies, so they can be unit-tested in Node.
 *
 * @module core/track-id
 */

/** Spotify IDs are base62 strings with exactly 22 characters. */
const TRACK_ID = /^[A-Za-z0-9]{22}$/;
const SPOTIFY_URI = /^spotify:track:([A-Za-z0-9]{22})$/;
/** Matches `/track/<id>` with an optional locale segment such as `/intl-de`. */
const OPEN_SPOTIFY_PATH = /^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:embed\/)?track\/([A-Za-z0-9]{22})\/?$/i;
const OPEN_SPOTIFY_HOST = 'open.spotify.com';

/**
 * Extracts the track ID from a scanned QR payload.
 *
 * Accepted formats:
 * - `https://open.spotify.com/track/<id>` (with or without `?si=…` and a `/intl-xx/` segment)
 * - `spotify:track:<id>`
 * - `?t=<id>`, either bare or as the query string of any URL
 *
 * @param {string} payload Raw text decoded from the QR code.
 * @returns {string | null} The 22-character track ID, or `null` if the payload is not a track link.
 */
export function parseTrackId(payload) {
  if (typeof payload !== 'string') return null;
  const value = payload.trim();
  if (!value) return null;

  const uriMatch = SPOTIFY_URI.exec(value);
  if (uriMatch) return uriMatch[1];

  if (value.startsWith('?')) return fromQuery(new URLSearchParams(value));

  const url = tryParseUrl(value);
  if (!url) return null;

  if (url.hostname.toLowerCase() === OPEN_SPOTIFY_HOST) {
    const pathMatch = OPEN_SPOTIFY_PATH.exec(url.pathname);
    if (pathMatch) return pathMatch[1];
  }
  return fromQuery(url.searchParams);
}

/**
 * Builds the Spotify URI used by the playback endpoints.
 *
 * @param {string} trackId
 * @returns {string}
 */
export function toTrackUri(trackId) {
  return `spotify:track:${trackId}`;
}

/** @param {URLSearchParams} params */
function fromQuery(params) {
  const id = params.get('t');
  return id && TRACK_ID.test(id) ? id : null;
}

/** @param {string} value */
function tryParseUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}
