/**
 * Settings screen. Shows exactly one of three panels:
 *
 * 1. **setup** – no Client ID yet: enter it, then go straight to the Spotify login
 * 2. **login** – Client ID known but no session (e.g. token revoked): log in again
 * 3. **ready** – connected: start the game or log out
 *
 * When connected, it also offers a fallback that plays the playlist again
 * where the last card interrupted it.
 *
 * The Client ID is never displayed again once it is saved.
 *
 * @module ui/settings-screen
 */

import { isValidClientId } from '../storage/settings-store.js';
import { collectRefs, setVisible } from './dom.js';
import { describeError } from './error-messages.js';
import { STRINGS } from './strings.js';

/** @typedef {import('../storage/settings-store.js').SettingsStore} SettingsStore */
/** @typedef {import('../spotify/auth.js').SpotifyAuth} SpotifyAuth */

const REFS = /** @type {const} */ ([
  'event-badge',
  'event-title',
  'event-tagline',
  'notice',
  'panel-setup',
  'setup-intro',
  'client-input',
  'client-error',
  'panel-login',
  'login-intro',
  'login',
  'change-client',
  'panel-ready',
  'connected-label',
  'start',
  'logout',
  'restore-panel',
  'restore-intro',
  'restore',
  'diagnostics',
  'diag-log',
  'diag-copy',
  'diag-clear',
]);

export class SettingsScreen {
  #root;
  #refs;
  #settings;
  #auth;
  #onStartGame;
  #navigateTo;
  #log;
  #onRestoreContext;

  /**
   * @param {object} deps
   * @param {HTMLElement} deps.root
   * @param {SettingsStore} deps.settings
   * @param {SpotifyAuth} deps.auth
   * @param {import('../core/diagnostics.js').DiagnosticsLog} deps.log Shown in the "Diagnose" section.
   * @param {() => void} deps.onStartGame
   * @param {() => Promise<boolean>} deps.onRestoreContext Plays the last playlist position again; `false` if none is known.
   * @param {(url: string) => void} [deps.navigateTo] Leaves the app, used for the Spotify login.
   */
  constructor({ root, settings, auth, log, onStartGame, onRestoreContext, navigateTo = (url) => location.assign(url) }) {
    this.#log = log;
    this.#onRestoreContext = onRestoreContext;
    this.#root = root;
    this.#refs = collectRefs(root, REFS);
    this.#settings = settings;
    this.#auth = auth;
    this.#onStartGame = onStartGame;
    this.#navigateTo = navigateTo;
    this.#renderStaticTexts();
    this.#bindEvents();
  }

  /**
   * @param {object} [options]
   * @param {string} [options.notice] Message shown on top, e.g. why the user ended up here.
   */
  show({ notice } = {}) {
    this.#showNotice(notice ?? null);
    if (/** @type {HTMLDetailsElement} */ (this.#refs.diagnostics).open) this.#renderLog();
    this.#render();
    this.#root.hidden = false;
  }

  hide() {
    this.#root.hidden = true;
  }

  #renderStaticTexts() {
    const refs = this.#refs;
    refs['event-badge'].textContent = STRINGS.event.badge;
    refs['event-title'].textContent = STRINGS.event.title;
    refs['event-tagline'].textContent = STRINGS.event.tagline;
    refs['setup-intro'].textContent = STRINGS.settings.setupIntro;
    refs['login-intro'].textContent = STRINGS.settings.loginIntro;
    refs['connected-label'].textContent = STRINGS.settings.connected;
    refs['restore-intro'].textContent = STRINGS.settings.restoreIntro;
  }

  #bindEvents() {
    const refs = this.#refs;
    refs.diagnostics.addEventListener('toggle', () => this.#renderLog());
    refs['diag-clear'].addEventListener('click', () => {
      this.#log.clear();
      this.#renderLog();
    });
    refs['diag-copy'].addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(this.#log.toText());
        refs['diag-copy'].textContent = 'Kopiert ✓';
      } catch {
        getSelection()?.selectAllChildren(refs['diag-log']);
      }
    });
    refs['panel-setup'].addEventListener('submit', (event) => {
      event.preventDefault();
      void this.#saveClientIdAndLogin();
    });
    refs['client-input'].addEventListener('input', () => setVisible(refs['client-error'], false));
    refs.login.addEventListener('click', () => this.#login());
    refs['change-client'].addEventListener('click', () => this.#forgetEverything());
    refs.start.addEventListener('click', () => this.#onStartGame());
    refs.restore.addEventListener('click', () => void this.#restoreContext());
    refs.logout.addEventListener('click', () => {
      if (confirm(STRINGS.settings.resetConfirm)) this.#forgetEverything();
    });
  }

  #renderLog() {
    this.#refs['diag-log'].textContent = this.#log.toText() || '(leer)';
    this.#refs['diag-copy'].textContent = 'Kopieren';
  }

  #render() {
    const hasClientId = Boolean(this.#settings.getClientId());
    const loggedIn = this.#auth.isLoggedIn();
    setVisible(this.#refs['panel-setup'], !hasClientId);
    setVisible(this.#refs['panel-login'], hasClientId && !loggedIn);
    setVisible(this.#refs['panel-ready'], loggedIn);
    setVisible(this.#refs['restore-panel'], loggedIn);
  }

  async #restoreContext() {
    const button = /** @type {HTMLButtonElement} */ (this.#refs.restore);
    if (button.disabled) return;
    button.disabled = true;
    try {
      const restored = await this.#onRestoreContext();
      this.#showNotice(restored ? STRINGS.settings.restoreDone : STRINGS.settings.restoreNothing);
    } catch (error) {
      this.#showNotice(describeError(error).text);
    } finally {
      button.disabled = false;
    }
    this.#refs.notice.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async #saveClientIdAndLogin() {
    const input = /** @type {HTMLInputElement} */ (this.#refs['client-input']);
    const value = input.value.trim().toLowerCase();
    if (!isValidClientId(value)) {
      setVisible(this.#refs['client-error'], true);
      return;
    }
    this.#settings.setClientId(value);
    input.value = '';
    await this.#login();
  }

  async #login() {
    try {
      this.#navigateTo(await this.#auth.createLoginUrl());
    } catch (error) {
      this.#showNotice(describeError(error).text);
      this.#render();
    }
  }

  /** Logs out and removes the Client ID, returning to the first setup step. */
  #forgetEverything() {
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
