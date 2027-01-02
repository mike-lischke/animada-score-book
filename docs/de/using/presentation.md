# Eine Partitur lesen: grid view, staff view, Musikfonts und Themes

Dieses Kapitel handelt vom Betrachten einer Partitur (englisch: score) statt vom Ändern: die beiden Darstellungen, die Wahl von Font und Farbe und die Bedienelemente, die auf einem Bildschirm jeder Größe helfen.

## grid view

Die grid view legt die Partitur als Matrix aus:

- Jeder Takt (englisch: bar) ist eine Spalte, jeder track eine Zeile.
- Jede Zelle trägt ein Symbol, pro track eingefärbt, sodass ein rhythmisches Muster als Form erscheint.
- Alle Takte der Partitur werden gerendert, was die grid view zur schnelleren Ansicht macht, um ein ganzes Stück zu überblicken.

Die grid view wird zum Bearbeiten in [Bearbeiten in der grid view](grid-editing.md) beschrieben; die darstellerischen Aspekte sind das Symbol pro Zelle und die Farbe, die den track kennzeichnet.

![grid view von Ijexá mit einer Spalte pro Takt und einer Zeile pro track](../../images/en/presentation/grid-view.png)

*Takte 3 bis 5 von Ijexá in der grid view: ein Symbol pro Schritt, pro track eingefärbt.*

## staff view

Die staff view zeigt Perkussionsnotation:

- Jeder track bekommt eine eigene Systemzeile mit einem Perkussionsschlüssel.
- Notenwerte, Pausen, Notenhälse, Balken und tuplets werden wie in gedruckter Musik gezeichnet.
- Articulations wie Akzente, Geisternoten-Klammern und Dämpfungszeichen stehen neben den Notenköpfen.
- Die Taktart steht am Anfang, und Wiederholungstaktstriche erscheinen dort, wo die Partitur sie hat.

Das ist die Ansicht, die die meisten Spieler lesen, und die die Druckausgabe verwendet.

![staff view von Ijexá während der Wiedergabe, mit dem Playhead in Takt 5](../../images/en/presentation/staff-view.png)

*Dieselbe Passage als Notenschrift während der Wiedergabe; die blaue Linie ist der Playhead, der Footer nennt die sichtbaren Takte.*

## Zwischen den Ansichten wechseln

Die mode bar bei der Partitur trägt zwei Segmente:

| Segment | Tooltip                                | Tastenkürzel |
| ------- | -------------------------------------- | ------------ |
| `Grid`  | `Show the score as a note grid (G)`    | `G`          |
| `Staff` | `Show the score as staff notation (S)` | `S`          |

Die Kürzel funktionieren, solange der Fokus nicht in einem Textfeld liegt. Ein Wechsel ist während der Wiedergabe möglich und behält die Position in der Partitur. Die zuletzt gewählte Ansicht wird in deinem Browser gemerkt.

## Sprache der Oberfläche

`Settings` → `Language` wählt die Sprache der Oberfläche:

| Wahl                   | Bedeutung                                                                    |
| ---------------------- | ---------------------------------------------------------------------------- |
| `Automatic (<language>)` | Folgt dem Browser; die Klammer nennt die gerade wirksame Sprache           |
| `English`              | Englisch                                                                     |
| `Deutsch`              | Deutsch                                                                      |
| `Português`            | Europäisches Portugiesisch                                                   |
| `Português (Brasil)`   | Brasilianisches Portugiesisch                                                |

Die Wahl gilt sofort, ohne Neuladen, und wird für den nächsten Start in deinem Browser gespeichert. Die Sprache
bestimmt auch, wie Zahlen, Datumsangaben und Pluralformen geschrieben werden, und formuliert die Meldungen des Backends.
`Automatic` nimmt die erste Browsersprache, die dieser Build unterstützt; nennt der Browser keine davon, bleibt die
Oberfläche englisch. Der Demo-Modus speichert keine Einstellungen und startet daher wieder mit der Wahl des Browsers.

Das Handbuch selbst bleibt englisch und deutsch und zitiert die englischen Beschriftungen. Die Oberflächensprache ändert
nichts an Partiturinhalten, Titeln, Tag-Namen, Instrumentnamen oder Set-Listen-Notizen.

## Musikfonts

`Settings` → `Music font` entscheidet, welcher SMuFL-Font Noten, Pausen, Schlüssel und Taktstriche zeichnet:

| Font        | Hinweis                     |
| ----------- | --------------------------- |
| `Bravura`   | Der Standard, von Steinberg |
| `Eugene`    | Von Mikko Patama            |
| `Gootville` |                             |
| `Leipzig`   |                             |
| `Leland`    |                             |
| `Petaluma`  |                             |
| `Sebastian` |                             |

Jeder Font bringt eigene Satzmetriken mit, sodass sich Abstände und Formen der Notenköpfe mit ihm ändern; die Wiedergabe bleibt unberührt. Die Info-Schaltfläche neben der Liste zeigt Version, Copyright, Lizenz und Quelle des Fonts. Alle mitgelieferten Fonts stehen unter der SIL Open Font License.

Die Auswahlliste zeichnet jeden Eintrag als Probe in seinem Font, sodass du sie vor der Wahl vergleichen kannst.

![Der Musikfont-Wähler mit Proben pro Font](../../images/en/settings/music-font-picker.png)

*Der Wähler zeichnet jeden Fontnamen im Font selbst, sodass der Vergleich vor der Wahl beginnt.*

![Das Info-Popup des Fonts](../../images/en/settings/music-font-info.png)

*Die Info-Schaltfläche neben dem Wähler nennt Version, Copyright, Lizenz und Quelle des gewählten Fonts; hier Bravura 1.482.*

![Derselbe Takt in Bravura, Leipzig, Petaluma und Sebastian](../../images/en/presentation/music-fonts.png)

*Ein Takt von Ijexá in vier der mitgelieferten Fonts: Bravura (Standard), Leipzig, Petaluma und Sebastian.*

## Farbschemata

`Settings` → `Color theme` bietet:

- `Auto`, das der hellen oder dunklen Einstellung des Betriebssystems folgt.
- Vier helle Themes: `Light+`, `Light High Contrast`, `Quiet Light`, `Solarized Light`.
- Neun dunkle Themes: `Dark+`, `Dark High Contrast`, `Abyss`, `Kimbie Dark`, `Monokai`, `Monokai Dimmed`, `Red`,
  `Solarized Dark`, `Tomorrow Night Blue`.

Ein Theme ändert die Farben der Oberfläche. Die Wahl wird in deinem Browser gespeichert und gilt auch beim nächsten Start.

![Derselbe Takt in vier Farbschemata](../../images/en/presentation/themes.png)

*Zwei helle und zwei dunkle Themes auf demselben Takt: `Light+`, `Dark+`, `Monokai Dimmed` und `Solarized Light`.*

## Zoom

Der track viewer zoom skaliert den Partiturbereich und ist an zwei Stellen verfügbar:

- Über die Schaltflächen `Zoom out` und `Zoom in` im Footer.
- Über `Settings` → `Track viewer zoom`, zusammen mit einer Schaltfläche `Reset`.

Der Bereich reicht von 50 % bis 150 % in Schritten von 10, mit 100 % als Standard. Der Zoom ist manuell: Es gibt keinen Pinch- oder Radzoom. `Fit width` und `Fit page` gibt es nur in der print preview.

`Settings` → `Metronome` wählt den Klick-Klang (`Beep`, `Click` oder `Muted`) und seine Lautstärke von 0 % bis 100 %; beim Wechsel des Klangs erklingt eine kurze Hörprobe. [Wiedergabe und Üben](playback.md#metronom-und-count-in) beschreibt die Auswahl und wie die Lautstärke mit `Master volume` zusammenspielt.

![Der Dialog Settings](../../images/en/settings/settings-rows.png)

*Die Einstellungszeilen unterhalb der Sprachwahl: Farbschema, Musikfont, Metronom-Klang und -Lautstärke, track viewer zoom
mit `Reset`, der Schalter für das automatische Verlängern und der Berechtigungsindikator.*

## Der Score-Header und die Tags

Der Header zeigt `Score Library › <title>` mit dem Partiturtitel und seiner Aufführungsstatistik. Benutzer-Tags sitzen in
einem kompakten Tag-Menü neben dem Titel: Die Schaltfläche zählt sie und öffnet eine Liste, in der sich Tags hinzufügen
und entfernen lassen. Instrument-Tags folgen den tracks und sind Filterdaten, deshalb zeigt der Player sie nicht als
Tags an. Die reine Symbolschaltfläche `Share score` links neben `Print` kopiert die Partitur-URL; [Die Score
Library](score-library.md) beschreibt Tag-Verwaltung, Filterung und Teilen.

![Der Score-Header mit vergrößertem Titel und geöffnetem Tag-Menü](../../images/en/presentation/header-tags.png)

*Der Header mit dem vergrößerten Partiturtitel und dem geöffneten Tag-Menü; das Menü fügt Benutzer-Tags hinzu und
entfernt sie.*

## Der Partiturnavigator

Der Footer zeigt, wo du bist, und lässt dich springen:

- Die Beschriftung liest `Bar 5 of 32`, oder `Bars 5 – 9 of 32`, wenn mehr als ein Takt sichtbar ist.
- Der Streifen daneben repräsentiert die ganze Partitur; Ziehen verschiebt den Ausschnitt.

Ein Build, der die Anwendung unter `/app/` einer Website ausliefert, trägt neben der Versionsschaltfläche zusätzlich eine
Schaltfläche `Documentation` mit Buchsymbol. Sie öffnet das veröffentlichte Handbuch in einem neuen Tab; laufende
Partitur, Auswahl und Wiedergabe bleiben unverändert. Ein Build aus der Wurzel des Origins hat keine Dokumentationsadresse
und zeigt die Schaltfläche nicht.

![Der Footer mit Navigator, Zoom, Zen mode, Version und Benachrichtigungen](../../images/en/presentation/footer.png)

*Der Footer von links nach rechts: die sichtbaren Takte, der Navigatorstreifen, der Zoom-Schrittregler, Zen mode, die Versionsschaltfläche mit den Release Notes und die Glocke des notification center. Ein kombinierter Build ergänzt die Dokumentationsschaltfläche neben der Version.*

## Release Notes

Die Versionsschaltfläche am rechten Ende des Footer öffnet die Release Notes: jede veröffentlichte Version, die neueste zuerst, jeweils mit einer kurzen Liste ihrer Änderungen. `Close` führt zur Partitur zurück. Die Notizen gehören zum laufenden Build, beschreiben also die Version, die die Schaltfläche nennt.

![Der Dialog Release Notes](../../images/en/presentation/release-notes.png)

*Der Dialog Release Notes, geöffnet über die Versionsschaltfläche: die Versionshistorie, die neueste zuerst, mit `Close` unten rechts.*

## Zen mode

`Enter Zen mode` im Footer reduziert den Bildschirm auf die Partitur:

- Header und mode bar verschwinden, und der Titel der Partitur rückt über die Notation.
- Das Tag-Menü und das Speicher-Badge sind im Zen mode ausgeblendet.
- Die track-Spalte behält nur die Instrumentnamen.
- Bearbeiten ist nicht möglich, solange der Zen mode aktiv ist.
- Ziehen mit dem Zeiger verschiebt die Partitur in beide Richtungen.

Dieselbe Schaltfläche im Footer liest dann `Exit Zen mode` und stellt das volle Layout wieder her. `Escape` hebt außerhalb des Zen mode die Auswahl auf, verlässt den Zen mode aber nicht.

![Zen mode von Ijexá: nur Instrumentnamen und Notation bleiben](../../images/en/presentation/zen-mode.png)

*Zen mode: kein Header, keine mode bar, nur Instrumentnamen in der track-Spalte.*

## Telefone und Tablets

Das Layout passt sich der verfügbaren Breite an:

- Auf schmalen Bildschirmen faltet die playback bar Loop, Metronom, Count-in und Lautstärke in das Menü
  `More playback controls`, und der Footer faltet Zoom, Dokumentationsschaltfläche und Versionsschaltfläche in ein eigenes Menü.
- Die Score Library öffnet sich als responsive modale Sammlung über der Partitur.
- Ein Dialog öffnet sich ohne Bildschirmtastatur; sie erscheint erst beim Tippen in ein Textfeld, sodass der Inhalt
  sichtbar bleibt.
- Der Partiturbereich behält dieselben Ansichten, grid view und staff view bleiben also nutzbar.

![Die staff view auf einem Telefon](../../images/en/presentation/mobile-staff.png)

*390 Pixel breit: die mode bar über der Partitur, die Ticker-Beschriftungen auf Symbole reduziert und die playback bar auf `Play`, Tempo und ein Menü zusammengefaltet.*

![Die grid view auf einem Tablet](../../images/en/presentation/tablet-grid.png)

*1024 Pixel breit: der Header behält jede Aktion, der mixer bleibt neben der Partitur ausgeklappt.*

## Das notification center

Nachrichten erscheinen als Toasts und werden hinter der Glocke im Footer gesammelt:

- Der Tooltip der Schaltfläche zählt neue Nachrichten, zum Beispiel `2 new notifications`.
- Ein Klick darauf öffnet die Historie früherer Nachrichten; ein weiterer Klick oder `Hide notifications` schließt sie.
- Ein Nicht-stören-Zustand unterdrückt gewöhnliche Nachrichten; Fehler werden weiterhin angezeigt.

![Das notification center mit der gesammelten Paste-Warnung](../../images/en/presentation/notification-center.png)

*Die Historie mit ihren Steuerelementen zum Leeren, für Nicht stören und zum Ausblenden; der Header zählt die Nachrichten, die noch neu sind.*

## Verwandte Kapitel

- [Bearbeiten in der staff view](staff-editing.md) und [Bearbeiten in der grid view](grid-editing.md) behandeln das Ändern der
  Partitur in beiden Darstellungen.
- [Instrument- und Notationsreferenz](../instruments.md) erklärt die Symbole, die du siehst.
- [Drucken, PDF und MP3-Export](printing-and-export.md) behandelt das gedruckte Ergebnis.
