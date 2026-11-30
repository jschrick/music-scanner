/**
 * Game screen view: camera feed, controls and full-screen feedback overlay.
 *
 * Purely presentational. It renders state it is given and reports user
 * intents through callbacks; all decisions live in the GameController.
 *
 * @module ui/game-view
 */

import { collectRefs, setVisible } from './dom.js';
import { STRINGS } from './strings.js';

const REFS = /** @type {const} */ ([
  'video',
  'hint',
  'device-name',
  'open-settings',
  'toggle-pause',
  'toggle-pause-icon',
  'toggle-pause-label',
  'replay',
  'choose-device',
  'overlay',
  'overlay-title',
  'overlay-text',
  'overlay-action',
]);

/**
 * @typedef {object} GameIntents
 * @property {() => void} onTogglePause
 * @property {() => void} onReplay
 * @property {() => void} onChooseDevice
 * @property {() => void} onOpenSettings
 */

/**
 * @typedef {object} OverlayMessage
 * @property {string} title
 * @property {string} text
 * @property {string} [actionLabel] Shows a button that resolves the overlay with `'action'`.
 * @property {number} [autoHideMs] Dismisses the overlay automatically after this delay.
 */

/** @typedef {'action' | 'dismiss'} OverlayResult */

export class GameView {
  #root;
  #refs;
  /** @type {((result: OverlayResult) => void) | null} */
  #resolveOverlay = null;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  #autoHideTimer;

  /** @param {HTMLElement} root */
  constructor(root) {
    this.#root = root;
    this.#refs = collectRefs(root, REFS);

    this.#refs['overlay-action'].addEventListener('click', (event) => {
      event.stopPropagation();
      this.#settleOverlay('action');
    });
    this.#refs.overlay.addEventListener('click', () => {
      if (this.#refs.overlay.dataset.state === 'error') this.#settleOverlay('dismiss');
    });
  }

  get video() {
    return /** @type {HTMLVideoElement} */ (this.#refs.video);
  }

  /** @param {GameIntents} intents */
  bind(intents) {
    this.#refs['toggle-pause'].addEventListener('click', intents.onTogglePause);
    this.#refs.replay.addEventListener('click', intents.onReplay);
    this.#refs['choose-device'].addEventListener('click', intents.onChooseDevice);
    this.#refs['open-settings'].addEventListener('click', intents.onOpenSettings);
  }

  show() {
    this.#root.hidden = false;
  }

  hide() {
    this.hideOverlay();
    this.#root.hidden = true;
  }

  /** @param {string | null} name */
  setDeviceName(name) {
    this.#refs['device-name'].textContent = name ?? STRINGS.game.noDevice;
  }

  /** @param {boolean | null} isPlaying `null` if unknown. */
  setPlaying(isPlaying) {
    const showResume = isPlaying === false;
    this.#refs['toggle-pause-icon'].setAttribute('href', showResume ? '#icon-play' : '#icon-pause');
    this.#refs['toggle-pause-label'].textContent = showResume ? STRINGS.game.resume : STRINGS.game.pause;
  }

  /** @param {boolean} enabled */
  setReplayEnabled(enabled) {
    /** @type {HTMLButtonElement} */ (this.#refs.replay).disabled = !enabled;
  }

  /** @param {boolean} scanning Whether the camera hint should be visible. */
  setScanning(scanning) {
    setVisible(this.#refs.hint, scanning);
  }

  showBusy() {
    this.#showOverlay('busy', STRINGS.game.busy, '');
  }

  showPlaying() {
    this.#showOverlay('playing', STRINGS.game.playing, '');
  }

  /**
   * Shows an error and waits until the user dismisses it or taps the action.
   *
   * @param {OverlayMessage} message
   * @returns {Promise<OverlayResult>}
   */
  showError({ title, text, actionLabel, autoHideMs }) {
    this.#showOverlay('error', title, text, actionLabel);
    const result = new Promise((resolve) => {
      this.#resolveOverlay = resolve;
    });
    if (autoHideMs) this.#autoHideTimer = setTimeout(() => this.#settleOverlay('dismiss'), autoHideMs);
    return /** @type {Promise<OverlayResult>} */ (result);
  }

  hideOverlay() {
    this.#settleOverlay('dismiss');
  }

  /**
   * @param {'busy' | 'playing' | 'error'} state
   * @param {string} title
   * @param {string} text
   * @param {string} [actionLabel]
   */
  #showOverlay(state, title, text, actionLabel) {
    this.#settleOverlay('dismiss');
    const refs = this.#refs;
    refs['overlay-title'].textContent = title;
    refs['overlay-text'].textContent = text;
    refs['overlay-action'].textContent = actionLabel ?? '';
    setVisible(refs['overlay-action'], Boolean(actionLabel));
    refs.overlay.dataset.state = state;
  }

  /** @param {OverlayResult} result */
  #settleOverlay(result) {
    clearTimeout(this.#autoHideTimer);
    this.#refs.overlay.dataset.state = 'hidden';
    const resolve = this.#resolveOverlay;
    this.#resolveOverlay = null;
    resolve?.(result);
  }
}
