/**
 * Translates thrown errors into messages for the players.
 *
 * @module ui/error-messages
 */

import { CardError } from '../core/card.js';
import {
  AuthRequiredError,
  NoActiveDeviceError,
  PremiumRequiredError,
  RateLimitedError,
  RoundWarning,
  SpotifyApiError,
  TrackNotReachedError,
} from '../spotify/errors.js';
import { STRINGS } from './strings.js';

/**
 * @typedef {'choose-device' | 'settings' | 'retry-camera' | null} ErrorAction
 */

/**
 * @typedef {object} UserMessage
 * @property {string} title
 * @property {string} text
 * @property {ErrorAction} action Follow-up the UI should offer, if any.
 * @property {string} [detail] Technical hint for unexpected errors, so problems can be reported.
 */

const WARNINGS = {
  RESUMED_FROM_START: STRINGS.errors.resumedFromStart,
  QUEUE_NOT_RESTORED: STRINGS.errors.queueNotRestored,
  REPEAT_NOT_SET: STRINGS.errors.repeatNotSet,
};

/**
 * @param {unknown} error
 * @returns {UserMessage}
 */
export function describeError(error) {
  const { errors } = STRINGS;
  if (error instanceof CardError) return { ...(error.reason === 'unknown-card' ? errors.unknownCard : errors.invalidCode), action: null };
  if (error instanceof RoundWarning) return { ...WARNINGS[error.code], action: null };
  if (error instanceof NoActiveDeviceError) return { ...errors.noDevice, action: 'choose-device' };
  if (error instanceof PremiumRequiredError) return { ...errors.premium, action: null };
  if (error instanceof RateLimitedError) return { ...errors.rateLimited, action: null };
  if (error instanceof AuthRequiredError) return { ...errors.auth, action: 'settings' };
  if (error instanceof TrackNotReachedError) return { ...errors.notReached, action: null };
  if (error instanceof SpotifyApiError && error.status === 403) return { ...errors.forbidden, action: 'settings' };
  // fetch() rejects with a TypeError ("Failed to fetch") when the network is
  // unreachable. Other TypeErrors are bugs and must not pose as network issues.
  if (error instanceof TypeError && /fetch|network/i.test(error.message)) return { ...errors.network, action: null };
  if (error instanceof DOMException) return describeCameraError(error);
  return { ...errors.unknown, action: null, detail: technicalDetail(error) };
}

/**
 * Short technical description of an unexpected error. Spotify error messages
 * describe the failed command, never the track, so this is safe to show.
 *
 * @param {unknown} error
 */
export function technicalDetail(error) {
  if (error instanceof SpotifyApiError) {
    return [error.status, error.reason, error.message].filter(Boolean).join(' · ');
  }
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

/** @param {DOMException} error */
function describeCameraError(error) {
  const { errors } = STRINGS;
  switch (error.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return { ...errors.cameraDenied, action: /** @type {ErrorAction} */ ('retry-camera') };
    case 'NotSupportedError':
      return { ...errors.unsupported, action: null };
    default:
      return { ...errors.cameraUnavailable, action: /** @type {ErrorAction} */ ('retry-camera') };
  }
}
