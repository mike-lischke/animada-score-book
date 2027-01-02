# Benutzer, Gruppen und Berechtigungen

Konten entscheiden, wer eine Partitur lesen und ändern darf. `Users & Groups` ist über das Überlaufmenü im Header
erreichbar. Nicht-Administratoren sehen `My Groups`, ohne den Bereich `Users`, und können nur die Gruppen ändern,
die sie administrieren.

## Der erste Administrator

Der erste Administrator wird direkt nach der Initialisierung der Datenbank im Dialog `Finish Installation` angelegt:

- `Admin User`: `Email`, `Password`, `Confirm` und `Display Name`.
- `Initial Group`: ein `Group Name` für die Gruppe, der neue Benutzer zugeordnet werden können.

Das Absenden schickt eine Bestätigungsmail. Öffne den Link und wähle im Wartebereich `Reload page`.
Das bestätigte Konto wird Mitglied von `Admins` und erhält damit Verwaltungsrechte. `Resend link` fordert bei Bedarf
einen neuen Link an. SMTP ist auch für den ersten Administrator erforderlich.
[Animada Score Book installieren](installation.md) beschreibt diesen Ablauf.

## Benutzer

Der Dialog enthält getrennte Bereiche `Users` und `Groups` mit Zählern, keine Tabs.
Benutzerzeilen zeigen Initialen, Anzeigename, E-Mail-Adresse und Status. `admin` markiert Mitglieder von `Admins`,
`pending` eine unbestätigte Adresse. `Add user` legt ein Konto an, `Edit user` bearbeitet es.

Der Dialog `Edit` enthält:

| Feld               | Regeln                                                                 |
| ------------------ | ---------------------------------------------------------------------- |
| `Email`            | Gültige, eindeutige E-Mail-Adresse                                     |
| `Display Name`     | Anzeigename; standardmäßig die E-Mail-Adresse                         |
| `New Password`     | Nur beim Bearbeiten: mindestens 6 Zeichen, oder leer zum Beibehalten   |
| `Group Membership` | Beliebig viele Gruppen, als Chips mit Autovervollständigung eingegeben |

![Der Dialog Add User mit E-Mail, Anzeigename und einer Gruppe](../../images/en/administration/user-form.png)

*`Add User` ohne Passwortfeld: Die Einladungsmail bittet den neuen Benutzer, selbst eines zu wählen.*

Beim Anlegen wird kein Passwort vergeben. Die Einladung führt zur Backend-Seite `Choose your password`, auf der
der Empfänger mindestens sechs Zeichen wählt und seine Adresse bestätigt. Eine separate Website ist nicht nötig;
bis dahin kann sich das Konto nicht anmelden.

![Die Backend-Seite Choose your password](../../images/en/administration/invitation.png)

*Die Seite, die der Einladungslink öffnet: `Password`, `Repeat the password` und `Save password and continue`.*

Unbestätigte Konten bieten `Resend verification email` statt eines Passwort-Resets. Bestätigte Konten bieten
`Reset password`, das `Reset Password` mit `New Password` und `Set Password` öffnet.
Löschen entfernt das Konto und seine Mitgliedschaften; das letzte Mitglied von `Admins` lässt sich nicht löschen.

![Der Dialog Users & Groups mit den Bereichen Users und Groups](../../images/en/administration/users.png)

*`Users & Groups`: Jede Benutzerzeile zeigt Initialen, Name und Adresse, das Abzeichen `admin` oder
`Pending verification` sowie die Aktionen Bearbeiten, Passwort zurücksetzen oder Bestätigung erneut senden, und
Löschen.*

## Gruppen

Der Bereich `Groups` zeigt Gruppennamen, Administratorstatus und ein Schloss bei gesetztem Gruppenpasswort.
`Add group`, `Edit Group` und `Delete Group` werden soweit erlaubt angeboten.
Der Gruppendialog trennt Einstellungen und Mitglieder in zwei Karten:

| Feld       | Bedeutung                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------- |
| `Name`     | Der Gruppenname, beim Anlegen gesetzt und eindeutig                                         |
| `Admin`    | Suche und wähle einen Benutzer; Leeren lässt die Gruppe ohne Administrator                  |
| `Password` | Ein optionales geteiltes Passwort, das den Gruppen-Login ermöglicht                         |
| `Members`  | Suche in `Add member` zum Hinzufügen; jede Mitgliederzeile bietet eine Entfernen-Schaltfläche |

Ein Gruppenadministrator darf diese Gruppe verwalten, ohne Administrator der Installation zu sein.

![Der Dialog zur Verwaltung der Gruppe Percussion Section](../../images/en/administration/groups.png)

*`Manage Percussion Section`: noch kein Administrator zugewiesen, ein optionales geteiltes Passwort und drei
Mitglieder.*

Die Auswahlfelder unterstützen Tippen und Tastaturnavigation. `Admins` und `World` haben nie einen individuellen
Administrator. `My Groups` zeigt auch Gruppen, denen ein Nicht-Administrator angehört; nur selbst administrierte
Gruppen lassen sich ändern.

## Gruppen-Login

Hat eine Gruppe ein geteiltes Passwort, akzeptiert der Tab `Group` des Dialogs `Sign In` den Gruppennamen und dieses Passwort. Das ist für ein geteiltes Gerät oder einen Proberaum gedacht, in dem niemand ein persönliches Passwort tippen will.

Im Hintergrund zählen drei Regeln:

- Ein Gruppen-Login nutzt das geteilte Konto `anonymous`, alle Gruppen-Logins erscheinen dem Backend also als derselbe
  Benutzer.
- Die Sitzung trägt nur diese Gruppe plus `World`; andere Gruppenmitgliedschaften des Kontos gelten nicht.
- Jede Kontozeile hält ein Refresh-Token, ein neuer Gruppen-Login auf demselben Server beendet also die vorherige
  Gruppensitzung.

![Der Dialog Sign In im Tab Group](../../images/en/administration/group-login.png)

*Der Tab `Group` fragt nach einer Gruppe und ihrem geteilten Passwort. Die Auswahlliste liest `No groups available`, solange keine Gruppe ein Passwort hat.*

## Die Gruppen `Admins` und `World`

Beide Gruppen existieren immer und verhalten sich anders als gewöhnliche Gruppen:

- Mitglieder von `Admins` umgehen jede Berechtigungsprüfung. Die Mitglieder der Gruppe lassen sich bearbeiten, aber die
  Gruppe lässt sich nicht löschen, kann kein Passwort bekommen, und der letzte verbleibende Administrator lässt sich
  nicht entfernen.
- `World` ist die öffentliche Gruppe. Mit ihr geteilte Partituren sind öffentlich lesbar.
  Die Gruppe lässt sich weder bearbeiten noch löschen; ihre Freigaben sind nur lesend.
  Neue Partituren sind standardmäßig privat. Der Tag `Demo` veröffentlicht ausdrücklich über eine World-Freigabe;
  siehe [Die Score Library](../using/score-library.md#tags-zuweisen).

## Eigentum und Partiturzugriff

Jede Partitur hat einen Eigentümer und ausdrückliche Gruppenfreigaben:

1. Administratoren haben vollen Zugriff auf alles.
2. Der Eigentümer eines Eintrags hat Lese- und Schreibzugriff darauf.
3. Eine Gruppenfreigabe gewährt Lese- oder Schreibzugriff auf diese Partitur. Schreiben schließt Lesen ein.

Die Sammlung hat keine Ordnervererbung. Tags und Set-Listen gewähren keinen Partiturzugriff:
Eine Gruppe mit einer freigegebenen Set-Liste benötigt weiterhin Leserechte auf deren Partituren.

`Write` schließt `read` immer ein. Ein Aufrufer ohne Sitzung hält nur, was `World` gewährt, und ein registriertes Konto startet ohne Gruppenmitgliedschaft, sieht also nichts über das hinaus, was `World` öffnet.

## Der Group Access-Editor

`Group Access` auf einer Partiturkarte zeigt Eigentümer, `Read`, `Write` und übrige Gruppen zum Hineinziehen.
Nur Eigentümer und Administratoren verwalten Freigaben. World bleibt nur lesend und lässt sich bei zugewiesenem
`Demo` nicht entfernen. [Die Score Library](../using/score-library.md) beschreibt die Bedienung.

## Tags und Set-Listen

Jeder Tag gehört genau einem Eigentümer: einer Gruppe oder einem Konto. Das Konto eines persönlichen Tags sowie
Mitglieder und Administrator der Eigentümergruppe dürfen einen Tag umbenennen, umfärben und löschen. Weitere Gruppen
können den Tag nur lesend erhalten, sodass ihre Mitglieder ihn verwenden, aber nicht ändern. Ein Tag wird nicht
sichtbar, nur weil jemand eine markierte Partitur lesen darf, und eine Zuweisung gewährt nie Partiturzugriff.

Tags legen nur Administratoren an; der Eintrag `Tags` im Benutzermenü öffnet das Vokabular mit seinen
Eigentümerbereichen und Freigaben. Instrument-Tags und `Demo` gehören `Admins`, werden automatisch gepflegt oder sind
eingebaut und mit `World` geteilt, weshalb jedes angemeldete Konto sie verwenden kann. Instrument-Tags lassen sich nicht
löschen. [Die Score Library](../using/score-library.md#tags-und-ihre-eigentümer-verwalten) beschreibt den Dialog.

Set-Listen gehören ihrem Ersteller und lassen sich über die Schaltfläche `Group Access` im Set-Listen-Editor nur
lesend mit Gruppen teilen. Nur Eigentümer und Administratoren ändern Mitgliedschaft, Ablauf und Zugriff.
Set-Listen können weder mit World geteilt noch anonym verwendet werden.

## Die Datenbank zurücksetzen

Die Aktion `Reset Database` im Dialog `Backend Setup` löscht jede Tabelle und baut das Schema über die Migrationen neu auf. Danach werden die Seed-Daten und das geteilte Konto `anonymous` erneut angelegt, und der Dialog `Finish Installation` erscheint, wie bei einer frischen Installation.

Das löscht jeden Benutzer, jede Gruppe, jede Freigabe und jede Partitur. Exportiere die Partituren, die du brauchst, und lege zuerst ein Datenbank-Backup an; [Backup, Restore und Upgrades](backup-restore-upgrades.md) erklärt wie.

## Bekannte Grenzen

- Keine der Listen ist seitenweise aufgeteilt; große Installationen brauchen eine Datenbankabfrage für einen Überblick.
- Es gibt keinen Self-Service-Passwortwechsel und keine Verwaltung von Sitzungen oder Geräten, ein vergessenes Passwort
  führt also immer über `Reset Password` durch einen Administrator.
- Die öffentliche Registrierung ist installationsweit offen oder geschlossen und erfordert eine E-Mail-Bestätigung.
  Öffentlich registrierte Konten starten ohne Gruppenmitgliedschaft und zusätzliche Fähigkeiten.
- Die Kontenliste zeigt die letzte Anmeldung oder Sitzungserneuerung; einzelne Anmeldeereignisse und IP-Adressen speichert die Anwendung nicht.

## Verwandte Kapitel

- [Die Score Library](../using/score-library.md) erklärt, wo der Berechtigungseditor und die Indikatoren erscheinen.
- [Sicherheitshinweise](security.md) behandelt Passwörter, Token und Brute-Force-Begrenzung.
- [Backup, Restore und Upgrades](backup-restore-upgrades.md) behandelt Backups vor einem Reset.
