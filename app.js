"use strict";

const APP_CONFIG = window.MUSIC_SCANNER_CONFIG;
const STORAGE = (key) => `${APP_CONFIG.storagePrefix}${key}`;
const REDIRECT_URI = window.location.origin + window.location.pathname;
const TRACK_ID_PATTERN = /^[A-Za-z0-9]{22}$/;
const API_BASE = "https://api.spotify.com/v1";
const TOKEN_URL = "https://accounts.spotify.com/api/token";
const AUTH_URL = "https://accounts.spotify.com/authorize";

const elements = {
  setupView: document.getElementById("setup-view"),
  scannerView: document.getElementById("scanner-view"),
  devicesPanel: document.getElementById("devices-panel"),
  clientIdForm: document.getElementById("client-id-form"),
  clientId: document.getElementById("client-id"),
  loginButton: document.getElementById("login-button"),
  redirectUriSetup: document.getElementById("redirect-uri-setup"),
  redirectUriScanner: document.getElementById("redirect-uri-scanner"),
  copyRedirectSetup: document.getElementById("copy-redirect-setup"),
  copyRedirectScanner: document.getElementById("copy-redirect-scanner"),
  setupMessage: document.getElementById("setup-message"),
  appMessage: document.getElementById("app-message"),
  devicesMessage: document.getElementById("devices-message"),
  connectionStatus: document.getElementById("connection-status"),
  camera: document.getElementById("camera"),
  playbackIndicator: document.getElementById("playback-indicator"),
  pauseButton: document.getElementById("pause-button"),
  replayButton: document.getElementById("replay-button"),
  devicesButton: document.getElementById("devices-button"),
  logoutButton: document.getElementById("logout-button"),
  deviceList: document.getElementById("device-list"),
  closeDevicesButton: document.getElementById("close-devices-button")
};

const appState = {
  clientId: "",
  accessToken: "",
  refreshToken: "",
  tokenExpiresAt: 0,
  deviceId: "",
  lastTrackId: "",
  lastCode: "",
  lastCodeAt: 0,
  scanBlockedUntil: 0,
  isHandlingScan: false,
  isDetecting: false,
  cameraStream: null,
  detector: null,
  pendingPlayback: null
};

class SpotifyApiError extends Error {
  constructor(status, reason) {
    super("Spotify API request failed");
    this.status = status;
    this.reason = reason;
  }
}

class SpotifyAuthError extends Error {
  constructor(message) {
    super(message);
  }
}

function extractTrackId(rawValue) {
  const value = rawValue.trim();
  const spotifyUri = /^spotify:track:([A-Za-z0-9]{22})$/i.exec(value);
  if (spotifyUri && TRACK_ID_PATTERN.test(spotifyUri[1])) {
    return spotifyUri[1];
  }

  if (value.startsWith("?")) {
    const query = new URLSearchParams(value.slice(1));
    const queryTrackId = query.get("t");
    return queryTrackId && TRACK_ID_PATTERN.test(queryTrackId) ? queryTrackId : null;
  }

  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "open.spotify.com") {
      return null;
    }

    const trackPath = /^\/(?:intl-[a-z]{2}\/)?track\/([A-Za-z0-9]{22})\/?$/i.exec(url.pathname);
    if (trackPath && TRACK_ID_PATTERN.test(trackPath[1])) {
      return trackPath[1];
    }

    const queryTrackId = url.searchParams.get("t");
    return queryTrackId && TRACK_ID_PATTERN.test(queryTrackId) ? queryTrackId : null;
  } catch (error) {
    if (error instanceof TypeError) {
      return null;
    }
    throw error;
  }
}

window.MusicScanner = Object.freeze({ extractTrackId });

function setMessage(element, message, isError) {
  element.textContent = message;
  element.classList.toggle("error", Boolean(isError));
}

function setPlaybackIndicator(message, isPlaying) {
  elements.playbackIndicator.textContent = message;
  elements.playbackIndicator.classList.toggle("is-playing", Boolean(isPlaying));
}

function loadStoredCredentials() {
  appState.clientId = localStorage.getItem(STORAGE("client-id")) || "";
  appState.accessToken = localStorage.getItem(STORAGE("access-token")) || "";
  appState.refreshToken = localStorage.getItem(STORAGE("refresh-token")) || "";
  appState.tokenExpiresAt = Number(localStorage.getItem(STORAGE("token-expires-at"))) || 0;
  appState.deviceId = localStorage.getItem(STORAGE("device-id")) || "";
  elements.clientId.value = appState.clientId;
  elements.loginButton.hidden = !appState.clientId;
}

function saveTokens(tokens) {
  appState.accessToken = tokens.access_token;
  appState.tokenExpiresAt = Date.now() + (tokens.expires_in * 1000);
  if (tokens.refresh_token) {
    appState.refreshToken = tokens.refresh_token;
    localStorage.setItem(STORAGE("refresh-token"), tokens.refresh_token);
  }

  localStorage.setItem(STORAGE("access-token"), appState.accessToken);
  localStorage.setItem(STORAGE("token-expires-at"), String(appState.tokenExpiresAt));
}

function clearTokens() {
  appState.accessToken = "";
  appState.refreshToken = "";
  appState.tokenExpiresAt = 0;
  localStorage.removeItem(STORAGE("access-token"));
  localStorage.removeItem(STORAGE("refresh-token"));
  localStorage.removeItem(STORAGE("token-expires-at"));
  localStorage.removeItem(STORAGE("oauth-state"));
  localStorage.removeItem(STORAGE("code-verifier"));
}

function clearAuthentication() {
  clearTokens();
  appState.clientId = "";
  appState.deviceId = "";
  appState.lastTrackId = "";
  localStorage.removeItem(STORAGE("client-id"));
  localStorage.removeItem(STORAGE("device-id"));
  localStorage.removeItem(STORAGE("last-track-id"));
}

function base64UrlEncode(bytes) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomUrlSafeString(byteLength) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function createCodeChallenge(verifier) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64UrlEncode(new Uint8Array(digest));
}

async function startAuthorization() {
  if (!appState.clientId) {
    setMessage(elements.setupMessage, "Bitte zuerst die Spotify Client ID eingeben.", true);
    return;
  }
  if (!crypto.subtle) {
    setMessage(elements.setupMessage, "Die sichere Anmeldung benoetigt HTTPS und einen aktuellen Browser.", true);
    return;
  }

  const verifier = randomUrlSafeString(64);
  const challenge = await createCodeChallenge(verifier);
  const oauthState = randomUrlSafeString(24);
  localStorage.setItem(STORAGE("code-verifier"), verifier);
  localStorage.setItem(STORAGE("oauth-state"), oauthState);

  const authorizationUrl = new URL(AUTH_URL);
  authorizationUrl.search = new URLSearchParams({
    client_id: appState.clientId,
    response_type: "code",
    redirect_uri: REDIRECT_URI,
    scope: APP_CONFIG.scopes,
    code_challenge_method: "S256",
    code_challenge: challenge,
    state: oauthState
  });
  window.location.assign(authorizationUrl.toString());
}

async function finishAuthorizationIfNeeded() {
  const parameters = new URLSearchParams(window.location.search);
  const authorizationCode = parameters.get("code");
  const authorizationError = parameters.get("error");

  if (authorizationError) {
    window.history.replaceState(null, "", REDIRECT_URI);
    localStorage.removeItem(STORAGE("oauth-state"));
    localStorage.removeItem(STORAGE("code-verifier"));
    setMessage(elements.setupMessage, "Spotify-Anmeldung wurde abgebrochen oder abgelehnt.", true);
    return true;
  }

  if (!authorizationCode) {
    return false;
  }

  const returnedState = parameters.get("state");
  const expectedState = localStorage.getItem(STORAGE("oauth-state"));
  const verifier = localStorage.getItem(STORAGE("code-verifier"));
  window.history.replaceState(null, "", REDIRECT_URI);
  localStorage.removeItem(STORAGE("oauth-state"));
  localStorage.removeItem(STORAGE("code-verifier"));

  if (!returnedState || returnedState !== expectedState || !verifier || !appState.clientId) {
    setMessage(elements.setupMessage, "Die Anmeldung konnte nicht sicher bestaetigt werden. Bitte erneut anmelden.", true);
    return true;
  }

  try {
    const response = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: appState.clientId,
        grant_type: "authorization_code",
        code: authorizationCode,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier
      })
    });

    if (!response.ok) {
      throw new SpotifyAuthError("Der Spotify-Zugang konnte nicht eingerichtet werden. Bitte Client ID und Redirect-URI pruefen.");
    }

    const tokens = await response.json();
    if (!tokens.access_token || !tokens.refresh_token || !tokens.expires_in) {
      throw new SpotifyAuthError("Spotify hat kein vollstaendiges Anmeldetoken zurueckgegeben.");
    }

    saveTokens(tokens);
    await showScanner();
    return true;
  } catch (error) {
    if (error instanceof SpotifyAuthError) {
      setMessage(elements.setupMessage, error.message, true);
      return true;
    }
    setMessage(elements.setupMessage, "Spotify ist nicht erreichbar. Bitte Internetverbindung pruefen und erneut anmelden.", true);
    return true;
  }
}

async function refreshAccessToken() {
  if (!appState.refreshToken || !appState.clientId) {
    throw new SpotifyAuthError("Bitte erneut bei Spotify anmelden.");
  }

  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: appState.clientId,
      grant_type: "refresh_token",
      refresh_token: appState.refreshToken
    })
  });

  if (!response.ok) {
    if (response.status === 400 || response.status === 401) {
      clearTokens();
      throw new SpotifyAuthError("Die Spotify-Anmeldung ist abgelaufen. Bitte erneut anmelden.");
    }
    throw new SpotifyAuthError("Das Spotify-Token konnte nicht erneuert werden. Bitte Verbindung pruefen.");
  }

  const tokens = await response.json();
  if (!tokens.access_token || !tokens.expires_in) {
    throw new SpotifyAuthError("Spotify hat kein gueltiges Erneuerungstoken zurueckgegeben.");
  }
  saveTokens(tokens);
}

async function ensureFreshAccessToken() {
  if (!appState.accessToken || Date.now() >= appState.tokenExpiresAt - 60000) {
    await refreshAccessToken();
  }
}

async function readSpotifyError(response) {
  const bodyText = await response.text();
  if (!bodyText) {
    return null;
  }

  let body;
  try {
    body = JSON.parse(bodyText);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
  return body && body.error && typeof body.error.reason === "string"
    ? body.error.reason
    : null;
}

async function spotifyRequest(path, options, retryAuth, retryRateLimit) {
  await ensureFreshAccessToken();
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...(options && options.headers ? options.headers : {}),
      Authorization: `Bearer ${appState.accessToken}`
    }
  });

  if (response.status === 401 && retryAuth) {
    await refreshAccessToken();
    return spotifyRequest(path, options, false, retryRateLimit);
  }

  if (response.status === 429 && retryRateLimit) {
    const retryAfter = response.headers.get("Retry-After");
    const retrySeconds = Number(retryAfter);
    const waitMilliseconds = Number.isFinite(retrySeconds) && retrySeconds >= 0
      ? retrySeconds * 1000
      : 1000;
    setMessage(elements.appMessage, "Spotify ist ausgelastet. Die App wartet und versucht es erneut.", false);
    await new Promise((resolve) => window.setTimeout(resolve, waitMilliseconds));
    return spotifyRequest(path, options, retryAuth, false);
  }

  if (!response.ok) {
    const reason = await readSpotifyError(response);
    throw new SpotifyApiError(response.status, reason);
  }
  if (response.status === 204) {
    return null;
  }
  return response.json();
}

function requestSpotify(path, options) {
  return spotifyRequest(path, options || {}, true, true);
}

function withDeviceId(path, parameters) {
  const query = new URLSearchParams(parameters || {});
  if (appState.deviceId) {
    query.set("device_id", appState.deviceId);
  }
  const suffix = query.toString();
  return suffix ? `${path}?${suffix}` : path;
}

function isNoActiveDevice(error) {
  return error instanceof SpotifyApiError
    && (error.status === 404 || error.reason === "NO_ACTIVE_DEVICE");
}

function showApiError(error, target) {
  const messageTarget = target || elements.appMessage;
  if (error instanceof SpotifyAuthError) {
    if (!appState.accessToken) {
      showSetup(error.message);
    } else {
      setMessage(messageTarget, error.message, true);
    }
    return;
  }
  if (error instanceof SpotifyApiError && error.status === 403) {
    setMessage(messageTarget, "Fuer Spotify-Wiedergabesteuerung ist ein Spotify-Premium-Konto erforderlich.", true);
    return;
  }
  if (error instanceof SpotifyApiError && error.status === 429) {
    setMessage(messageTarget, "Spotify ist weiterhin ausgelastet. Bitte in einem Moment erneut versuchen.", true);
    return;
  }
  setMessage(messageTarget, "Spotify konnte die Aktion nicht ausfuehren. Bitte Verbindung und Geraet pruefen.", true);
}

function showSetup(message) {
  stopCamera();
  elements.setupView.hidden = false;
  elements.scannerView.hidden = true;
  elements.devicesPanel.hidden = true;
  elements.connectionStatus.textContent = "Nicht angemeldet";
  if (message) {
    setMessage(elements.setupMessage, message, true);
  }
}

async function showScanner() {
  elements.setupView.hidden = true;
  elements.scannerView.hidden = false;
  elements.devicesPanel.hidden = true;
  elements.connectionStatus.textContent = "Mit Spotify verbunden";
  elements.redirectUriScanner.textContent = REDIRECT_URI;
  setMessage(elements.appMessage, "", false);
  setPlaybackIndicator("Kamera bereit", false);
  await startCamera();
}

async function copyRedirectUri(target) {
  try {
    await navigator.clipboard.writeText(REDIRECT_URI);
    setMessage(target, "Redirect-URI kopiert.", false);
  } catch (error) {
    setMessage(target, "Kopieren nicht moeglich. Bitte die URI markieren und manuell kopieren.", true);
  }
}

async function startCamera() {
  const detectorAvailable = await initializeBarcodeDetector();
  if (!detectorAvailable) {
    setMessage(elements.appMessage, "Dieser Browser unterstuetzt keine native QR-Erkennung (BarcodeDetector). Bitte einen aktuellen Chrome-Browser verwenden.", true);
    return;
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setMessage(elements.appMessage, "Dieser Browser kann keine Kamera bereitstellen. Bitte Chrome ueber HTTPS verwenden.", true);
    return;
  }

  try {
    appState.cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 }
      }
    });
    elements.camera.srcObject = appState.cameraStream;
    await elements.camera.play();
    window.requestAnimationFrame(scanCameraFrame);
  } catch (error) {
    setMessage(elements.appMessage, "Kamerazugriff nicht moeglich. Bitte Kamera-Berechtigung in Chrome erlauben.", true);
  }
}

async function initializeBarcodeDetector() {
  appState.detector = null;
  if (!("BarcodeDetector" in window)) {
    return false;
  }

  try {
    const formats = await window.BarcodeDetector.getSupportedFormats();
    if (formats.includes("qr_code")) {
      appState.detector = new window.BarcodeDetector({ formats: ["qr_code"] });
    }
  } catch (error) {
    appState.detector = null;
  }
  return Boolean(appState.detector);
}

async function scanCameraFrame() {
  window.requestAnimationFrame(scanCameraFrame);
  const video = elements.camera;
  if (!video.videoWidth || !video.videoHeight || appState.isDetecting) {
    return;
  }

  appState.isDetecting = true;
  try {
    const results = await appState.detector.detect(video);
    if (results.length) {
      handleQrValue(results[0].rawValue);
    }
  } catch (error) {
    setMessage(elements.appMessage, "Die native QR-Erkennung ist fehlgeschlagen. Bitte Kamera und Browser pruefen.", true);
    stopCamera();
  } finally {
    appState.isDetecting = false;
  }
}

function handleQrValue(rawValue) {
  const now = Date.now();
  if (rawValue === appState.lastCode) {
    const codeWasVisibleRecently = now - appState.lastCodeAt < 5000;
    appState.lastCodeAt = now;
    if (codeWasVisibleRecently) {
      return;
    }
  }

  if (appState.isHandlingScan || now < appState.scanBlockedUntil) {
    return;
  }

  appState.lastCode = rawValue;
  appState.lastCodeAt = now;
  appState.scanBlockedUntil = now + 2000;
  appState.isHandlingScan = true;

  const trackId = extractTrackId(rawValue);
  if (!trackId) {
    setPlaybackIndicator("QR-Code nicht erkannt", false);
    setMessage(elements.appMessage, "Das ist kein gueltiger Spotify-Track-Link. Bitte eine Track-URL oder Spotify-URI scannen.", true);
    appState.isHandlingScan = false;
    return;
  }

  if (navigator.vibrate) {
    navigator.vibrate(90);
  }
  setPlaybackIndicator("Song wird gestartet …", false);
  setMessage(elements.appMessage, "", false);
  void runPlayback({ trackId, queued: false, attempts: 0 });
}

async function runPlayback(command) {
  appState.pendingPlayback = command;
  try {
    if (!command.queued) {
      const queuePath = withDeviceId("/me/player/queue", {
        uri: `spotify:track:${command.trackId}`
      });
      await requestSpotify(queuePath, { method: "POST" });
      command.queued = true;
    }

    if (!command.advanced) {
      await new Promise((resolve) => window.setTimeout(resolve, 500));
      await requestSpotify(withDeviceId("/me/player/next"), { method: "POST" });
      command.advanced = true;
    }

    while (command.attempts < 3) {
      command.attempts += 1;
      await new Promise((resolve) => window.setTimeout(resolve, 350));
      const playback = await requestSpotify("/me/player/currently-playing");
      if (playback && playback.item && playback.item.id === command.trackId) {
        appState.lastTrackId = command.trackId;
        appState.pendingPlayback = null;
        localStorage.setItem(STORAGE("last-track-id"), command.trackId);
        setPlaybackIndicator("▶ Läuft …", true);
        setMessage(elements.appMessage, "", false);
        appState.isHandlingScan = false;
        return;
      }
    }

    appState.pendingPlayback = null;
    appState.isHandlingScan = false;
    setPlaybackIndicator("Kamera bereit", false);
    setMessage(
      elements.appMessage,
      "Der Song wurde einmal eingereiht, aber die Wiedergabe nicht bestaetigt. Bitte Warteschlange pruefen, bevor du erneut scannst.",
      true
    );
  } catch (error) {
    if (isNoActiveDevice(error)) {
      appState.pendingPlayback = command;
      await showDevices(true);
      return;
    }
    appState.isHandlingScan = false;
    appState.pendingPlayback = null;
    setPlaybackIndicator("Kamera bereit", false);
    showApiError(error);
  }
}

async function togglePlayback() {
  try {
    const playback = await requestSpotify("/me/player/currently-playing");
    const path = withDeviceId(
      playback && playback.is_playing ? "/me/player/pause" : "/me/player/play"
    );
    await requestSpotify(path, { method: "PUT" });
    setMessage(elements.appMessage, playback && playback.is_playing ? "Wiedergabe pausiert." : "Wiedergabe fortgesetzt.", false);
  } catch (error) {
    if (isNoActiveDevice(error)) {
      await showDevices(false);
      return;
    }
    showApiError(error);
  }
}

async function replayLastTrack() {
  if (!appState.lastTrackId) {
    setMessage(elements.appMessage, "Noch kein Track gescannt.", true);
    return;
  }
  if (appState.isHandlingScan) {
    return;
  }

  appState.isHandlingScan = true;
  appState.scanBlockedUntil = Date.now() + 2000;
  setPlaybackIndicator("Song wird gestartet …", false);
  await runPlayback({ trackId: appState.lastTrackId, queued: false, attempts: 0 });
}

function renderDevices(devices) {
  elements.deviceList.replaceChildren();
  if (!devices.length) {
    setMessage(elements.devicesMessage, "Keine Spotify-Geraete gefunden. Oeffne Spotify auf einem Geraet und versuche es erneut.", true);
    return;
  }

  setMessage(elements.devicesMessage, "", false);
  for (const device of devices) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    const details = [device.name, device.type].filter(Boolean).join(" · ");
    button.type = "button";
    button.textContent = device.is_restricted ? `${details} (nicht steuerbar)` : details;
    button.disabled = Boolean(device.is_restricted || !device.id);
    button.classList.toggle("active-device", Boolean(device.is_active));
    button.addEventListener("click", () => {
      void chooseDevice(device.id);
    });
    item.append(button);
    elements.deviceList.append(item);
  }
}

async function showDevices(requiredForPlayback) {
  elements.devicesPanel.hidden = false;
  elements.deviceList.replaceChildren();
  setMessage(
    elements.devicesMessage,
    requiredForPlayback ? "Kein aktives Geraet. Waehle ein Spotify-Geraet aus." : "Verfuegbare Spotify-Geraete werden geladen.",
    false
  );

  try {
    const response = await requestSpotify("/me/player/devices");
    renderDevices(response && Array.isArray(response.devices) ? response.devices : []);
  } catch (error) {
    showApiError(error, elements.devicesMessage);
  }
}

async function chooseDevice(deviceId) {
  if (!deviceId) {
    return;
  }
  try {
    await requestSpotify("/me/player", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ device_ids: [deviceId] })
    });
    appState.deviceId = deviceId;
    localStorage.setItem(STORAGE("device-id"), deviceId);
    elements.devicesPanel.hidden = true;

    if (appState.pendingPlayback) {
      const pending = appState.pendingPlayback;
      await new Promise((resolve) => window.setTimeout(resolve, 500));
      await runPlayback(pending);
    } else {
      setMessage(elements.appMessage, "Wiedergabegeraet ausgewaehlt.", false);
    }
  } catch (error) {
    if (isNoActiveDevice(error)) {
      setMessage(elements.devicesMessage, "Dieses Geraet ist nicht mehr verfuegbar. Bitte Liste neu laden und erneut waehlen.", true);
      return;
    }
    showApiError(error, elements.devicesMessage);
  }
}

function stopCamera() {
  if (appState.cameraStream) {
    for (const track of appState.cameraStream.getTracks()) {
      track.stop();
    }
    appState.cameraStream = null;
  }
  elements.camera.srcObject = null;
}

function signOut() {
  clearAuthentication();
  stopCamera();
  appState.pendingPlayback = null;
  appState.isHandlingScan = false;
  appState.lastCode = "";
  appState.lastCodeAt = 0;
  elements.devicesPanel.hidden = true;
  elements.clientId.value = "";
  elements.loginButton.hidden = true;
  setPlaybackIndicator("Kamera bereit", false);
  showSetup("Du wurdest abgemeldet.");
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator && window.location.protocol === "https:") {
    navigator.serviceWorker.register(APP_CONFIG.serviceWorkerPath).catch(() => {
      setMessage(elements.setupMessage, "Die App kann verwendet werden; Offline-Dateien konnten nicht eingerichtet werden.", true);
    });
  }
}

async function initialize() {
  elements.redirectUriSetup.textContent = REDIRECT_URI;
  elements.redirectUriScanner.textContent = REDIRECT_URI;
  registerServiceWorker();
  loadStoredCredentials();

  const handledCallback = await finishAuthorizationIfNeeded();
  if (handledCallback) {
    return;
  }

  if (appState.accessToken) {
    appState.lastTrackId = localStorage.getItem(STORAGE("last-track-id")) || "";
    try {
      await showScanner();
    } catch (error) {
      showSetup("Die Kamera konnte nicht gestartet werden. Bitte Kamera-Berechtigung pruefen.");
    }
    return;
  }

  elements.setupView.hidden = false;
  elements.scannerView.hidden = true;
  elements.loginButton.hidden = !appState.clientId;
}

elements.clientIdForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const nextClientId = elements.clientId.value.trim();
  if (!nextClientId) {
    setMessage(elements.setupMessage, "Bitte eine Spotify Client ID eingeben.", true);
    return;
  }

  if (appState.clientId && appState.clientId !== nextClientId) {
    clearTokens();
    appState.deviceId = "";
    appState.lastTrackId = "";
    localStorage.removeItem(STORAGE("device-id"));
    localStorage.removeItem(STORAGE("last-track-id"));
  }
  appState.clientId = nextClientId;
  localStorage.setItem(STORAGE("client-id"), nextClientId);
  void startAuthorization();
});

elements.loginButton.addEventListener("click", () => {
  void startAuthorization();
});
elements.copyRedirectSetup.addEventListener("click", () => {
  void copyRedirectUri(elements.setupMessage);
});
elements.copyRedirectScanner.addEventListener("click", () => {
  void copyRedirectUri(elements.appMessage);
});
elements.pauseButton.addEventListener("click", () => {
  void togglePlayback();
});
elements.replayButton.addEventListener("click", () => {
  void replayLastTrack();
});
elements.devicesButton.addEventListener("click", () => {
  void showDevices(false);
});
elements.logoutButton.addEventListener("click", signOut);
elements.closeDevicesButton.addEventListener("click", () => {
  elements.devicesPanel.hidden = true;
  if (appState.pendingPlayback) {
    appState.pendingPlayback = null;
    appState.isHandlingScan = false;
    setPlaybackIndicator("Kamera bereit", false);
  }
});

document.addEventListener("DOMContentLoaded", () => {
  void initialize();
});
