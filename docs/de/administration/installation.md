# Animada Score Book installieren

Eine Installation besteht aus zwei Teilen: einem Node.js-Backend mit einer Datenbank und der Browser-Anwendung, die dieses Backend ausliefert. Alles läuft auf einem Server; Benutzer brauchen nur einen Browser und die Adresse dieses Servers.

## Anforderungen

| Komponente     | Anforderung                                                                                    |
| -------------- | ---------------------------------------------------------------------------------------------- |
| Node.js        | 24.15 oder 26, wie im Feld `engines` von `package.json` angegeben                              |
| Datenbank      | MySQL oder MariaDB, vom Server aus erreichbar                                                 |
| Mail           | SMTP für Ersteinrichtung, Registrierung und von Administratoren angelegte Konten              |
| Datenbankkonto | Ein Benutzer, der Tabellen, Indizes und Fremdschlüssel in der Anwendungsdatenbank anlegen darf |
| Hostname       | Ein Name oder eine IP-Adresse, die Benutzer erreichen können                                   |
| Speicherplatz  | Das Paket selbst und die hochgeladenen Dateien unterhalb von `public/uploads`                  |

## HTTPS

Die Anwendung muss über HTTPS erreichbar sein: Das Cookie zur Sitzungserneuerung ist als `Secure` markiert, und ohne TLS verwirft der Browser es, sodass eine Sitzung nach 15 Minuten still endet, statt erneuert zu werden.

Das Backend selbst liefert reines HTTP und konfiguriert kein eigenes TLS. HTTPS kommt von dem, hinter dem das Backend sitzt: in der Entwicklung ist das der Vite-Dev-Server, der `https://localhost:5173` mit lokalen Zertifikaten ausliefert und `/api` und `/soundLib` an das Backend weiterleitet; im Betrieb ist es der Webserver der Hosting-Umgebung. In der Anwendung muss dafür nichts konfiguriert werden. `"trustProxy"` bleibt aus, solange der vorgelagerte Endpunkt den ursprünglichen Host und das Protokoll als Header weiterreicht und das Backend ihnen trauen soll; [Das Backend konfigurieren](configuration.md) dokumentiert den Schlüssel und [Sicherheitshinweise](security.md) erklärt das Cookie.

## Was das deployment package enthält

Das Paket wird im Repository mit `npm run package` gebaut. Es schreibt `dist-package/animada-score-book-<version>.tar.gz` und enthält:

| Pfad                                           | Zweck                                                                                   |
| ---------------------------------------------- | --------------------------------------------------------------------------------------- |
| `dist/`                                        | Die gebaute Browser-Anwendung                                                           |
| `server.js`                                    | Das Backend, mit allen Abhängigkeiten in eine Datei gebündelt                           |
| `public/`                                      | Musikfonts, Klangsamples, Logos und hochgeladene Dateien                                |
| `build/seed.sql`                               | Anfängliche Partituren, Instrumente und Tags für eine leere Datenbank                  |
| `migrations/`                                  | Das Schema und seine Migrationen                                                        |
| `package.json`                                 | Ein Manifest mit einem einzigen `start`-Skript und keinen Abhängigkeiten                |
| `backend-config.example.json`                  | Vorlage für die Konfigurationsdatei                                                     |
| `docs/en/`, `docs/images/`                     | Das englische Handbuch mit den Screenshots, die es zeigt                                |
| `readme.md`, `release-notes.md`, `License.txt` | Produktübersicht, Versionshistorie und Lizenz                                           |

Das Archiv enthält nie `backend-config.json`, `.env`-Dateien, `node_modules`, TypeScript-Quellen oder eine Lock-Datei.

Die Architecture Decision Records in `docs/adr/` und die Design Contracts in `docs/design/` bleiben im Repository. Sie beschreiben die Implementierung und nicht den Betrieb einer Installation, und das Kapitel [Architektur und Entscheidungen](../development/architecture.md) des Handbuchs verlinkt sie dort.

## Entpacken

```bash
tar -xzf animada-score-book-<version>.tar.gz
cd animada-score-book-<version>
```

Abhängigkeiten müssen nicht installiert werden: `server.js` bündelt das Backend einschließlich `mysql2`,
`jsonwebtoken`, `mime-types` und `nodemailer`. `dist/` enthält die Browser-Anwendung.
Datenbank und SMTP-Dienst sind dennoch erforderlich.

## Das Backend auf einem Server betreiben

Das Backend liefert die ganze Anwendung selbst aus: `dist/index.html`, die gebauten Assets, die API unter `/api`, die Klangbibliothek unter `/soundLib/` und die Dateien in `public/`. Daraus folgen zwei Konsequenzen, und beide sind zwingend, damit die Anwendung hochkommt:

1. **Das Arbeitsverzeichnis des Prozesses ist das Paketverzeichnis.** Jeder Pfad wird dagegen aufgelöst: `dist/`,
   `public/`, `migrations/`, `build/seed.sql` und `backend-config.json`. Starte den Prozess dort:

   ```bash
   cd /path/to/animada-score-book-<version>
   JWT_SECRET="<long random value>" node server.js
   ```

   Wenn das Hosting-Panel den Prozess von woanders startet, verwende `cd /path/to/animada-score-book-<version> && node server.js` als Startbefehl.

2. **Die Domain zeigt auf den Prozess, nicht auf einen Ordner.** Konfiguriere den Hostnamen als Reverse Proxy auf den
   Port aus `backend-config.json` (standardmäßig `3100`). Ein Document Root, der das Paketverzeichnis oder `dist/`
   statisch ausliefert, funktioniert nicht: Die Browser-Anwendung ruft `/api`, `/soundLib/` und `/public/uploads/` auf
   demselben Origin auf, und nur das Backend beantwortet sie.

**Binding und Frontend.** Die Beispiele binden an `0.0.0.0`, was auch der Standard ist, und die meisten Hoster brauchen genau das: Ihr Frontend terminiert TLS und leitet von einem anderen Host oder Container an die Anwendung weiter, ein Prozess, der auf `127.0.0.1` lauscht, verschwindet also aus der Domain, während alles andere richtig aussieht. Teste es, bevor du vom Standard abweichst: Stelle `host` auf `127.0.0.1`, starte neu, lade die Seite neu. Bleibt die Seite erreichbar, läuft der Forwarder auf demselben Host und die Loopback-Bindung hält den Port aus dem Netz; bricht sie, behalte `0.0.0.0`. Prüfe den Port auch einmal von außen, zum Beispiel mit `curl -I https://<host>:3100/`: Antwortet er, ist das Backend am Frontend vorbei erreichbar und gehört hinter eine Firewall. `"trustProxy"` bleibt `false`, solange das Frontend `X-Forwarded-For` nicht überschreibt, denn sonst kann jeder Client eine fremde Adresse behaupten und das Rate Limit der Anmeldung umgehen; [Das Backend konfigurieren](configuration.md) dokumentiert beide Schlüssel.

Das Paket hat keine `index.html` im Wurzelverzeichnis, und `dist/` ist kein Document Root; beides ist Absicht, weil das Backend die Oberfläche ausliefert. Prüfe ein neues Deployment mit `https://<host>/api?action=health`: Es antwortet mit `"status":"ok"` zusammen mit `"configLoaded":true`, `"database":"…"` und `"initialized":true`. Ein `404 Not found` für jede Adresse oder `"configLoaded":false` bedeutet, dass der Prozess in einem anderen Verzeichnis läuft; ein `Server Unreachable`-Dialog im Browser bedeutet, dass die Domain statisch statt über das Backend ausgeliefert wird. [Fehlerbehebung und bekannte Einschränkungen](../troubleshooting.md#die-seite-zeigt-not-found) führt das erste Symptom durch.

## Die Anwendung unter einem Unterpfad ausliefern

Das Frontend nimmt einen Basis-Pfad zur Build-Zeit (`--base <path>`). Eine Auslieferung, die weitere Dokumente aus der Wurzel des Origins bedient, baut die Anwendung mit `--base /app/`, sodass ihre Assets, Fonts und Samples unter `/app/` angefragt werden, während `/api`, `/soundLib/` und `/uploads/` absolute Serverrouten bleiben.

Die Anwendung selbst weiß nichts von diesem Aufbau: `--base` ändert nur die URLs, die sie ausgibt, ein Build ohne den Schalter behält `/`, und beide Auslieferungen teilen eine `backend-config.json`, eine Datenbank und einen Prozess. Registrierung und Demo-Katalog werden ebenfalls dort konfiguriert, siehe [Das Backend konfigurieren](configuration.md).

Ein Build mit `--base /app/` zeigt außerdem die Schaltfläche `Documentation` im Footer. Sie öffnet `<origin>/docs` in einem neuen Tab, die Website muss das veröffentlichte Handbuch also dort ausliefern. Ein Build aus der Wurzel des Origins hat keine Dokumentationsadresse und blendet die Schaltfläche aus; die Übergabe beim Anmelden folgt derselben Regel.

## Das Backend konfigurieren

Das Backend liest `backend-config.json` aus dem Verzeichnis, in dem es gestartet wird. Die Datei ist nicht optional: Sie enthält die Datenbankverbindung, und ohne brauchbaren Datenbankblock meldet der Browser nur, dass die Konfiguration fehlt. In einer Hosting-Umgebung werden Datenbankkonto und Zugangsdaten vom Hoster bereitgestellt, der von der Anwendung aus nicht erreichbar ist, diese Werte werden also immer von Hand eingetragen.

Lege die Datei aus der Vorlage an:

```bash
cp backend-config.example.json backend-config.json
```

Bearbeite Datenbank und Mail-Konfiguration. Eine MySQL-Konfiguration mit SMTP sieht beispielsweise so aus:

```json
{
    "host": "0.0.0.0",
    "port": 3100,
    "database": {
        "engine": "mysql",
        "host": "127.0.0.1",
        "port": 3306,
        "database": "animada",
        "user": "animada",
        "password": "secret"
    },
    "mail": {
        "host": "smtp.example.org",
        "port": 587,
        "secure": false,
        "user": "smtp-account",
        "password": "<SMTP password>",
        "from": "Animada Score Book <no-reply@example.org>",
        "publicUrl": "https://scores.example.org"
    }
}
```

Für MariaDB nutze `"engine": "mariadb"` und den passenden Port. PostgreSQL wird nicht unterstützt.
[Das Backend konfigurieren](configuration.md) beschreibt Schlüssel und Umgebungsvariablen.

Das Backend braucht außerdem die Umgebungsvariable `JWT_SECRET` und startet ohne sie nicht. Halte sie aus der Konfigurationsdatei heraus und stelle sie über den Dienstmanager bereit, zum Beispiel:

```bash
JWT_SECRET="<long random value>" node server.js
```

## Die Datenbank vorbereiten

Lege die Datenbank und einen Benutzer dafür vor dem ersten Start an. Das Backend legt beim Start die Tabellen in dieser Datenbank an; die Datenbank selbst legt es nicht an. Das Konto braucht das Recht, Tabellen, Indizes und Fremdschlüssel in dieser Datenbank anzulegen.

MySQL oder MariaDB:

```sql
CREATE DATABASE animada CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'animada'@'localhost' IDENTIFIED BY 'secret';
GRANT ALL PRIVILEGES ON animada.* TO 'animada'@'localhost';
```

## Der erste Start

```bash
JWT_SECRET="<long random value>" node server.js
```

Der Prozess verbindet sich mit der Datenbank, wendet die ausstehenden Migrationen an, importiert `build/seed.sql` in eine leere Datenbank und lauscht danach. Sobald das Schema bereit ist, protokolliert er `Backend initialised: <engine> @ <host>:<port>/<database>`; ein erfolgreicher Start endet mit einer Zeile wie:

```
Backend server listening on http://127.0.0.1:3100 (bound to 0.0.0.0:3100)
```

Der erste Teil der Zeile ist die Adresse, die du auf dem Server selbst verwenden kannst; der zweite Teil ist das Interface, an das der Prozess gebunden ist.

## Der Installationsassistent

Öffne die Adresse in einem Browser. Das Backend hat die Tabellen bereits angelegt und die Demodaten importiert, die Anwendung fragt also nach dem ersten Administrator:

1. `Finish Installation` fragt nach `Admin User` (`Email`, `Password`, `Confirm`, `Display Name`) und
   `Initial Group` (`Group Name`).

   ![Der Dialog Finish Installation](../../images/en/administration/first-run.png)

   *`Finish Installation` erfasst den ersten Administrator und eine Gruppe; die Schaltfläche unten sendet beides ab.*

2. Das Absenden schickt eine Bestätigungsmail und öffnet einen Wartebereich. Öffne den Link innerhalb von 24 Stunden,
   um Administrator und Anfangsgruppe anzulegen. `Resend link` fordert einen neuen Link an und macht den alten
   ungültig.
3. Wähle im Wartebereich `Reload page`. Wird eine Anmeldung verlangt, verwende die bestätigte Adresse und das Passwort.

![Der Wartebereich nach der Einrichtung: Empfängeradresse, nächste Schritte und die Schaltfläche Reload page](../../images/en/administration/email-confirmation.png)

*`Check your inbox` nennt die Empfängeradresse. Unten stehen `Open mail app`, `Resend link` und `Reload page`.*

Ohne Mail-Konfiguration wird die Anfrage verweigert, nicht offline abgeschlossen.
Korrigiere die SMTP-Einstellungen und starte das Backend neu.

Stattdessen erscheint `Backend Setup`, wenn keine brauchbare Konfiguration existiert oder das Backend die Datenbank nicht erreicht. Der Dialog zeigt Engine, Host, Port und Datenbankname aus der Konfiguration und bietet `Initialize Database`, was die ausstehenden Migrationen anwendet, sowie `Reset Database`, was jede Tabelle löscht und das Schema neu aufbaut.

![Der Dialog Backend Setup mit Engine, Host, Port und Datenbank](../../images/en/administration/backend-setup.png)

*Der Dialog `Backend Setup` zeigt die konfigurierte Verbindung und bietet an, die Tabellen anzulegen. Die Datenbank selbst muss bereits existieren.*

`Reset Database` ist für eine frische Installation gedacht oder für den Fall, dass ein Backup zur Hand ist; siehe [Backup, Restore und Upgrades](backup-restore-upgrades.md).

Meldet der Dialog `Backend configuration is missing or invalid.`, konnte das Backend `backend-config.json` nicht lesen. Die Meldung nennt, was fehlt; korrigiere die Datei und starte den Prozess neu.

## Eine bestehende Installation aktualisieren

Reguläre Upgrades beginnen bei **3.0.0 oder neuer**. Installationen vor 3.0.0 werden nicht vorausgesetzt.
Wer eine ältere Repository-Version betrieben hat, muss die gesamte Anwendungsdatenbank vor dem Start von 3.0.0
leeren und die Ersteinrichtung wiederholen. Altes Schema und Konten werden nicht konvertiert.
Sichere vor diesem destruktiven Schritt ein separates Backup.

[Backup, Restore und Upgrades](backup-restore-upgrades.md) erklärt Baseline, Backups und den regulären Ablauf ab 3.0.0.

## Verwandte Kapitel

- [Das Backend konfigurieren](configuration.md) dokumentiert jeden Konfigurationsschlüssel.
- [Sicherheitshinweise](security.md) erklärt Sitzungen, Cookies und Härtung.
- [Backup, Restore und Upgrades](backup-restore-upgrades.md) behandelt Backups und Migrationen.
