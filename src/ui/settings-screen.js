/**
 * Settings screen: Client ID, redirect URI, Spotify account and playback device.
 *
 * Everything entered here is stored on the device only.
 *
 * @module ui/settings-screen
 */

import { isValidClientId } from '../storage/settings-store.js';
import { collectRefs, setVisible } from './dom.js';
import { describeError } from './error-messages.js';
import { STRINGS } from './strings.js';

/** @typedef {import('../storage/settings-store.js').SettingsStore} SettingsStore */
/** @typedef {import('../spotify/auth.js').SpotifyAuth} SpotifyAuth */
/** @typedef {import('../game/playback-service.js').PlaybackService} PlaybackService */
/** @typedef {import('./device-picker.js').DevicePicker} DevicePicker */

const REFS = /** @type {const} */ ([
  'notice',
  'client-badge',
  'client-form',
  'client-input',
  'client-error',
  'redirect-uri',
  'copy-redirect',
  'account-badge',
  'login',
  'logout',
  'device-badge',
  'choose-device',
  'start',
  'reset',
]);

const COPY_FEEDBACK_MS = 2_000;

export class SettingsScreen {
  #root;
  #refs;
  #settings;
  #auth;
  #playback;
  #devicePicker;
  #onStartGame;
  #navigateTo;

  /**
   * @param {object} deps
   * @param {HTMLElement} deps.root
   * @param {SettingsStore} deps.settings
   * @param {SpotifyAuth} deps.auth
   * @param {PlaybackService} deps.playback
   * @param {DevicePicker} deps.devicePicker
   * @param {() => void} deps.onStartGame
   * @param {(url: string) => void} [deps.navigateTo] Leaves the app, used for the Spotify login.
   */
  constructor({ root, settings, auth, playback, devicePicker, onStartGame, navigateTo = (url) => location.assign(url) }) {
    this.#root = root;
    this.#refs = collectRefs(root, REFS);
    this.#settings = settings;
    this.#auth = auth;
    this.#playback = playback;
    this.#devicePicker = devicePicker;
    this.#onStartGame = onStartGame;
    this.#navigateTo = navigateTo;
    this.#bindEvents();
  }

  /**
   * @param {object} [options]
   * @param {string} [options.notice] Message shown on top, e.g. why the user ended up here.
   */
  show({ notice } = {}) {
    this.#showNotice(notice ?? null);
    this.#render();
    this.#root.hidden = false;
  }

  hide() {
    this.#root.hidden = true;
  }

  #bindEvents() {
    const refs = this.#refs;
    refs['client-form'].addEventListener('submit', (event) => {
      event.preventDefault();
      this.#saveClientId();
    });
    refs['client-input'].addEventListener('input', () => setVisible(refs['client-error'], false));
    refs['copy-redirect'].addEventListener('click', () => this.#copyRedirectUri());
    refs.login.addEventListener('click', () => this.#login());
    refs.logout.addEventListener('click', () => {
      this.#auth.logout();
      this.#render();
    });
    refs['choose-device'].addEventListener('click', () => this.#chooseDevice());
    refs.start.addEventListener('click', () => this.#onStartGame());
    refs.reset.addEventListener('click', () => this.#reset());
  }

  #render() {
    const refs = this.#refs;
    const clientId = this.#settings.getClientId();
    const loggedIn = this.#auth.isLoggedIn();
    const device = this.#settings.getDevice();

    const input = /** @type {HTMLInputElement} */ (refs['client-input']);
    if (document.activeElement !== input) input.value = clientId ?? '';
    refs['redirect-uri'].textContent = this.#auth.redirectUri;

    setBadge(refs['client-badge'], clientId ? STRINGS.badges.done : STRINGS.badges.missing, Boolean(clientId));
    setBadge(refs['account-badge'], loggedIn ? STRINGS.badges.loggedIn : STRINGS.badges.loggedOut, loggedIn);
    setBadge(refs['device-badge'], device?.name ?? STRINGS.badges.noDevice, Boolean(device));

    setVisible(refs.login, !loggedIn);
    setVisible(refs.logout, loggedIn);
    /** @type {HTMLButtonElement} */ (refs.login).disabled = !clientId;
    /** @type {HTMLButtonElement} */ (refs['choose-device']).disabled = !loggedIn;
    /** @type {HTMLButtonElement} */ (refs.start).disabled = !loggedIn;
  }

  #saveClientId() {
    const input = /** @type {HTMLInputElement} */ (this.#refs['client-input']);
    const value = input.value.trim().toLowerCase();
    if (!isValidClientId(value)) {
      setVisible(this.#refs['client-error'], true);
      return;
    }
    // Tokens are bound to the Client ID that issued them.
    if (value !== this.#settings.getClientId()) this.#auth.logout();
    this.#settings.setClientId(value);
    input.blur();
    this.#render();
  }

  async #copyRedirectUri() {
    const button = this.#refs['copy-redirect'];
    try {
      await navigator.clipboard.writeText(this.#auth.redirectUri);
      button.textContent = STRINGS.settings.copied;
      setTimeout(() => (button.textContent = STRINGS.settings.copy), COPY_FEEDBACK_MS);
    } catch {
      // Clipboard can be unavailable (e.g. permissions); select the text for manual copying.
      getSelection()?.selectAllChildren(this.#refs['redirect-uri']);
    }
  }

  async #login() {
    try {
      this.#navigateTo(await this.#auth.createLoginUrl());
    } catch (error) {
      this.#showNotice(describeError(error).text);
    }
  }

  async #chooseDevice() {
    const device = await this.#devicePicker.pick();
    if (!device) return;
    try {
      await this.#playback.selectDevice(device);
      this.#showNotice(null);
    } catch (error) {
      this.#showNotice(describeError(error).text);
    }
    this.#render();
  }

  #reset() {
    if (!confirm(STRINGS.settings.resetConfirm)) return;
    this.#auth.logout();
    this.#settings.clear();
    this.#showNotice(null);
    this.#render();
  }

  /** @param {string | null} text */
  #showNotice(text) {
    this.#refs.notice.textContent = text ?? '';
    setVisible(this.#refs.notice, Boolean(text));
  }
}

/**
 * @param {HTMLElement} badge
 * @param {string} text
 * @param {boolean} ok
 */
function setBadge(badge, text, ok) {
  badge.textContent = text;
  badge.dataset.state = ok ? 'ok' : 'todo';
}
