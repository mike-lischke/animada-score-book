# Deine erste Sitzung

Dieses Kapitel führt dich vom ersten Start bis zu einer Partitur (englisch: score), die abgespielt und gespeichert wird.

## Die Anwendung erreichen

Öffne die Adresse, die dir dein Administrator genannt hat, zum Beispiel `https://scores.example.org/`. Das Backend liefert die Anwendung, die Musikfonts und die Klangsamples unter derselben Adresse aus, es muss also nichts weiter installiert werden.

Während der Entwicklung läuft das Frontend separat unter `https://localhost:5173`; [Entwicklungs-Setup](../development/setup.md) beschreibt dieses Setup.

Bei einer frischen Installation fragt die Anwendung zuerst die Datenbankverbindung und danach das erste Administratorkonto ab, bevor die Anwendung aufgeht. [Animada Score Book installieren](../administration/installation.md) führt durch beide Schritte.

Ohne Sitzung geht die Anwendung im Demo-Modus auf: Zwischen dem Laden und der Partitur steht kein Dialog. Der Header bietet statt der Score Library den kuratierten Katalog an, und jede Änderung bleibt in diesem Browser. [Demo-Modus](overview.md#demo-modus) beschreibt, was eine Demo kann und was nicht.

Ist das Backend nicht erreichbar, zeigt die Anwendung anstelle der Partitur einen Verbindungsdialog mit einem Zähler für die Verbindungsversuche. [Fehlerbehebung und bekannte Einschränkungen](../troubleshooting.md) erklärt, was zu prüfen ist.

## Anmelden

`Sign In` im Header führt zur `login`-Seite der Seite, die die Anwendung übergeben hat, und das Abmelden führt dorthin zurück. Eine Installation ohne eine solche Seite behält stattdessen den eingebauten Dialog.

Dieser Dialog hat zwei Tabs und zwei Aktionen:

- **User** erwartet `Email` und `Password` für ein bestätigtes persönliches Konto.
- **Group** erwartet eine Gruppe aus einer Auswahlliste und das Passwort dieser Gruppe. Nutze diesen Weg, wenn sich mehrere Personen ein Login teilen.
- **`Log In`** bestätigt beide Formulare.
- **`Demo`** schließt den Dialog und setzt die Demo ohne eigene Sitzung fort. Ein Pflichtdialog, den eine Installation ohne eine solche Seite nach dem Ende einer Sitzung zeigt, bietet nur `Log In` an.

![Der Sign In-Dialog im Tab User](../../images/en/getting-started/login.png)

*Der Dialog `Sign In`: die Tabs `User` und `Group`, `Email` und `Password` sowie `Demo` neben `Log In`.*

Deine Sitzung bleibt während der Arbeit offen, und das Backend erneuert sie im Hintergrund. Diese Erneuerung nutzt ein sicheres Cookie, weshalb die Installation über HTTPS erreichbar sein muss; siehe [Sicherheitshinweise](../administration/security.md).

Um die Sitzung zu beenden, öffne das Benutzermenü im Header und wähle `Sign Out`.

Neue Konten müssen vor der Anmeldung ihre E-Mail-Adresse bestätigen. Ein von einem Administrator angelegtes Konto
wählt sein Passwort auf der Einladungsseite. Bei abgelaufenem Link kann der Administrator die Bestätigung erneut senden.

## Eine Partitur öffnen

1. Drücke `Score Library` im Header, um `Scores and Repertoires` zu öffnen.
2. Wähle `All Scores` oder eine Set-Liste, filtere die Karten mit Tags oder Titeltext und klicke auf einen Partiturtitel.
   Kartenaktionen bieten, soweit erlaubt, `Copy Score URL`, `Remove Score` und `Group Access`.
3. Der Header zeigt den Pfad (`Score Library › <title>`) zusammen mit dem Namen der Partitur und deren
   Aufführungsstatistik.
   Beim Schließen der Bibliothek kehrt der Fokus zur Partitur zurück, sodass `Space` sofort die Wiedergabe startet.

Eine Demo hat keine Bibliothek. Dieselbe Stelle im Header hält die Auswahlliste `Demo Scores` mit dem kuratierten Katalog, und ein Lied daraus ersetzt die aktuelle Demo-Partitur.

Ein geteilter Link öffnet dieselbe Partitur direkt. Solche Links sehen so aus: `https://<host>/?score=<id>`, und sowohl der direkte Link als auch die Bibliothek brauchen Lesezugriff auf die Partitur.

## Die Partitur abspielen

Den Transport steuert die playback bar:

- Zurückspulen, Abspielen und Stoppen. `Space` schaltet die Wiedergabe um, solange die Schaltfläche sichtbar ist und kein
  anderes Bedienelement die Taste nutzt. Stoppen behält die Position, sodass `Play` dort fortsetzt; Zurückspulen kehrt an
  den Anfang zurück.
- Tempo in BPM über `-` und `+`. Ein Stern neben dem Wert bedeutet, dass das Wiedergabetempo vom in der Partitur
  gespeicherten Tempo abweicht; wechsle in den edit mode, um die Änderung zu behalten.
- `Loop playback`, `Metronome`, `Count-in` und die Master-Lautstärke. In schmalen Layouts wandern diese in das Menü
  `More playback controls`. Klang und Lautstärke des Metronoms stehen unter `Settings` → `Metronome`.

Das Kapitel [Wiedergabe und Üben](../using/playback.md) behandelt den mixer, ausgewählte Takte, den Playhead und die
Metronom-Einstellungen.

## Zwischen grid view und staff view wechseln

Die mode bar bei der Partitur schaltet deren Darstellung um:

- `Grid` zeigt das Notenraster, Tooltip `Show the score as a note grid (G)`.
- `Staff` zeigt die Notenschrift, Tooltip `Show the score as staff notation (S)`.

Ein Druck auf `G` oder `S` bewirkt dasselbe, solange der Fokus nicht in einem Textfeld liegt. Die gewählte Ansicht wird in deinem Browser gemerkt und beim nächsten Öffnen der Anwendung wiederhergestellt.

## Zoom und Zen mode

Der Footer enthält die Zoom-Schaltflächen und den Umschalter für den Zen mode:

- `Zoom out` und `Zoom in` ändern den track viewer zoom in 10-%-Schritten zwischen 50 % und 150 %. Derselbe Wert steht
  als `Track viewer zoom` in den Settings zur Verfügung, zusammen mit einer Schaltfläche `Reset`.
- `Enter Zen mode` blendet die umliegenden Bedienelemente aus, sodass nur die Partitur bleibt; dieselbe Schaltfläche liest
  danach `Exit Zen mode`. Das Kapitel [Eine Partitur lesen](../using/presentation.md) beschreibt, was sich sonst noch
  ändert.

## Sprache der Oberfläche

`Settings` → `Language` schaltet die Oberfläche zwischen English, Deutsch, Português und Português (Brasil) um. Der
Standard `Automatic (…)` folgt dem Browser. Die Änderung gilt sofort und wird in diesem Browser gemerkt; [Eine Partitur
lesen](../using/presentation.md#sprache-der-oberfläche) beschreibt die Einzelheiten. Das Handbuch selbst bleibt englisch
und deutsch und zitiert die englischen Beschriftungen.

## Deine Arbeit speichern

Ein Badge neben dem Titel der Partitur sagt dir, wo die Partitur steht:

| Badge             | Bedeutung                                                                     |
| ----------------- | ----------------------------------------------------------------------------- |
| `Unchanged`       | Die Partitur wurde geladen und seither nicht bearbeitet.                      |
| `Unsaved changes` | Die Partitur unterscheidet sich von der auf dem Server gespeicherten Version. |
| `Saved`           | Die Partitur wurde während dieser Sitzung gespeichert.                        |

`Save Score` im Header schreibt die Partitur ins Backend und ist aktiviert, solange ungespeicherte Änderungen vorliegen. Im edit mode bewirkt `Ctrl+S` oder `Cmd+S` dasselbe. Das Verlassen des edit mode speichert zuerst, wenn eine Sitzung aktiv ist, und hält dich im edit mode, wenn das Speichern scheitert. Ohne angemeldetes Konto meldet `Save Score` `Sign in to save this score.`, und die Änderungen bleiben in der Kopie im Browser.

Hier passieren zwei voneinander unabhängige Dinge:

- **Der Browser hält eine Kopie** der Partitur, an der du arbeitest, sodass ein Neuladen deine Arbeit nicht verwirft.
- **Der Server hält die Partitur** erst nach dem Speichern, und nur wenn du Schreibzugriff darauf hast. Ein Speichern ohne
  Schreibzugriff scheitert, und die Anwendung meldet es.

Wenn du versuchst, die Seite mit ungespeicherten Änderungen zu verlassen, fragt die Anwendung, ob sie zuerst gespeichert werden sollen.

## Wo die Bedienelemente liegen

| Bereich      | Inhalt                                                                                                                           |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Header       | `Score Library`, `New Score`, `Edit Mode`, `Share score`, `Print`, `Export`, `Save Score`, Rückgängig und Wiederholen, `Settings`, Benutzermenü |
| playback bar | Zurückspulen, Abspielen und Stoppen, Tempo, Loop, Metronom, Count-in, Master-Lautstärke                                                          |
| mode bar     | `Grid` und `Staff`                                                                                                               |
| Footer       | Partiturnavigator (`Bar 5 of 32`), Zoom, Zen mode, die Dokumentationsschaltfläche kombinierter Builds, Versionsschaltfläche mit den Release Notes, notification center |

## Nächste Schritte

- [Die Score Library](../using/score-library.md) erklärt Tags, Set-Listen, neue Partituren, Importe und Freigaben.
- [Eine Partitur lesen](../using/presentation.md) erklärt die beiden Ansichten, Musikfonts und Themes.
- [Bearbeiten in der staff view](../using/staff-editing.md) beginnt mit der Noteneingabe.
