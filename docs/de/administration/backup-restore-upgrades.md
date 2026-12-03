# Backup, Restore und Upgrades

Alles, was sich nicht neu erzeugen lässt, liegt in der Datenbank oder in den Dateien unterhalb von `public/uploads`. Dieses Kapitel zeigt, was zu schützen ist, wie man es sichert und was das Backend beim nächsten Start nach einem Upgrade tut.

## Was wo liegt

| Ort                | Inhalt                                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Datenbank          | Ordner, Partituren (englisch: score) und ihr Inhalt, Benutzer, Gruppen, Gruppenmitgliedschaften, Berechtigungsfreigaben, die Migrationshistorie und das Login-Audit |
| `public/uploads`   | Dateien, die über den Endpunkt für Instrumentenbilder hochgeladen wurden                                                                                            |
| Browser            | Oberflächeneinstellungen, die aktuelle Partitur als lokale Kopie und die Auswahl                                                                                    |
| deployment package | Anwendung, Musikfonts, Klangsamples und Migrationen — jederzeit ersetzbar                                                                                           |

Die Browser-Kopie ist eine Bequemlichkeit, kein Backup: Sie gehört zu einem Browserprofil und einem Gerät, und das Löschen der Daten dieser Seite entfernt sie.

## Die Datenbank sichern

Verwende den effektiven Datenbanknamen, den das Backend beim Start als `Backend initialised: <engine> @ <host>:<port>/<database>` ausgibt. In der Entwicklung kann das eine Branch-Datenbank sein, nicht der konfigurierte Name.

MySQL oder MariaDB:

```bash
mysqldump --single-transaction --routines --triggers -u animada -p animada > animada-$(date +%F).sql
```

PostgreSQL:

```bash
pg_dump -U animada -Fc animada > animada-$(date +%F).dump
```

Beide Befehle enthalten das Schema, die Daten und die Tabelle `migration_history`, auf die sich der nächste Start verlässt. `--single-transaction` hält einen MySQL-Dump konsistent, ohne die Tabellen zu sperren, solange sie InnoDB nutzen.

Kopiere auch das Upload-Verzeichnis, wenn je Dateien hochgeladen wurden:

```bash
tar -czf animada-uploads-$(date +%F).tar.gz public/uploads
```

## Inhaltsarchive

Ein Administrator kann den Inhalt einer Installation als eine einzelne JSON-Datei in eine andere laufende
Installation übernehmen, ohne Datenbank-Dump. Der Eintrag `Backup & Restore` im Benutzermenü öffnet den Ablauf; das
Backend prüft die Administratorrolle bei jedem Aufruf.

Ein Archiv enthält Partituren mit ihrem gepackten Inhalt, Set-Listen mit ihrer Laufreihenfolge, Gruppen, Instrumente,
Tags, Tag-Zuordnungen und Berechtigungen. Es enthält **keine Konten**, keine Mitgliedschaften, keine Passwörter, keine
Sitzungen, keine Score-Sperren und keine Dateien aus `public/uploads`; es kann also keinen Login wiederherstellen und
niemanden zum Administrator machen.

### Exportieren

Wähle `Download Archive`. Das Backend liest alle Bereiche auf einem konsistenten Datenbank-Snapshot, die Datei
beschreibt also einen einzigen Zeitpunkt. Ein Archiv ist auf 256 MiB und 500 000 Datensätze pro Bereich begrenzt.

### Wiederherstellen

1. Wähle die Archivdatei und die Bereiche, die wiederhergestellt werden sollen; voreingestellt sind alle.
2. Wähle `Preview Restore`. Sobald das Ergebnis bereitsteht, scrollt der Dialog dorthin.
   Eine Tabelle zeigt je Bereich, wie viele Objekte angelegt, wiederverwendet oder gebunden
   würden. Zähler zeigen die gesamte Objektzahl und die Zahl der anzulegenden Objekte sowie die ungelösten
   blockierenden Konflikte; Hinweise erscheinen unterhalb der Tabelle. Objekte, die eine Auswahl mit sich zieht,
   stehen mit dem Objekt zusammen, das sie angefordert hat, damit eine Set-Liste die mitgebrachten Partituren und
   Tags erklärt. Beim Vorschauen wird nichts geschrieben.
3. Ein blockierender Konflikt nennt Name und ID des Objekts und erklärt den nächsten Schritt. Wo eine Bindung möglich
   ist, wähle `Use destination object`; die Vorschau aktualisiert sich automatisch. Gleiche Namen begründen keine
   Identität. Ein Tag, dessen
   Instrument im Ziel bereits einen Tag hat, wird automatisch daran gebunden, weil die Datenbank nur einen Tag pro
   Instrument führt.
4. `Apply Confirmed Plan` fragt nach einer Bestätigung und schreibt dann alles in einer Transaktion. Hat sich das Ziel
   seit der Vorschau geändert, wird das Anwenden als veraltet abgelehnt und eine neue Vorschau verlangt. Ein Fehler
   rollt die gesamte Wiederherstellung zurück.

Admins und World stammen aus der Zielinstallation und lassen sich weder importieren noch binden. Enthält ein älteres
Archiv die passenden Systemgruppen als Datensätze, weist die Vorschau darauf hin, dass stattdessen die Gruppen der
Zielinstallation verwendet werden. Stimmen reservierter Name und ID einer Gruppe nicht überein, bleibt das ein
Konflikt; korrigiere ihn an der Quelle, bevor du ein neues Archiv erstellst.

Importierte Partituren und Set-Listen gehören dem Administrator, der das Archiv anwendet; ein zuvor privater Tag wird
für dieses Konto privat. Vorhandener Inhalt wird nie überschrieben, und derselbe Plan lässt sich nicht zweimal
anwenden.

### Was ein Inhaltsarchiv nicht ist

Es ergänzt einen Datenbank-Dump, es ersetzt ihn nicht. Es enthält kein Schema, keine Migrationshistorie, kein
Login-Audit, keine Sitzungen, keine Score-Sperren und keine hochgeladenen Bilder, und es kann eine beschädigte
Installation nicht reparieren. Das Ziel muss eine laufende Installation mit einem Administrator, den eingebauten
Gruppen Admins und World sowie den Deployment-Dateien sein.

## Wiederherstellen

1. Stoppe das Backend.
2. Lege eine leere Datenbank neu an und stelle dorthin wieder her.

   ```bash
   mysql -u animada -p animada < animada-2026-10-27.sql
   pg_restore -U animada -d animada animada-2026-10-27.dump
   ```

3. Stelle `public/uploads` neben der Anwendung wieder her.
4. Starte das Backend und prüfe das Protokoll: `All migrations already applied.` bedeutet, dass der Dump zur Version des
   Codes passt.
5. Prüfe das Ergebnis: Melde dich an, öffne eine Partitur, prüfe eine Gruppenfreigabe im Berechtigungseditor und spiele einen
   Takt (englisch: bar).

Eine Wiederherstellung in eine Datenbank, die bereits Tabellen enthält, scheitert an der ersten doppelten Tabelle. Lösche die Datenbank vorher und lege sie neu an, oder stelle in einen neuen Namen wieder her und lasse `backend-config.json` darauf zeigen.

## Migrationen beim Start

Das Backend wendet das Schema selbst an:

- Beim Start legt es `migration_history` an oder liest sie und wendet jede Datei aus `migrations/` an, die es noch nicht
  aufgezeichnet hat, in der Reihenfolge der Dateinamen.
- Jede angewendete Datei wird mit ihrer SHA-256-Checksumme gespeichert.
- Eine Migrationsdatei kann Abschnitte mit `-- @mysql` und `-- @postgres` tragen; der Runner führt nur die Abschnitte für
  die konfigurierte Engine aus, plus alles außerhalb solcher Markierungen.
- Ausstehende Migrationen laufen direkt nach dem Start des Prozesses, bevor er Anfragen annimmt. Das Protokoll listet
  sie, und `Backend initialised: …` erscheint, sobald das Schema bereit ist.

## Eine geänderte Migrationsdatei

Ändert sich eine Migrationsdatei, nachdem sie angewendet wurde — etwa bei einem Rebase —, scheitert der Start mit:

```
Migration "<file>" was modified after it was applied.
Drop the branch database and restart the server to re-apply all migrations.
```

Es gibt keine Down-Migrationen und keinen Reparaturschritt. Die einzigen Wege vorwärts sind das Wiederherstellen eines Backups, das zum Code passt, oder ein Neuaufbau der Datenbank, der jeden Benutzer und jede Partitur verliert. Deshalb wird `migrations/` als append-only behandelt.

## Zwischen Releases aktualisieren

1. Stoppe das Backend.
2. Entpacke das neue Paket in ein neues Verzeichnis.
3. Kopiere `backend-config.json` und `public/uploads` aus der alten Installation.
4. Starte das Backend mit `node server.js`. Die ausstehenden Migrationen laufen sofort, bevor der Prozess zu lauschen beginnt.

Nach dem Upgrade:

- Der Browser hält möglicherweise noch die vorherige Version der Anwendung; ein Neuladen holt die neue.
- Sitzungen überleben, solange `JWT_SECRET` gleich bleibt.
- Der Footer zeigt die Version der Anwendung, die der Browser geladen hat, ein Neuladen nach dem Upgrade bestätigt also
  die neue Version.

## Branch-Datenbanken in der Entwicklung

In einem Checkout hängt das Backend den aktuellen Branch an den Datenbanknamen an, wie in [Das Backend konfigurieren](configuration.md) beschrieben.

- `npm run db:cleanup` listet Datenbanken, deren Branch nicht mehr existiert, und gibt die `DROP DATABASE`-Befehle zum
  manuellen Ausführen aus.

Eine Abweichung der Checksumme in der Entwicklung bedeutet meist, dass der Branch rebased wurde; das Löschen der Branch-Datenbank ist die vorgesehene Abhilfe.

## Die Datenbank als letztes Mittel zurücksetzen

`Reset Database` im Dialog `Backend Setup` löscht jede Tabelle und baut das Schema neu auf. Danach existieren die Seed-Daten und das geteilte Konto `anonymous` wieder, und `Finish Installation` fragt nach dem ersten Administrator.

Alles andere ist weg: Partituren, Benutzer, Gruppen, Freigaben und das Login-Audit. Exportiere, was du brauchst, und lege ein Backup an, bevor du es nutzt.

## Verwandte Kapitel

- [Animada Score Book installieren](installation.md) behandelt den ersten Start und den Assistenten.
- [Das Backend konfigurieren](configuration.md) erklärt die Datenbankeinstellungen und die Branch-Datenbanken.
- [Fehlerbehebung und bekannte Einschränkungen](../troubleshooting.md) listet die Einschränkungen rund um Migrationen
  und Backups.
