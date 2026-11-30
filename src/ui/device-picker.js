/**
 * Modal bottom sheet listing the available Spotify Connect devices.
 * Shared by the settings screen and the game screen.
 *
 * @module ui/device-picker
 */

import { collectRefs } from './dom.js';
import { STRINGS } from './strings.js';

/** @typedef {import('../spotify/player-api.js').Device} Device */

/** Device types Spotify reports, mapped to friendlier German labels. */
const TYPE_LABELS = /** @type {Record<string, string>} */ ({
  Computer: 'Computer',
  Smartphone: 'Smartphone',
  Tablet: 'Tablet',
  Speaker: 'Lautsprecher',
  TV: 'Fernseher',
  AVR: 'Receiver',
  STB: 'TV-Box',
  AudioDongle: 'Audio-Stick',
  GameConsole: 'Spielkonsole',
  CastVideo: 'Chromecast',
  CastAudio: 'Chromecast Audio',
  Automobile: 'Auto',
});

export class DevicePicker {
  #dialog;
  #refs;
  #listDevices;
  /** @type {Device | null} */
  #selection = null;
  /** @type {((device: Device | null) => void) | null} */
  #resolve = null;

  /**
   * @param {object} deps
   * @param {HTMLDialogElement} deps.dialog
   * @param {() => Promise<Device[]>} deps.listDevices
   */
  constructor({ dialog, listDevices }) {
    this.#dialog = dialog;
    this.#listDevices = listDevices;
    this.#refs = collectRefs(dialog, /** @type {const} */ (['intro', 'list', 'refresh']));

    this.#refs.refresh.addEventListener('click', () => this.#load());
    this.#dialog.addEventListener('close', () => {
      this.#resolve?.(this.#selection);
      this.#resolve = null;
    });
    // Tapping the backdrop closes the sheet, as on native Android sheets.
    this.#dialog.addEventListener('click', (event) => {
      if (event.target === this.#dialog) this.#dialog.close();
    });
  }

  /**
   * Opens the sheet and waits for the user's choice.
   *
   * @param {object} [options]
   * @param {'manual' | 'no-active-device'} [options.reason] Adjusts the intro text.
   * @returns {Promise<Device | null>} The chosen device, or `null` if cancelled.
   */
  pick({ reason = 'manual' } = {}) {
    if (this.#dialog.open) this.#dialog.close();
    this.#selection = null;
    this.#refs.intro.textContent =
      reason === 'no-active-device' ? STRINGS.devices.introNoActive : STRINGS.devices.introManual;

    const choice = new Promise((resolve) => {
      this.#resolve = resolve;
    });
    this.#dialog.showModal();
    void this.#load();
    return /** @type {Promise<Device | null>} */ (choice);
  }

  async #load() {
    this.#renderMessage(STRINGS.devices.loading);
    try {
      const devices = await this.#listDevices();
      if (devices.length === 0) this.#renderMessage(STRINGS.devices.empty);
      else this.#renderDevices(devices);
    } catch {
      this.#renderMessage(STRINGS.devices.loadFailed);
    }
  }

  /** @param {string} text */
  #renderMessage(text) {
    const item = document.createElement('li');
    item.className = 'device-list__message';
    item.textContent = text;
    this.#refs.list.replaceChildren(item);
  }

  /** @param {Device[]} devices */
  #renderDevices(devices) {
    const items = devices.map((device) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'device';
      button.disabled = device.isRestricted;
      button.addEventListener('click', () => {
        this.#selection = device;
        this.#dialog.close();
      });

      const name = document.createElement('span');
      name.className = 'device__name';
      name.textContent = device.name;

      const meta = document.createElement('span');
      meta.className = 'device__meta';
      const status = device.isRestricted
        ? STRINGS.devices.restricted
        : device.isActive
          ? STRINGS.devices.active
          : '';
      meta.textContent = [TYPE_LABELS[device.type] ?? device.type, status].filter(Boolean).join(' · ');

      button.append(name, meta);
      if (device.isActive) button.classList.add('device--active');

      const item = document.createElement('li');
      item.append(button);
      return item;
    });
    this.#refs.list.replaceChildren(...items);
  }
}
