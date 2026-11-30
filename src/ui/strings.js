/**
 * All user-facing texts in one place. The UI is German because the players
 * are; code, comments and docs are English.
 *
 * @module ui/strings
 */

export const STRINGS = Object.freeze({
  badges: {
    done: 'Erledigt',
    missing: 'Fehlt',
    loggedIn: 'Angemeldet',
    loggedOut: 'Nicht angemeldet',
    noDevice: 'Automatisch',
  },
  settings: {
    copied: 'Kopiert ✓',
    copy: 'Kopieren',
    resetConfirm: 'Client ID, Anmeldung und Gerät von diesem Gerät löschen?',
    loggedOutNotice: 'Bitte melde dich (erneut) bei Spotify an.',
  },
  game: {
    pause: 'Pause',
    resume: 'Weiter',
    noDevice: 'Kein Gerät aktiv',
    busy: 'Einen Moment …',
    playing: 'läuft …',
    ok: 'OK',
    retry: 'Erneut versuchen',
    chooseDevice: 'Gerät wählen',
    toSettings: 'Zu den Einstellungen',
  },
  devices: {
    introManual: 'Auf welchem Gerät soll die Musik laufen?',
    introNoActive: 'Gerade ist kein Spotify-Gerät aktiv. Wähle eins aus, dann geht es direkt los.',
    loading: 'Suche Geräte …',
    empty: 'Kein Gerät gefunden. Öffne Spotify auf dem Gerät, das spielen soll, und tippe auf „Aktualisieren“.',
    active: 'aktiv',
    restricted: 'nicht steuerbar',
    loadFailed: 'Geräte konnten nicht geladen werden.',
  },
  errors: {
    invalidCode: {
      title: 'Kein Spotify-Song',
      text: 'Dieser QR-Code enthält keinen Spotify-Track-Link.',
    },
    noDevice: {
      title: 'Kein Gerät aktiv',
      text: 'Öffne Spotify auf dem Wiedergabegerät und wähle es hier aus.',
    },
    premium: {
      title: 'Spotify Premium nötig',
      text: 'Die Wiedergabe lässt sich nur mit einem Premium-Konto steuern.',
    },
    forbidden: {
      title: 'Zugriff verweigert',
      text: 'Ist dein Spotify-Konto im Developer Dashboard unter „User Management“ eingetragen und hat der App-Besitzer Premium?',
    },
    rateLimited: {
      title: 'Kurz warten',
      text: 'Spotify bremst gerade. Versuch es in einer Minute noch einmal.',
    },
    notReached: {
      title: 'Song startet nicht',
      text: 'In der Warteschlange liegen andere Songs. Leere sie in Spotify und scanne die Karte noch einmal.',
    },
    auth: {
      title: 'Anmeldung abgelaufen',
      text: 'Bitte melde dich in den Einstellungen erneut an.',
    },
    network: {
      title: 'Keine Verbindung',
      text: 'Bitte prüfe das WLAN und versuch es noch einmal.',
    },
    unknown: {
      title: 'Das hat nicht geklappt',
      text: 'Bitte versuch es noch einmal.',
    },
    cameraDenied: {
      title: 'Kamera blockiert',
      text: 'Erlaube den Kamerazugriff in den Website-Einstellungen von Chrome und tippe dann auf „Erneut versuchen“.',
    },
    cameraUnavailable: {
      title: 'Kamera nicht verfügbar',
      text: 'Die Kamera wird gerade von einer anderen App benutzt oder fehlt.',
    },
    unsupported: {
      title: 'Browser nicht unterstützt',
      text: 'Dieser Browser kann keine QR-Codes erkennen. Bitte Chrome auf Android verwenden.',
    },
  },
});
