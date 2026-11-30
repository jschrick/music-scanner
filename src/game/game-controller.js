/**
 * Game flow: scan → validate → play → confirm → scan again.
 *
 * Coordinates scanner, playback service and view. Knows nothing about DOM
 * details (that is the view's job) or HTTP (that is the playback service's).
 *
 * @module game/game-controller
 */

import { SCAN } from '../config.js';
import { sleep as defaultSleep } from '../core/async.js';
import { parseTrackId } from '../core/track-id.js';
import { AuthRequiredError, NoActiveDeviceError } from '../spotify/errors.js';
import { describeError } from '../ui/error-messages.js';
import { STRINGS } from '../ui/strings.js';

/** @typedef {import('../ui/game-view.js').GameView} GameView */
/** @typedef {import('../ui/device-picker.js').DevicePicker} DevicePicker */
/** @typedef {import('../scanner/camera.js').Camera} Camera */
/** @typedef {import('../scanner/qr-scanner.js').QrScanner} QrScanner */
/** @typedef {import('../core/scan-gate.js').ScanGate} ScanGate */
/** @typedef {import('../storage/settings-store.js').SettingsStore} SettingsStore */
/** @typedef {import('./playback-service.js').PlaybackService} PlaybackService */

const INVALID_CODE_DISPLAY_MS = 2_500;
/** Button label for each follow-up an error can offer. */
const ACTION_LABELS = {
  'choose-device': STRINGS.game.chooseDevice,
  settings: STRINGS.game.toSettings,
  'retry-camera': STRINGS.game.retry,
};
const VIBRATION_PATTERN_MS = 120;

export class GameController {
  #view;
  #camera;
  #scanner;
  #gate;
  #playback;
  #settings;
  #devicePicker;
  #onOpenSettings;
  #sleep;
  #active = false;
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
   * @param {SettingsStore} deps.settings
   * @param {DevicePicker} deps.devicePicker
   * @param {(notice?: string) => void} deps.onOpenSettings
   * @param {(ms: number) => Promise<void>} [deps.sleep]
   */
  constructor({ view, camera, scanner, gate, playback, settings, devicePicker, onOpenSettings, sleep = defaultSleep }) {
    this.#view = view;
    this.#camera = camera;
    this.#scanner = scanner;
    this.#gate = gate;
    this.#playback = playback;
    this.#settings = settings;
    this.#devicePicker = devicePicker;
    this.#onOpenSettings = onOpenSettings;
    this.#sleep = sleep;

    view.bind({
      onTogglePause: () => this.#runExclusive(() => this.#togglePause()),
      onReplay: () => this.#runExclusive(() => this.#replay()),
      onChooseDevice: () => this.#runExclusive(async () => void (await this.#chooseDevice('manual'))),
      onOpenSettings: () => this.#onOpenSettings(),
    });
    document.addEventListener('visibilitychange', () => this.#onVisibilityChange());
  }

  /** Shows the game screen and starts camera and scanning. */
  async start() {
    if (this.#active) return;
    this.#active = true;
    this.#view.setDeviceName(this.#settings.getDevice()?.name ?? null);
    this.#view.setReplayEnabled(this.#playback.hasLastTrack);
    this.#view.setPlaying(null);
    this.#view.show();
    void this.#refreshStatus();
    await this.#startScanning();
  }

  /** Stops scanning and releases camera and wake lock. */
  stop() {
    this.#active = false;
    this.#stopScanning();
    this.#view.hide();
  }

  async #startScanning() {
    try {
      await this.#scanner.ensureSupported();
      await this.#camera.start();
    } catch (error) {
      if (this.#active) await this.#reportError(error);
      return;
    }
    // The user may have left the game while the camera permission prompt was open.
    if (!this.#active || document.hidden) {
      this.#camera.stop();
      return;
    }
    this.#scanner.start((payload) => this.#onScan(payload));
    this.#view.setScanning(true);
    await this.#acquireWakeLock();
  }

  #stopScanning() {
    this.#scanner.stop();
    this.#camera.stop();
    this.#view.setScanning(false);
    void this.#wakeLock?.release();
    this.#wakeLock = null;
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
    navigator.vibrate?.(VIBRATION_PATTERN_MS);
    this.#view.setReplayEnabled(true);
    this.#view.setPlaying(true);
    this.#view.showPlaying();
    // The service may have activated the remembered device on the way.
    await Promise.all([this.#sleep(SCAN.cooldownMs), this.#refreshStatus()]);
    this.#view.hideOverlay();
  }

  async #togglePause() {
    const isPlaying = await this.#withDevicePrompt(() => this.#playback.togglePause());
    this.#view.setPlaying(isPlaying);
  }

  async #replay() {
    this.#view.showBusy();
    await this.#withDevicePrompt(() => this.#playback.replay());
    this.#view.setPlaying(true);
    this.#view.hideOverlay();
  }

  /**
   * @param {'manual' | 'no-active-device'} reason
   * @returns {Promise<boolean>} Whether a device was chosen.
   */
  async #chooseDevice(reason) {
    const device = await this.#devicePicker.pick({ reason });
    if (!device) return false;
    await this.#playback.selectDevice(device);
    this.#view.setDeviceName(device.name);
    return true;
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
      if (!(await this.#chooseDevice('no-active-device'))) throw error;
      this.#view.showBusy();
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

    const result = await this.#view.showError({ title: message.title, text: message.text, actionLabel });
    if (result !== 'action') return;

    if (message.action === 'settings') this.#onOpenSettings();
    else if (message.action === 'retry-camera') await this.#startScanning();
    else if (message.action === 'choose-device') await this.#chooseDevice('manual').catch((e) => this.#reportError(e));
  }

  /**
   * Shows which device is active and whether it plays. Best effort: the
   * indicator is informational, so failures are ignored.
   */
  async #refreshStatus() {
    try {
      const status = await this.#playback.getStatus();
      this.#view.setDeviceName(status.deviceName);
      this.#view.setPlaying(status.deviceName ? status.isPlaying : null);
    } catch {
      // Keep whatever is displayed.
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
    // Release the camera in the background and re-acquire it when the app returns.
    if (document.hidden) {
      this.#stopScanning();
    } else {
      void this.#refreshStatus();
      void this.#startScanning();
    }
  }
}
