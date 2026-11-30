/**
 * Small persistent event log for diagnosing playback behaviour on the real
 * device, where no developer console is at hand. Shown in the settings.
 *
 * Callers log IDs, URIs, numbers and error codes only, never track names.
 *
 * @module core/diagnostics
 */

/** @typedef {import('../storage/json-store.js').JsonStore} JsonStore */
/** @typedef {Record<string, string | number | boolean | null | undefined>} Details */

/**
 * @typedef {object} Entry
 * @property {number} at Epoch milliseconds.
 * @property {string} event
 * @property {Details} details
 */

/**
 * @typedef {object} Logger
 * @property {(event: string, details?: Details) => void} add
 */

/** A logger that discards everything; the default where no log is wired in. */
export const NO_LOG = /** @type {Logger} */ ({ add() {} });

const STORAGE_KEY = 'diagnostics';

export class DiagnosticsLog {
  #store;
  #max;
  #now;
  /** @type {Entry[]} */
  #entries;

  /**
   * @param {object} deps
   * @param {JsonStore} deps.store Persists the log, so it survives the app being closed.
   * @param {number} [deps.max] Oldest entries are dropped beyond this.
   * @param {() => number} [deps.now]
   */
  constructor({ store, max = 300, now = Date.now }) {
    this.#store = store;
    this.#max = max;
    this.#now = now;
    this.#entries = store.get(STORAGE_KEY) ?? [];
  }

  /**
   * @param {string} event Short dotted name, e.g. `resume.start`.
   * @param {Details} [details]
   */
  add(event, details = {}) {
    this.#entries.push({ at: this.#now(), event, details });
    if (this.#entries.length > this.#max) this.#entries.splice(0, this.#entries.length - this.#max);
    this.#store.set(STORAGE_KEY, this.#entries);
  }

  clear() {
    this.#entries = [];
    this.#store.remove(STORAGE_KEY);
  }

  /** @returns {string} One line per entry, oldest first. */
  toText() {
    return this.#entries.map(formatEntry).join('\n');
  }
}

/** @param {Entry} entry */
function formatEntry({ at, event, details }) {
  const time = new Date(at).toLocaleTimeString('de-DE', { hour12: false });
  const fields = Object.entries(details)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${value}`);
  return [time, event, ...fields].join(' ');
}

/**
 * Describes a Spotify URI without revealing what it points to:
 * `spotify:playlist:37i9…` → `playlist:37i9`.
 *
 * @param {string | null | undefined} uri
 */
export function describeUri(uri) {
  if (!uri) return 'none';
  if (uri.endsWith(':collection')) return 'liked-songs';
  const [, kind, id = ''] = uri.split(':');
  return `${kind}:${id.slice(0, 4)}`;
}
