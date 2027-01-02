# Die Score Library

Die Score Library öffnet eine Sammlung von Partiturkarten im Dialog `Scores and Repertoires`. Suche mit Tags und
Titeltext nach einem Stück oder wähle eine Set-Liste für den Ablauf eines Konzerts. Einen Ordnerbaum gibt es nicht.

## Die Bibliothek öffnen

Drücke `Score Library` im Header. Die aktuelle Partitur bleibt hinter dem modalen Dialog geladen.
`Escape`, die Schließen-Schaltfläche oder ein Klick auf den Hintergrund schließt ihn.
Bei jedem Öffnen liest der Dialog die Sammlung einmal vom Backend; Filter eingrenzen, Titelsuche und Wechsel zwischen
Set-Listen arbeiten danach auf dieser Antwort, sodass die Karten ihre Position behalten und keine Interaktion auf eine
Anfrage wartet.

![Der Dialog Scores and Repertoires mit Filterfeld, Set-Listen-Chips und den ersten Partiturkarten](../../images/en/library/collection.png)

*Die Sammlung über der geöffneten Partitur: das Filterfeld mit der Zahl der Partituren, `Active set list` mit
`All Scores` und die Partiturkarten; bei der ersten Karte ist `Lineup` aufgeklappt.*

## Partiturkarten durchsuchen

Jede Karte zeigt Titel, Tags, Berechtigungsindikatoren und schreibgeschützte Angaben zu Tempo, Taktart, Taktzahl und
Dauer. Dauern bis zu einer Minute verwenden Sekunden; längere Dauern verwenden `m:ss min`.
`Lineup` klappt die Instrumente und ihre einzelnen Stimmen auf; mehrfach verwendete Instrumente bleiben
getrennte Spuren. Ein Klick auf den Titel öffnet die Partitur und schließt die Sammlung.

Die Karten bieten, soweit erlaubt, `Edit Tags`, `Copy Score URL`, `Group Access` und `Remove Score`.
Eine sichtbare Schaltfläche macht aus Lesezugriff keinen Schreibzugriff. Der Kopf des Dialogs bleibt stehen, während die
Kartenliste scrollt.

Auf dem Smartphone füllt der Dialog den Bildschirm, und die Karten stehen in einer Spalte untereinander. Lange Titel
werden gekürzt, damit die Kartenaktionen erreichbar bleiben.

![Die Sammlung auf dem Smartphone mit untereinander stehenden Partiturkarten](../../images/en/library/mobile-collection.png)

*Die Sammlung auf dem Smartphone: Die Set-Listen-Chips lassen sich seitlich scrollen, und jede Karte behält ihre
Aktionen neben dem Titel.*

## Mit Tags und Titeln filtern

Wähle vorhandene Tags im Filterfeld und tippe Text für die Titelsuche. Alle Bedingungen innerhalb einer Zeile müssen
zutreffen: Zwei Tags und ein Titeltext bedeuten **Tag A UND Tag B UND Titel enthält den Text**.
`Add a further tag group` ergänzt eine alternative Zeile. Zwischen den Zeilen gilt **ODER**.
Eine Zeile mit Caixa und eine mit Repinique findet beispielsweise Partituren mit mindestens einem dieser Instrumente.

![Zwei Filterzeilen: Carnival und Caixa in der ersten, Beginner in der zweiten](../../images/en/library/tag-filter.png)

*Zwei Tag-Gruppen: Partituren mit `Carnival` und `Caixa` oder Partituren mit `Beginner`. `Reset` leert beide Zeilen.*

`Reset` entfernt den manuellen Filter. Bei ausgewählter Set-Liste schränkt er diese Liste ein, statt zurück zu allen
Partituren zu wechseln. Ein nicht verfügbarer oder verweigerter Tag führt zu einer ausdrücklichen Meldung, nicht zu
einem stillschweigend erweiterten Ergebnis. Entferne ihn oder wähle `Reset filter`.

## Tags zuweisen

Mit `Edit Tags` auf einer Karte weist du vorhandene Tags zu oder entfernst Zuordnungen. Instrument-Tags werden
automatisch aus der Besetzung gepflegt. Die Auswahl bietet nur Tags, die das angemeldete Konto verwenden darf;
gleichnamige Tags werden durch ihren Eigentümerbereich unterschieden.

Tags und Partiturberechtigungen sind unabhängig. Das Teilen eines Tags macht seine Partituren nicht lesbar, und
Lesezugriff auf eine Partitur legt keine privaten Tags offen. Tags können nur Administratoren anlegen; Karten und Filter
wählen vorhandene Tags aus.

Der System-Tag `Demo` veröffentlicht eine Partitur. Nur ihr Eigentümer oder ein Administrator darf ihn zuweisen
oder entfernen. Die Zuweisung gewährt zugleich `World` Lesezugriff und nimmt die Partitur in den Demo-Katalog auf.
Das Entfernen nimmt diese Freigabe zurück, auch wenn sie bereits vor der Veröffentlichung bestand; andere
Gruppenfreigaben bleiben erhalten. Solange der Tag zugewiesen ist, kann der Berechtigungseditor World nicht
unabhängig davon entfernen.

## Tags und ihre Eigentümer verwalten

Jeder Tag gehört genau einem Eigentümer: einer Gruppe oder einem einzelnen Konto. Mitglieder und Administrator der
Eigentümergruppe dürfen den Tag verwenden, ein persönlicher Tag gehört seinem Konto. Weitere Gruppen können ihn nur
lesend erhalten. Die eingebauten Instrument-Tags und `Demo` gehören `Admins` und sind mit `World` geteilt, weshalb jedes
angemeldete Konto sie verwenden kann.

Der Eintrag `Tags` im Benutzermenü öffnet den Dialog `Tags`. Administratoren sehen ihn immer; ein anderes Konto sieht ihn,
wenn es mindestens einen Tag ändern darf, etwa als Mitglied oder Administrator der Gruppe, der er gehört. Der Dialog
listet das `Tag vocabulary` und darunter die `System tags`, die das Backend pflegt: die Instrument-Tags und `Demo`. Jede
Zeile zeigt die Farbe des Tags, seinen Eigentümer, wie viele lesbare Partituren ihn tragen und, wenn du den Tag ändern
darfst, mit welchen Gruppen er geteilt ist.

![Der Dialog Tags mit dem Tag vocabulary über den System tags](../../images/en/tags/tag-manager.png)

*Der Dialog `Tags`: Das Tag vocabulary zeigt Eigentümer, Partituranzahl und Freigaben; die System tags pflegt das
Backend.*

`Add tag` öffnet ein Formular mit diesen Feldern:

| Feld          | Bedeutung                                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------ |
| `Name`        | Der Text des Tags; er muss im Eigentümerbereich eindeutig sein und darf höchstens 64 Zeichen enthalten        |
| `Colour`      | Eine der festen Palettenfarben, die die Partiturkarten für das Badge des Tags verwenden                      |
| `Owner`       | `Private (you)` oder eine Gruppe. Nur Administratoren können ihn ändern                                      |
| `Shared with` | Weitere Gruppen, die den Tag nur lesend verwenden dürfen; die Eigentümergruppe erbt alle Rechte und fehlt hier |

![Das Formular Edit tag mit Name, Colour, Owner und freigegebenen Gruppen](../../images/en/tags/tag-form.png)

*`Edit tag` im Formular: die Eigentümergruppe und die Gruppen, mit denen der Tag geteilt ist.*

Nur Administratoren legen Tags an, und ein neuer Tag beginnt im Konto des anlegenden Administrators, sofern das Formular
keine Gruppe nennt. Nur ein Administrator darf einen Tag einem anderen Eigentümer zuordnen. Das Konto eines persönlichen
Tags sowie Mitglieder und Administrator der Eigentümergruppe dürfen einen Tag umbenennen, umfärben und löschen. Eine
Freigabe gewährt dieses Recht nie.

Das Löschen eines Tags entfernt ihn und alle Zuordnungen an Partituren. Ein Instrument-Tag lässt sich nicht löschen, und
der `Demo`-Tag behält seinen Eigentümer. Der Tag einer Set-Liste gehört dem Konto, das die Liste angelegt hat; das Löschen
dieses Tags löscht auch die Liste. Die Reichweite eines Tags ändert sich nur durch Freigaben, und eine Freigabe macht die
markierten Partituren nie lesbar.

Beim Upgrade auf 3.1.0 wandern Tags ohne Eigentümer in die Gruppe `Admins`; trägt die Gruppe den Namen bereits, bleibt
ihr Tag erhalten und die Zuordnungen des Duplikats wandern hinüber.

## Set-Listen und Ablauf

`Active set list` beginnt mit `All Scores` und zeigt die lesbaren Set-Listen mit der Anzahl ihrer lesbaren Partituren.
Eine ausgewählte Liste zeigt den gemeinsamen Ablauf und die Pausen oder Ansagen zwischen den Stücken.

![Die Set-Liste Summer Concert mit einer Ansage vor der ersten Partitur](../../images/en/library/set-list.png)

*`Summer Concert` ist ausgewählt: Der Ablauf beginnt mit einer Ansage, und eine Partitur kann eine Beschreibung
tragen, etwa den Ruf, der den Groove startet.*

Administratoren legen mit `Add set list` eine Liste an. Ihr eigener Tag bestimmt die Mitgliedschaft:
Zuweisen nimmt eine Partitur auf, Entfernen nimmt sie heraus. Es entsteht keine Kopie der Partitur.
Eigentümer und Administratoren können die Liste bearbeiten, umbenennen, löschen und teilen. Die Schlüssel-Schaltfläche
neben dem Listennamen öffnet `Group Access`, in dem Gruppen auf `Read` gezogen werden, um die Liste freizugeben.
Freigaben sind nur lesend, nie öffentlich über `World`, und gewähren keinen Zugriff auf die Partituren selbst.

![Der Set-Listen-Editor mit geöffnetem Group Access-Popover](../../images/en/library/set-list-permissions.png)

*`Group Access` im Set-Listen-Editor: Gruppen in `Read` dürfen die Liste auswählen.*

So bereitest du den Ablauf vor:

1. Wähle die Liste und drücke `Edit`.
2. Markiere Partiturkarten links, um Mitglieder aufzunehmen oder zu entfernen.
3. Ordne die Einträge im Editor mit den Verschiebe-Schaltflächen oder per Drag-and-drop.
4. Ergänze Beschreibungen und Symbole an Partituren sowie Elemente für Ansagen, Pausen oder Instrumentwechsel.
   Elemente können eine in Minuten eingegebene Dauer haben.
5. Verlasse die Bearbeitung mit demselben Schalter. Wähle `Save Changes`, `Ignore Changes` oder `Stay in Edit Mode`.

![Der Set-Listen-Editor mit Partiturkarten links und dem Ablauf rechts](../../images/en/library/set-list-editor.png)

*`Summer Concert` in Bearbeitung: Markierte Karten links sind Mitglieder; rechts steht der Ablauf mit Schaltflächen
zum Verschieben und Entfernen, `Edit` für Beschreibungen und `Insert element`, das eine Ansage oder Pause in die Liste
zieht.*

![Die Rückfrage, ob die Set-Liste vor dem Verlassen der Bearbeitung gespeichert werden soll](../../images/en/library/set-list-save-prompt.png)

*Wer die Bearbeitung mit ungespeicherten Änderungen verlässt, wird gefragt, was mit ihnen geschehen soll.*

Ungespeicherte Änderungen bleiben Entwürfe. Hat eine andere Sitzung die Liste geändert, verweigert das Backend eine
veraltete Aktualisierung, statt den neueren Ablauf zu überschreiben. Nicht lesbare Partituren werden Lesern nicht
offengelegt und behalten ihre gespeicherten Plätze; neue Mitglieder werden in einer eindeutigen Reihenfolge angehängt.

## Eine Partitur anlegen

`New Score` im Header öffnet den Dialog `New Song`:

| Feld             | Bedeutung                                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------------- |
| `Title`          | Der Name der Partitur; der Platzhalter ist `Untitled Arrangement`                                     |
| `Time Signature` | `4/4`, `6/8`, `5/4` oder `7/8`                                                                        |
| `Bars`           | Die Anzahl der Takte (englisch: bar), mit der die neue Partitur beginnt                               |
| `Tempo (BPM)`    | Das in der Partitur gespeicherte Tempo                                                                |
| `Instruments`    | Ein Eintrag pro Instrument; `Select All` und `Unselect All` helfen; mindestens eines ist erforderlich |

Der Dialog merkt sich Taktart, Tempo, Anzahl der Takte und Instrumentauswahl pro Browser. `Create` startet die neue Partitur im edit mode.

![Der Dialog New Song mit drei ausgewählten Instrumenten](../../images/en/library/new-score.png)

*`New Song` mit ausgewählten `Tamborim`, `Repinique` und `Caixa`; `Create` startet die Partitur, `Cancel` lässt die aktuelle unberührt.*

Eine neue Partitur existiert zunächst nur im Browser. Das erste `Save Score` legt ihren Eintrag in der Sammlung an.
Beim Anlegen aus der Sammlung können die Tags des aktiven Filters übernommen werden, soweit ihre Zuweisung erlaubt ist.

`New Score` ist deaktiviert, solange der edit mode aktiv ist, denn das Verlassen des edit mode ist es, was die aktuelle Partitur speichert und entsperrt.

## Eine Partitur importieren

`Import Score` in der Sammlung fragt nach einer `Score URL`. Es akzeptiert einen BananaDrum-Freigabelink und kann
ihn aus der Zwischenablage vorbelegen. Der Titel stammt aus `t`, ohne diesen Parameter heißt die Partitur
`Imported Score`. Nach dem Import wird die Sammlung aktualisiert; die Serveridentität der bereits im Editor
geöffneten Partitur bleibt unverändert.

![Der Dialog Import Score mit einem BananaDrum-Link](../../images/en/library/import-score.png)

*`Import Score` mit einem BananaDrum-Link in `Score URL`; `OK` importiert ihn in die Sammlung.*

BananaDrum kann eine Unterteilung über alle Noten einer früheren Unterteilung speichern. Der Import löst die
ersetzte Ebene zum gleichen Rhythmus auf, statt eine zusätzliche Verschachtelung zu erfinden. Leere Pulse nach
Unterteilungen behalten ihre richtigen Pausenlängen. Bereits importierte Partituren werden nicht automatisch
repariert; importiere die Quell-URL erneut.

## Eine Partitur teilen

`Copy Score URL` im Menü einer Partitur kopiert einen Link der Form `https://<host>/?score=<id>` und bestätigt es mit `Score URL copied to clipboard.` Der Link öffnet die Partitur direkt; ob der Empfänger sie öffnen kann, hängt von den unten beschriebenen Berechtigungen ab.

Die reine Symbolschaltfläche `Share score` im Header links neben `Print` (und im kompakten Überlaufmenü) kopiert denselben Link für die geladene Partitur.

## Partituren umbenennen und entfernen

Benenne eine Partitur über ihren Titel im Bearbeitungsmodus um. `Remove Score` löscht sie nach einer Bestätigung;
das lässt sich nicht rückgängig machen. Sichere vorher ein
[Inhaltsarchiv oder Datenbank-Backup](../administration/backup-restore-upgrades.md), wenn du später eine bearbeitbare
Kopie brauchst. PDF und MP3 erhalten nur die Ausgabe, nicht das bearbeitbare Arrangement.
Das Löschen einer Set-Liste entfernt die Liste, nicht ihre Partituren.

## Berechtigungsindikatoren

Der Indikator neben einem Namen zeigt nur Ausnahmezustände:

| Indikator              | Bedeutung                                                     |
| ---------------------- | ------------------------------------------------------------- |
| `Read-only`-Markierung | Du darfst den Eintrag öffnen und abspielen, aber nicht ändern |
| Globus                 | Der Eintrag ist in der Gruppe `World` und damit öffentlich    |
| keiner                 | Du darfst den Eintrag schreiben, und er ist nicht öffentlich  |

Eigentümer und Administratoren erhalten einen Tooltip `Group Access` auf dem Indikator und können ihn anklicken, um den Berechtigungseditor zu öffnen. Der Indikator lässt sich mit der Einstellung `Show permission indicator` abschalten.

## Der Group Access-Editor

`Group Access` auf einer Karte öffnet den Editor für diese Partitur:

- Der Kopf nennt den Eigentümer.
- `Read` und `Write` listen die Gruppen, die diesen Zugriff haben; jeder Chip lässt sich wieder entfernen.
- `Groups` listet die übrigen Gruppen. Ziehe eine Gruppe auf `Read` oder `Write`, um Zugriff zu vergeben.
- `Write` schließt Lesezugriff immer ein, und der Editor hält die Gruppe `World` schreibgeschützt.

![Der Group Access-Editor mit World in Read](../../images/en/library/group-access.png)

*`Read` enthält `World`, `Write` ist noch leer, und die übrigen Gruppen warten rechts darauf, hineingezogen zu werden.*

[Benutzer, Gruppen und Berechtigungen](../administration/users-groups-permissions.md) erklärt das zugrunde liegende Modell, die Gruppenpasswörter und die Gruppen `Admins` und `World`.

## Berechtigungen für mehrere Partituren ändern

Administratoren können mehrere Partituren gleichzeitig ändern. Die Schlüssel-Schaltfläche im Kopf der Sammlung,
beschriftet `Change permissions for multiple scores`, setzt eine Checkbox auf jede Karte und öffnet eine Leiste mit
`Select all`, `Clear selection` und `Edit permissions`. Der Dialog bietet die Bereiche `Read`, `Write` und
`Remove access` neben dem `Groups`-Vorrat: Ziehe Gruppen hinein wie bei einer einzelnen Partitur. Nur die dort
gesetzten Zugriffe ändern sich; andere Gruppenfreigaben der ausgewählten Partituren bleiben, wie sie sind. Das Ergebnis
nennt die aktualisierten Partituren, und ein teilweiser Fehler nennt, wie viele nicht geändert werden konnten.

![Die Score Library mit zwei ausgewählten Karten für eine Sammel-Berechtigungsänderung](../../images/en/library/bulk-permissions.png)

*Sammel-Berechtigungsmodus: Die Leiste bietet `Select all`, `Clear selection` und `Edit permissions`.*

![Der Sammel-Berechtigungsdialog mit Read, Write und Remove access](../../images/en/library/bulk-permission-dialog.png)

*Der Sammel-Dialog setzt nur die Gruppenfreigaben in seinen Bereichen `Read`, `Write` und `Remove access`.*

## Wer was darf

Das Backend entscheidet, nicht der Browser:

- **Lesezugriff** lässt dich eine Partitur öffnen, abspielen, drucken und exportieren, und er genügt, um ihn in diesem
  Browser zu bearbeiten.
- **Schreibzugriff** ist nötig, um eine vorhandene Partitur zu speichern oder zu entfernen.
  Anlegen und Importieren benötigen eine angemeldete Sitzung.
- **Eigentum** ergänzt den Editor `Group Access`.
- **Administratoren** dürfen jeden Eintrag und jede Berechtigung verwalten und entfernen.
- **Aufrufer ohne Sitzung** sehen jeden Eintrag der Gruppe `World` und sonst nichts. Eine Bibliothek haben sie nicht: Der Header einer Demo bietet stattdessen den kuratierten Katalog an, und nur ein direkter Link `?score=<id>` erreicht eine Partitur, die `World` gewährt.

Bearbeiten braucht keinen Schreibzugriff: Ohne angemeldetes Konto kannst du bei jeder Partitur, die du lesen kannst, den edit mode öffnen, und die Änderungen bleiben in diesem Browser. `Save Score` meldet dann `Sign in to save this score.` Ein angemeldetes Konto ohne Schreibzugriff wird abgewiesen, wenn es den edit mode betreten will, mit `You do not have permission to edit this score.`

## Partitursperren

Das Betreten des edit mode sperrt die Partitur im Backend, damit zwei Bearbeiter einander nicht stillschweigend überschreiben:

- Hält jemand anderes die Sperre, startet der edit mode nicht, und die Anwendung meldet `Score is being edited by <user> (since <date and time>)`.
- Sperren laufen nach 30 Minuten ab und werden freigegeben, wenn die Partitur gespeichert wird oder du den edit mode verlässt.
- Eine Sperre ist ein Entgegenkommen, keine Garantie: Das letzte Speichern gewinnt. Die [Sicherheitshinweise](../administration/security.md) führen dies und die übrigen Einschränkungen auf.

Wurde eine Partitur im Backend entfernt, während du sie geöffnet hast, legt Speichern sie als neuen Eintrag wieder an.

## Verwandte Kapitel

- [Deine erste Sitzung](../getting-started/first-steps.md) zeigt den ganzen Weg von der Anmeldung bis zum Speichern.
- [Benutzer, Gruppen und Berechtigungen](../administration/users-groups-permissions.md) erklärt Gruppen und Zugriffsregeln.
- [Eine Partitur lesen](presentation.md) behandelt die Ansichten, in denen die Bibliothek Partituren öffnet.
