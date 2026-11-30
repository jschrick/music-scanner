/**
 * Proof Key for Code Exchange (RFC 7636) helpers.
 *
 * @module spotify/pkce
 */

const VERIFIER_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';

/**
 * Creates a cryptographically random string from the RFC 7636 "unreserved" charset.
 *
 * @param {number} [length] Between 43 and 128 per the spec.
 * @returns {string}
 */
export function createRandomString(length = 64) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  // 66 symbols do not divide 256 evenly; the slight bias is irrelevant for a 64-char secret.
  return Array.from(bytes, (byte) => VERIFIER_CHARSET[byte % VERIFIER_CHARSET.length]).join('');
}

/**
 * Derives the S256 code challenge for a verifier.
 *
 * @param {string} verifier
 * @returns {Promise<string>} base64url-encoded SHA-256 digest without padding.
 */
export async function createCodeChallenge(verifier) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64UrlEncode(new Uint8Array(digest));
}

/** @param {Uint8Array} bytes */
function base64UrlEncode(bytes) {
  const binary = String.fromCharCode(...bytes);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
