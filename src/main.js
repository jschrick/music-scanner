/**
 * Composition root: creates all objects, wires them together and routes
 * between the settings screen and the game screen.
 *
 * Routes (hash based, so the browser back button works):
 * - `#settings` – setup, always reachable
 * - `#play`     – the game, only once logged in
 *
 * @module main
 */

import { SCAN } from './config.js';
import { ScanGate } from './core/scan-gate.js';
import { GameController } from './game/game-controller.js';
import { RoundService } from './game/round-service.js';
import { RoundWatcher } from './game/round-watcher.js';
import { Camera } from './scanner/camera.js';
import { QrScanner } from './scanner/qr-scanner.js';
import { SpotifyApiClient } from './spotify/api-client.js';
import { SpotifyAuth, redirectUriFor } from './spotify/auth.js';
import { PlayerApi } from './spotify/player-api.js';
import { JsonStore } from './storage/json-store.js';
import { SettingsStore } from './storage/settings-store.js';
import { DevicePicker } from './ui/device-picker.js';
import { DiagnosticsLog } from './core/diagnostics.js';
import { describeError } from './ui/error-messages.js';
import { GameView } from './ui/game-view.js';
import { SettingsScreen } from './ui/settings-screen.js';

const ROUTE_PLAY = '#play';
const ROUTE_SETTINGS = '#settings';

async function bootstrap() {
  const store = new JsonStore(localStorage);
  const settings = new SettingsStore(store);
  const log = new DiagnosticsLog({ store });
  const auth = new SpotifyAuth({
    store,
    getClientId: () => settings.getClientId(),
    redirectUri: redirectUriFor(location),
  });
  const rounds = new RoundService({
    player: new PlayerApi(new SpotifyApiClient({ auth })),
    settings,
    store,
    log,
    whenVisible,
  });
  const watcher = new RoundWatcher({ check: () => rounds.checkRoundEnd(), log });
  // Timers are frozen while the app is in the background (e.g. while someone uses
  // the Spotify app on the same tablet). Catch up as soon as it is visible again.
  document.addEventListener('visibilitychange', () => {
    log.add(document.hidden ? 'app.hidden' : 'app.visible');
    if (!document.hidden) watcher.kick();
  });
  // A round may still be running from before a reload.
  watcher.kick();
  const devicePicker = new DevicePicker({
    dialog: /** @type {HTMLDialogElement} */ (requireElement('device-dialog')),
    listDevices: () => rounds.listDevices(),
  });

  /** Message to show on the settings screen the next time it opens. */
  let pendingNotice = /** @type {string | undefined} */ (undefined);
  /** @param {string} [notice] */
  const openSettings = (notice) => {
    pendingNotice = notice;
    navigate(ROUTE_SETTINGS);
  };

  const gameView = new GameView(requireElement('game-screen'));
  const game = new GameController({
    view: gameView,
    camera: new Camera(gameView.video),
    scanner: new QrScanner({ video: gameView.video, intervalMs: SCAN.frameIntervalMs }),
    gate: new ScanGate({ windowMs: SCAN.duplicateWindowMs }),
    rounds,
    watcher,
    cards: await loadCardMapping(),
    devicePicker,
    onOpenSettings: openSettings,
  });
  const settingsScreen = new SettingsScreen({
    root: requireElement('settings-screen'),
    settings,
    auth,
    log,
    onStartGame: () => navigate(ROUTE_PLAY),
    onRestoreContext: () => rounds.restoreLastContext(),
  });

  pendingNotice = await completeLoginRedirect(auth);

  const route = () => {
    if (location.hash === ROUTE_PLAY && auth.isLoggedIn()) {
      settingsScreen.hide();
      void game.start();
    } else {
      game.stop();
      settingsScreen.show({ notice: pendingNotice });
      pendingNotice = undefined;
    }
  };
  window.addEventListener('hashchange', route);
  // An installed PWA can receive the login redirect in a browser tab instead of
  // its own window; the shared localStorage then tells this window to refresh.
  window.addEventListener('storage', route);

  if (location.hash !== ROUTE_PLAY && location.hash !== ROUTE_SETTINGS) {
    history.replaceState(null, '', auth.isLoggedIn() ? ROUTE_PLAY : ROUTE_SETTINGS);
  }
  route();
}

/**
 * Finishes a pending Spotify login and removes `?code=…` from the address bar,
 * so a reload does not try to redeem the one-time code again.
 *
 * @param {SpotifyAuth} auth
 * @returns {Promise<string | undefined>} An error message for the user, if the login failed.
 */
async function completeLoginRedirect(auth) {
  const url = new URL(location.href);
  try {
    if (await auth.handleRedirect(url)) {
      history.replaceState(null, '', auth.redirectUri + '#play');
    }
    return undefined;
  } catch (error) {
    history.replaceState(null, '', auth.redirectUri + '#settings');
    return describeError(error).text;
  }
}

/**
 * Loads the optional mapping for game cards that carry no Spotify link
 * (`cards.json` next to `index.html`). Without it, only Spotify links work.
 *
 * @returns {Promise<import('./core/card.js').CardMapping>}
 */
async function loadCardMapping() {
  try {
    const response = await fetch('cards.json', { cache: 'no-cache' });
    if (!response.ok) return {};
    const json = await response.json();
    return json && typeof json === 'object' && !Array.isArray(json) ? json : {};
  } catch {
    return {};
  }
}

/**
 * Resolves once the page is visible. Polling waits for it, since timers are
 * throttled in the background and nobody is looking anyway.
 *
 * @returns {Promise<void>}
 */
function whenVisible() {
  if (!document.hidden) return Promise.resolve();
  return new Promise((resolve) => {
    const onChange = () => {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', onChange);
      resolve();
    };
    document.addEventListener('visibilitychange', onChange);
  });
}

/** @param {string} target */
function navigate(target) {
  if (location.hash === target) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = target;
}

/** @param {string} id */
function requireElement(id) {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element;
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {
      // The app works without offline caching; nothing to do.
    });
  }
}

registerServiceWorker();
void bootstrap();
