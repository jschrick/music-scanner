/**
 * Turns a scanned QR payload into the song it stands for.
 *
 * Two kinds of cards are understood:
 * - home-made cards carrying a Spotify track link (see {@link parseTrackId})
 * - cards of the original board game, whose QR code holds a link to the
 *   game's website with a card ID instead of a Spotify link. They are
 *   resolved through an optional mapping (`cards.json`).
 *
 * Pure functions without browser dependencies.
 *
 * @module core/card
 */

import { parseTrackId, toTrackUri } from './track-id.js';

/**
 * @typedef {object} Card
 * @property {string} uri `spotify:track:<id>`
 */

/**
 * Card ID → song. Keys are the card link's path without slashes at either
 * end, lower case, e.g. `de/00118` for `http://www.hitstergame.com/de/00118`.
 *
 * @typedef {Record<string, { uri: string }>} CardMapping
 */

/** @typedef {'invalid' | 'unknown-card'} CardErrorReason */

/** The QR code is not a song card, or a game card missing from the mapping. */
export class CardError extends Error {
  /**
   * @param {CardErrorReason} reason
   * @param {string} [cardId]
   */
  constructor(reason, cardId) {
    super(reason === 'unknown-card' ? `Card ${cardId} is not in the mapping` : 'QR code is not a song card');
    this.name = 'CardError';
    this.reason = reason;
    this.cardId = cardId;
  }
}

const GAME_HOST = /(^|\.)hitstergame\.com$/i;
const TRACK_URI = /^spotify:track:[A-Za-z0-9]{22}$/;

/**
 * @param {string} payload Raw text decoded from the QR code.
 * @param {CardMapping} [mapping]
 * @returns {Card}
 * @throws {CardError}
 */
export function parseCard(payload, mapping = {}) {
  const trackId = parseTrackId(payload);
  if (trackId) return { uri: toTrackUri(trackId) };

  const cardId = gameCardId(payload);
  if (!cardId) throw new CardError('invalid');

  const entry = Object.hasOwn(mapping, cardId) ? mapping[cardId] : undefined;
  if (!entry || !TRACK_URI.test(entry.uri)) throw new CardError('unknown-card', cardId);
  return { uri: entry.uri };
}

/**
 * @param {string} payload
 * @returns {string | null} e.g. `de/00118`
 */
export function gameCardId(payload) {
  if (typeof payload !== 'string') return null;
  let url;
  try {
    url = new URL(payload.trim());
  } catch {
    return null;
  }
  if (!GAME_HOST.test(url.hostname)) return null;
  const id = url.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  return id || null;
}
