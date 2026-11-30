/**
 * Game flow:
 *
 *   camera ──scan──► play track ──► "now playing" view ──tap "scan next"──► camera
 *
 * QR detection only runs while the camera view is visible. The camera stream
 * itself stays open (hidden) for the whole game, so "scan next card" is
 * instant and never has to re-acquire the device; it is released when the
 * game is left or the app goes to the background. Coordinates scanner,
 * playback service and view, but knows nothing about DOM details or HTTP.
 *
 * @module game/game-controller
 */

import { parseTrackId } from '../core/track-id.js';
import { AuthRequiredError, NoActiveDeviceError } from '../spotify/errors.js';
import { describeError } from '../ui/error-messages.js';
import { STRINGS } from '../ui/strings.js';

/** @typedef {import('../ui/game-view.js').GameView} GameView */
/** @typedef {import('../ui/device-picker.js').DevicePicker} DevicePicker */
/** @typedef {import('../scanner/camera.js').Camera} Camera */
/** @typedef {import('../scanner/qr-scanner.js').QrScanner} QrScanner */
/** @typedef {import('../core/scan-gate.js').ScanGate} ScanGate */
/** @typedef {import('./playback-service.js').PlaybackService} PlaybackService */
/** @typedef {import('./resume-scheduler.js').ResumeScheduler} ResumeScheduler */
/** @typedef {'camera' | 'playing'} Mode */

const INVALID_CODE_DISPLAY_MS = 2_500;
const VIBRATION_PATTERN_MS = [80, 60, 120];

/** Button label for each follow-up an error can offer. */
const ACTION_LABELS = {
  'choose-device': STRINGS.game.chooseDevice,
  settings: STRINGS.game.toSettings,
  'retry-camera': STRINGS.game.retry,
};

export class GameController {
  #view;
  #camera;
  #scanner;
  #gate;
  #playback;
  #resumeScheduler;
  #devicePicker;
  #onOpenSettings;
  #active = false;
  /** @type {Mode} */
  #mode = 'camera';
  /** Serialises user actions so scans and button taps never interleave. */
  #busy = false;
  /** @type {WakeLockSentinel | null} */
  #wakeLock = null;

  /**
   * @param {object} deps
   * @param {GameView} deps.view
   * @param {Camera} deps.camera
   * @param {QrScanner} deps.scanner
   * @param {ScanGate} deps.gate
   * @param {PlaybackService} deps.playback
   * @param {ResumeScheduler} deps.resumeScheduler Returns to the playlist after each scanned song.
   * @param {DevicePicker} deps.devicePicker
   * @param {(notice?: string) => void} deps.onOpenSettings
   */
  constructor({ view, camera, scanner, gate, playback, resumeScheduler, devicePicker, onOpenSettings }) {
    this.#view = view;
    this.#camera = camera;
    this.#scanner = scanner;
    this.#gate = gate;
    this.#playback = playback;
    this.#resumeScheduler = resumeScheduler;
    this.#devicePicker = devicePicker;
    this.#onOpenSettings = onOpenSettings;

    view.bind({
      onOpenCamera: () => void this.#enterCameraMode(),
      onCloseCamera: () => void this.#enterPlayingMode({ celebrate: false }),
      onTogglePause: () => this.#runExclusive(() => this.#togglePause()),
      onOpenSettings: () => this.#onOpenSettings(),
    });
    document.addEventListener('visibilitychange', () => this.#onVisibilityChange());
  }

  /**
   * Shows the game screen. Opens the camera, unless a song is already
   * running from earlier in this session.
   */
  async start() {
    if (this.#active) return;
    this.#active = true;
    this.#view.show();
    await this.#acquireWakeLock();
    if (this.#playback.hasPlayedTrack) await this.#enterPlayingMode({ celebrate: false });
    else await this.#enterCameraMode();
  }

  /** Hides the game and releases camera and wake lock. */
  stop() {
    this.#active = false;
    this.#stopScanning();
    void this.#wakeLock?.release();
    this.#wakeLock = null;
    this.#view.hide();
  }

  async #enterCameraMode() {
    this.#mode = 'camera';
    this.#view.showCamera({ canClose: this.#playback.hasPlayedTrack });
    await this.#startScanning();
  }

  /** @param {{ celebrate: boolean }} options */
  async #enterPlayingMode({ celebrate }) {
    this.#mode = 'playing';
    this.#scanner.stop();
    this.#view.showPlaying({ celebrate });
    await this.#refreshPlayState();
  }

  async #startScanning() {
    try {
      await this.#scanner.ensureSupported();
      await this.#camera.start();
    } catch (error) {
      if (this.#active) await this.#reportError(error);
      return;
    }
    // The user may have navigated away while the camera permission prompt was open.
    if (!this.#active || this.#mode !== 'camera' || document.hidden) {
      this.#camera.stop();
      return;
    }
    this.#scanner.start((payload) => this.#onScan(payload));
  }

  #stopScanning() {
    this.#scanner.stop();
    this.#camera.stop();
  }

  /** @param {string} payload */
  #onScan(payload) {
    if (this.#busy || !this.#gate.tryAccept(payload)) return;
    void this.#runExclusive(() => this.#playScannedCode(payload));
  }

  /** @param {string} payload */
  async #playScannedCode(payload) {
    const trackId = parseTrackId(payload);
    if (!trackId) {
      await this.#view.showError({ ...STRINGS.errors.invalidCode, autoHideMs: INVALID_CODE_DISPLAY_MS });
      return;
    }

    this.#view.showBusy();
    await this.#withDevicePrompt(() => this.#playback.playTrack(trackId));
    this.#resumeScheduler.kick();
    navigator.vibrate?.(VIBRATION_PATTERN_MS);
    this.#view.hideOverlay();
    this.#view.setPlaying(true);
    await this.#enterPlayingMode({ celebrate: true });
  }

  async #togglePause() {
    const isPlaying = await this.#withDevicePrompt(() => this.#playback.togglePause());
    this.#view.setPlaying(isPlaying);
  }

  /**
   * Runs an operation; if no device is active, lets the user pick one and retries once.
   *
   * @template T
   * @param {() => Promise<T>} operation
   * @returns {Promise<T>}
   */
  async #withDevicePrompt(operation) {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof NoActiveDeviceError)) throw error;
      this.#view.hideOverlay();
      const device = await this.#devicePicker.pick();
      if (!device) throw error;
      this.#view.showBusy();
      await this.#playback.selectDevice(device);
      return operation();
    }
  }

  /**
   * Ensures only one action runs at a time and that every failure ends up in
   * front of the user. Scanning is paused for the duration.
   *
   * @param {() => Promise<void>} action
   */
  async #runExclusive(action) {
    if (this.#busy) return;
    this.#busy = true;
    this.#scanner.pause();
    try {
      await action();
    } catch (error) {
      await this.#reportError(error);
    } finally {
      this.#busy = false;
      this.#scanner.resume();
    }
  }

  /** @param {unknown} error */
  async #reportError(error) {
    if (error instanceof AuthRequiredError) {
      this.#onOpenSettings(STRINGS.settings.loggedOutNotice);
      return;
    }
    const message = describeError(error);
    const actionLabel = message.action ? ACTION_LABELS[message.action] : STRINGS.game.ok;

    const result = await this.#view.showError({ title: message.title, text: message.text, actionLabel, detail: message.detail });
    if (result !== 'action') return;

    if (message.action === 'settings') {
      this.#onOpenSettings();
    } else if (message.action === 'retry-camera') {
      await this.#startScanning();
    } else if (message.action === 'choose-device') {
      const device = await this.#devicePicker.pick();
      if (device) await this.#playback.selectDevice(device).catch((e) => this.#reportError(e));
    }
  }

  /** Syncs the pause button with Spotify. Best effort; failures keep the current display. */
  async #refreshPlayState() {
    try {
      this.#view.setPlaying(await this.#playback.isPlaying());
    } catch {
      this.#view.setPlaying(null);
    }
  }

  async #acquireWakeLock() {
    try {
      this.#wakeLock = (await navigator.wakeLock?.request('screen')) ?? null;
    } catch {
      // Not critical: the screen may just dim during long rounds.
    }
  }

  #onVisibilityChange() {
    if (!this.#active) return;
    if (document.hidden) {
      this.#stopScanning();
      return;
    }
    // The wake lock is released automatically when the page is hidden.
    void this.#acquireWakeLock();
    // In playing mode the camera is re-acquired lazily on "scan next card".
    if (this.#mode === 'camera') void this.#startScanning();
    else void this.#refreshPlayState();
  }
}
