/**
 * Game screen view with two modes:
 *
 * - **camera**  – live camera with a viewfinder, open only while scanning
 * - **playing** – a "now playing" stage (never the actual song) with pause
 *                 and "next card" buttons
 *
 * plus a busy/error overlay on top of either. Purely presentational: it
 * renders what it is told and reports user intents through callbacks.
 *
 * @module ui/game-view
 */

import { Confetti } from './confetti.js';
import { collectRefs, setVisible } from './dom.js';
import { STRINGS } from './strings.js';

const REFS = /** @type {const} */ ([
  'camera-view',
  'video',
  'close-camera',
  'camera-settings',
  'playing-view',
  'confetti',
  'brand',
  'playing-settings',
  'disc',
  'disc-label',
  'playing-title',
  'playing-prompt',
  'toggle-pause',
  'toggle-pause-icon',
  'toggle-pause-label',
  'scan-other',
  'next-card',
  'next-card-label',
  'overlay',
  'overlay-title',
  'overlay-text',
  'overlay-detail',
  'overlay-action',
]);

/**
 * @typedef {object} GameIntents
 * @property {() => void} onScanOther Scan another card without ending the round.
 * @property {() => void} onNextCard Ends the round and scans the next card.
 * @property {() => void} onCloseCamera
 * @property {() => void} onTogglePause
 * @property {() => void} onOpenSettings
 */

/**
 * @typedef {object} OverlayMessage
 * @property {string} title
 * @property {string} text
 * @property {string} [actionLabel] Shows a button that resolves the overlay with `'action'`.
 * @property {number} [autoHideMs] Dismisses the overlay automatically after this delay.
 * @property {string} [detail] Small technical line for unexpected errors.
 */

/** @typedef {'action' | 'dismiss'} OverlayResult */

export class GameView {
  #root;
  #refs;
  #confetti;
  /** @type {((result: OverlayResult) => void) | null} */
  #resolveOverlay = null;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  #autoHideTimer;

  /** @param {HTMLElement} root */
  constructor(root) {
    this.#root = root;
    this.#refs = collectRefs(root, REFS);
    this.#confetti = new Confetti(/** @type {HTMLCanvasElement} */ (this.#refs.confetti));

    this.#refs.brand.textContent = `${STRINGS.event.badge} · ${STRINGS.event.title}`;
    this.#refs['disc-label'].textContent = STRINGS.event.badge;
    this.#refs['playing-prompt'].textContent = STRINGS.game.playingPrompt;
    this.#refs['scan-other'].textContent = STRINGS.game.scanOther;
    this.#refs['next-card-label'].textContent = STRINGS.game.nextCard;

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
    const refs = this.#refs;
    refs['scan-other'].addEventListener('click', intents.onScanOther);
    refs['next-card'].addEventListener('click', intents.onNextCard);
    refs['close-camera'].addEventListener('click', intents.onCloseCamera);
    refs['toggle-pause'].addEventListener('click', intents.onTogglePause);
    refs['camera-settings'].addEventListener('click', intents.onOpenSettings);
    refs['playing-settings'].addEventListener('click', intents.onOpenSettings);
  }

  show() {
    this.#root.hidden = false;
  }

  hide() {
    this.hideOverlay();
    this.#confetti.clear();
    this.#root.hidden = true;
  }

  /**
   * @param {object} options
   * @param {boolean} options.canClose Whether there is a "now playing" view to return to.
   */
  showCamera({ canClose }) {
    this.#confetti.clear();
    setVisible(this.#refs['close-camera'], canClose);
    setVisible(this.#refs['playing-view'], false);
    setVisible(this.#refs['camera-view'], true);
  }

  /**
   * @param {object} [options]
   * @param {boolean} [options.celebrate] Fire confetti, e.g. right after a successful scan.
   */
  showPlaying({ celebrate = false } = {}) {
    setVisible(this.#refs['camera-view'], false);
    setVisible(this.#refs['playing-view'], true);
    if (celebrate) this.#confetti.burst();
  }

  /** @param {boolean | null} isPlaying `null` if unknown; treated like playing. */
  setPlaying(isPlaying) {
    const paused = isPlaying === false;
    const refs = this.#refs;
    refs['playing-title'].textContent = paused ? STRINGS.game.pausedTitle : STRINGS.game.playingTitle;
    refs['toggle-pause-icon'].setAttribute('href', paused ? '#icon-play' : '#icon-pause');
    refs['toggle-pause-label'].textContent = paused ? STRINGS.game.resume : STRINGS.game.pause;
    refs.disc.dataset.paused = String(paused);
  }

  showBusy() {
    this.#showOverlay('busy', STRINGS.game.busy, '');
    setVisible(this.#refs['overlay-detail'], false);
  }

  /**
   * Shows an error and waits until the user dismisses it or taps the action.
   *
   * @param {OverlayMessage} message
   * @returns {Promise<OverlayResult>}
   */
  showError({ title, text, actionLabel, autoHideMs, detail }) {
    this.#showOverlay('error', title, text, actionLabel);
    this.#refs['overlay-detail'].textContent = detail ?? '';
    setVisible(this.#refs['overlay-detail'], Boolean(detail));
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
   * @param {'busy' | 'error'} state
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
