/**
 * All user-facing texts in one place. The UI is German because the players
 * are; code, comments and docs are English.
 *
 * Adjust `event` to personalise the app for an occasion.
 *
 * @module ui/strings
 */

export const STRINGS = Object.freeze({
  event: {
    /** Big number in the header. */
    badge: '50',
    title: 'Musikquiz',
    tagline: 'Die Geburtstags-Edition',
  },
  settings: {
    setupIntro: 'Gib die Client ID deiner Spotify-App ein. Sie bleibt nur auf diesem Gerät gespeichert.',
    loginIntro: 'Fast geschafft – jetzt noch bei Spotify anmelden.',
    connected: 'Mit Spotify verbunden',
    resetConfirm: 'Abmelden und alle Daten von diesem Gerät löschen?',
    loggedOutNotice: 'Bitte melde dich (erneut) bei Spotify an.',
    restoreIntro: 'Notfall: Falls die Playlist nach einer Runde an der falschen Stelle weiterläuft, spielt dieser Knopf sie wieder dort ab, wo die letzte Karte sie unterbrochen hat.',
    restoreDone: 'Die Playlist läuft wieder an der gemerkten Stelle.',
    restoreNothing: 'Es ist noch keine Playlist-Stelle gemerkt.',
  },
  game: {
    busy: 'Einen Moment …',
    ok: 'OK',
    retry: 'Erneut versuchen',
    chooseDevice: 'Gerät wählen',
    toSettings: 'Zu den Einstellungen',
    playingTitle: 'Läuft …',
    pausedTitle: 'Pausiert',
    playingPrompt: 'Aus welchem Jahr ist der Song?',
    scanCard: 'Karte scannen',
  },
  devices: {
    intro: 'Gerade ist kein Spotify-Gerät aktiv. Wähle eins aus, dann geht es direkt los.',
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
    unknownCard: {
      title: 'Karte unbekannt',
      text: 'Diese Spielkarte steht nicht in der Kartenliste (cards.json).',
    },
    resumedFromStart: {
      title: 'Playlist startet von vorn',
      text: 'Der unterbrochene Song ist nicht mehr in der Playlist.',
    },
    queueNotRestored: {
      title: 'Warteschlange unvollständig',
      text: 'Von Hand eingereihte Songs konnten nicht wiederhergestellt werden.',
    },
    repeatNotSet: {
      title: 'Wiederholen nicht gesetzt',
      text: 'Spotify hat die Wiederholen-Einstellung nicht übernommen. Bitte in der Spotify-App prüfen.',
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
      text: 'Spotify hat den Song nicht gestartet. Bitte scanne die Karte noch einmal.',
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
