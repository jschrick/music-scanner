/**
 * Small async helpers.
 *
 * @module core/async
 */

/**
 * Resolves after the given delay.
 *
 * @param {number} ms
 * @returns {Promise<void>}
 */
export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
