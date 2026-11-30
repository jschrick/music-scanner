# Music Scanner App

Eine kleine, statische Web-App fuer Android-Tablets. Sie liest QR-Codes mit Spotify-Track-Links mit der Kamera und startet den gefundenen Track, ohne Titel, Interpret oder Cover anzuzeigen. Die App hat kein Backend und keinen Build-Schritt.

## Voraussetzungen und wichtige Spotify-Hinweise

- Die Spotify Web API verlangt fuer die Player-Steuerung und das Hinzufuegen zur Warteschlange Spotify Premium.
- Laut aktueller Spotify-Dokumentation (Stand November 2026) benoetigen Development-Mode-Apps ein aktives Premium-Abo fuer den App-Eigentuemer. Pro App koennen bis zu 5 Spotify-Konten zugelassen werden; jedes Konto muss in der App-Allowlist stehen. Das ist fuer eine private Geburtstags-App gedacht, nicht fuer eine oeffentliche App.
- Die Redirect-URI muss exakt mit der registrierten URI uebereinstimmen und HTTPS verwenden. `localhost` ist nicht erlaubt. GitHub Pages stellt HTTPS bereit.
- Gescant wird ausschliesslich mit der nativen `BarcodeDetector`-API. Es gibt keinen JavaScript-Fallback; nutze einen aktuellen Android-Chrome, der `BarcodeDetector` mit QR-Codes unterstuetzt.
- Spotify dokumentiert, dass die Ausfuehrungsreihenfolge von Queue- und Player-Aufrufen nicht garantiert ist. Die App reiht den Track genau einmal ein, sendet genau einen `next`-Befehl und prueft danach bis zu dreimal (ohne weitere Spruenge) die laufende Track-ID. Ein QR-Code, der vor der Kamera liegen bleibt, loest nicht wiederholt aus; er wird erst nach mindestens fuenf Sekunden ohne Erkennung erneut akzeptiert. Waehle ein aktives Spotify-Wiedergabegeraet; bei fehlendem aktiven Geraet kann eines aus der Geraeteliste ausgewaehlt werden. Spotify- oder Netzwerkfehler koennen eine Wiedergabe trotzdem verhindern.
- Die Client-ID ist keine geheime Zugangsinformation, wird hier aber beim ersten Start in der App eingegeben und nur lokal im Browser gespeichert. Es ist kein Client Secret erforderlich.

## 1. GitHub Pages einrichten

1. Erstelle ein **oeffentliches** GitHub-Repository.
2. Lade die Dateien aus diesem Ordner direkt ins Repository-Root hoch: `index.html`, `app.js`, `config.js`, `style.css`, `manifest.json`, `icon.png`, `sw.js` und `README.md`.
3. Oeffne **Settings → Pages**.
4. Waehle **Deploy from a branch**, Branch **main** und Ordner **/(root)** und speichere.
5. Warte, bis GitHub Pages die Seite veroeffentlicht hat. Die URL sieht beispielsweise so aus: `https://DEIN-NAME.github.io/DEIN-REPO/`.

## 2. Spotify-App einrichten

1. Melde dich beim [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) an und erstelle eine App.
2. Waehle **Web API** als verwendete API.
3. Trage unter den App-Einstellungen als Redirect-URI die genaue GitHub-Pages-URL ein, z. B. `https://DEIN-NAME.github.io/DEIN-REPO/`. Achte auf den abschliessenden Schraegstrich, falls er in der angezeigten App-URL steht.
4. Fuege das Spotify-Konto, mit dem die App verwendet wird, unter **User Management** bzw. in der App-Allowlist (**Users and Access**) hinzu.
5. Kopiere die **Client ID**. Kein Client Secret in die Webseite eintragen.

## 3. Auf dem Tablet starten

1. Oeffne die GitHub-Pages-URL in Chrome auf dem Android-Tablet.
2. Gib die Client ID ein und tippe auf **Speichern und anmelden**. Die App zeigt die Redirect-URI an; bei Bedarf kannst du sie dort kopieren.
3. Melde dich bei Spotify an und erteile die angefragten Berechtigungen.
4. Erlaube den Kamerazugriff. Spotify muss auf einem aktiven Geraet angemeldet sein; falls die App nach einem Geraet fragt, tippe eines in der Liste an.
5. Waehle in Chrome **Zum Startbildschirm hinzufuegen**. Die App-Dateien koennen danach aus dem Service Worker geladen werden; Spotify-API-Antworten werden nicht gecacht.

## Nutzung

- Halte einen QR-Code mit einem Spotify-Track-Link vor die Kamera. Akzeptiert werden Spotify-Track-URLs, `spotify:track:ID` und `?t=ID`.
- **Pause/Weiter** pausiert oder setzt die Wiedergabe fort.
- **Nochmal abspielen** reiht den zuletzt erkannten Track erneut ein.
- **Geraet waehlen** zeigt verfuegbare Spotify-Geraete.
- **Abmelden** meldet die App ab und entfernt Tokens und Client-ID aus diesem Browser.

Die benoetigten OAuth-Berechtigungen sind `user-modify-playback-state` und `user-read-playback-state`. Die Anmeldung verwendet Authorization Code Flow mit PKCE.

## Spotify-Dokumentation

- [Authorization Code Flow mit PKCE](https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow)
- [Redirect-URI-Regeln](https://developer.spotify.com/documentation/web-api/concepts/redirect_uri)
- [Development- und Quota-Modi](https://developer.spotify.com/documentation/web-api/concepts/quota-modes)
- [Spotify-API-Aenderungen Februar 2026](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide)
- [Track zur Wiedergabe-Warteschlange hinzufuegen](https://developer.spotify.com/documentation/web-api/reference/add-to-queue)
- [Aktuelle Wiedergabe abrufen](https://developer.spotify.com/documentation/web-api/reference/get-the-users-currently-playing-track)
