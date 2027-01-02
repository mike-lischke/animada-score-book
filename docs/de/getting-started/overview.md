# Was Animada Score Book ist

Animada Score Book hält das Repertoire einer Samba-Gruppe an einem Ort und macht es spielbar. Es ist eine Browser-Anwendung mit einem kleinen Backend: Das Backend speichert Partituren, Benutzer und Berechtigungen in einer Datenbank, und der Browser stellt sie dar, spielt sie ab und bearbeitet sie.

Alles in der Anwendung ist um eine bateria herum gebaut. Eine Partitur (englisch: score) ist ein rhythmisches Arrangement für mehrere Perkussionsinstrumente, so geschrieben, dass ein Spieler ihm auf dem Bildschirm folgen, es ändern und das Ergebnis im Browser hören kann.

## Was du tun kannst

| Aufgabe                                                                 | Kapitel                                                                               |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Partituren in einer Bibliothek durchsuchen und organisieren             | [Die Score Library](../using/score-library.md)                                        |
| Eine Partitur als Notenraster oder als Notenschrift lesen               | [Eine Partitur lesen](../using/presentation.md)                                       |
| Mit Metronom-Einstellungen, Count-in, mixer und ausgewählten Takten abspielen | [Wiedergabe und Üben](../using/playback.md)                                      |
| Noten, note styles, articulations, subdivisions und dynamics bearbeiten | [Bearbeiten in der staff view](../using/staff-editing.md)                             |
| Eine Partitur drucken oder als PDF speichern                            | [Drucken, PDF und MP3-Export](../using/printing-and-export.md)                        |
| Die Wiedergabe als MP3-Datei exportieren                                | [Drucken, PDF und MP3-Export](../using/printing-and-export.md)                        |
| Benutzer, Gruppen und Zugriffe administrieren                           | [Benutzer, Gruppen und Berechtigungen](../administration/users-groups-permissions.md) |
| Die Sprache der Oberfläche wechseln                                     | [Eine Partitur lesen](../using/presentation.md#sprache-der-oberfläche)                |

## Die Bausteine

Das Handbuch verwendet diese Begriffe durchgängig. Das [Glossar](../reference/glossary.md) definiert jeden davon.

| Begriff                | Bedeutung                                                                                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Partitur** (`score`) | Ein Musikstück: sein Titel, seine Taktart, sein Tempo, seine Takte (englisch: bar) und tracks                                |
| **track**              | Eine Zeile der Partitur, gespielt von einem Instrument                                                                       |
| **Takt** (`bar`)       | Eine Spalte der Partitur; Takte werden ab 1 gezählt                                                                          |
| **instrument**         | Ein Perkussionsinstrument mit einem festen Satz von note styles, Samples und Symbolen                                        |
| **note style**         | Eine spielbare Variante eines Instruments, etwa `Open`, `Muted` oder `Slap`, die Klang und Symbol zugleich festlegt          |
| **articulation**       | Eine an einer Note ergänzte Markierung, etwa `Accent`, `Ghost` oder `Damped`, die die Klangwahl des Instruments nicht ändert |
| **dynamics**           | Lautstärkemarken über mehrere Takte hinweg: Crescendo, Decrescendo und Forte                                                 |
| **subdivision**        | Eine Unterteilung einer Position des Taktes in ein tuplet, zum Beispiel ein Triplet                                          |

Eine Partitur entsteht über den Dialog `New Song` mit einem Titel, einer Taktart, einer Anzahl Takte, einem Tempo in BPM und den Instrumenten, die einen track erhalten. Verfügbar sind die Taktarten 4/4, 6/8, 5/4 und 7/8.

Elf Instrumenttypen stehen zur Verfügung, vom Agogô 2-Bell bis zu den drei Surdos. [Instrument- und Notationsreferenz](../instruments.md) erklärt jedes davon.

## Zwei Ansichten derselben Partitur

Jede Partitur hat zwei Darstellungen:

- Die **grid view** zeigt die Partitur als Matrix aus Takten und tracks. Jede Zelle trägt ein Symbol, was das rhythmische
  Muster leicht lesbar und schnell eingebbar macht.
- Die **staff view** zeigt die Partitur als Perkussionsnotation mit Schlüssel, Taktart, Notenhälsen, Balken und tuplets. Sie
  ist das, was die meisten Spieler lesen, und was die Druckausgabe enthält.

Beide Ansichten zeigen dieselben Daten, und beide lassen sich bearbeiten. Du kannst jederzeit wechseln, auch während der Wiedergabe, und die Position in der Partitur bleibt erhalten. [Eine Partitur lesen](../using/presentation.md) erklärt, wann welche Ansicht hilft.

![Notenschrift von Ijexá mit dem Playhead in Takt 5](../../images/en/presentation/staff-view.png)

*Animada Score Book zeigt eine Partitur als Perkussionsnotation während der Wiedergabe; dieselbe Partitur ist als Notenraster verfügbar.*

## Wo deine Daten liegen

Animada Score Book hat zwei Speicherorte, und der Unterschied ist wichtig, wenn du mit einer Partitur arbeitest:

- **Das Backend und seine Datenbank** halten die Partiturbibliothek, die Benutzerkonten, die Gruppen und die
  Berechtigungen. Derselbe Prozess liefert auch die Anwendung selbst aus, einschließlich der Musikfonts und der
  Klangsamples.
- **Dein Browser** hält die aktuelle Partitur und deine persönlichen Einstellungen, etwa die gewählte Ansicht, die
  Sprache der Oberfläche, den Musikfont, das Farbschema und den Zoom. Eine geöffnete Partitur übersteht ein Neuladen wegen dieser Kopie, aber sie ist
  nicht die Kopie auf dem Server und auf keinem anderen Gerät verfügbar.

Ein Speichern über `Save Score` schreibt die Partitur ins Backend, was Schreibzugriff auf diese Partitur erfordert. Ohne Schreibzugriff kannst du die Partitur trotzdem lesen und abspielen, und deine lokale Kopie behält deine eigenen Änderungen, ohne sie zu veröffentlichen.

Das Hosting folgt aus dieser Trennung: Ein Administrator installiert das Backend einmal, und alle anderen brauchen nur einen Browser und die Adresse dieser Installation. In der Entwicklung laufen Backend und Frontend stattdessen als zwei Prozesse; siehe [Entwicklungs-Setup](../development/setup.md).

## Anforderungen

| Bereich    | Anforderung                                                                                                                                           |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser    | Ein aktueller Browser mit Web Audio, `localStorage` und Unterstützung für ES-Module. Die Testsuite verwendet Chromium.                                |
| MP3        | Der MP3-Export braucht zusätzlich die MP3-Kodierung des Browsers; er ist in Chromium getestet.                                                        |
| Bildschirm | Desktop-, Tablet- und Telefon-Layouts werden unterstützt. Der Zoom ist manuell, von 50 % bis 150 %.                                                   |
| Netzwerk   | Der Browser muss das Backend erreichen. HTTPS ist nötig, damit Sitzungen erneuert werden, siehe [Sicherheitshinweise](../administration/security.md). |
| Server     | Node.js, MySQL oder MariaDB und SMTP für die Kontoeinrichtung; siehe [Installation](../administration/installation.md). |

## Demo-Modus

Ein Besucher ohne Sitzung arbeitet im Demo-Modus. Die Anwendung startet ohne Anmeldedialog, bietet im Header statt der Score Library den kuratierten Katalog der Lieder an und hält genau eine lokale Partitur: das Lied, mit dem die Demo geöffnet wurde, samt allen Änderungen daran. Einstellungen werden nicht gespeichert, die nächste Demo beginnt also wieder mit den Standardwerten.

Eine Demo hat keine Benutzer-, Gruppen- oder Berechtigungsoberfläche. Sie nutzt keine Sitzung, die dieser Browser bereits hält, beendet sie aber auch nicht, und sie kann nichts auf dem Server veröffentlichen. `Import BananaDrum Song…` ist der einzige Import einer Demo; die dabei entstehende Partitur bleibt lokal.

Drucken und MP3-Export funktionieren in einer Demo wie in einer normalen Sitzung. Beim Anmelden übernimmt die Sitzung die bearbeitete Demo-Partitur, die Arbeit läuft also als neue Partitur weiter und geht nicht verloren.

## Wie es weitergeht

- Neu in der Anwendung? Mach weiter mit [Deine erste Sitzung](first-steps.md).
- Du suchst, wie ein bestimmtes Instrument notiert wird? Siehe [Instrument- und Notationsreferenz](../instruments.md).
- Du richtest einen Server ein? Beginne mit [Animada Score Book installieren](../administration/installation.md).
