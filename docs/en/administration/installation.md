# Installing Animada Score Book

An installation consists of two parts: a Node.js backend with a database, and the browser application that this backend serves. Everything runs on one server; users only need a browser and the address of that server.

## Requirements

| Component        | Requirement                                                                         |
| ---------------- | ----------------------------------------------------------------------------------- |
| Node.js          | 24.15 or 26, as stated in the `engines` field of `package.json`                     |
| Database         | MySQL or MariaDB, reachable from the server                                        |
| Mail             | SMTP delivery for initial setup, registration and administrator-created accounts   |
| Database account | A user who may create tables, indexes, and foreign keys in the application database |
| Host name        | A name or IP address users can reach                                                |
| Disk space       | The package itself and the uploaded files below `public/uploads`                    |

## HTTPS

The application has to be reachable over HTTPS: the session refresh cookie is marked `Secure`, and without TLS the browser drops it, so a session ends silently after 15 minutes instead of being renewed.

The backend itself serves plain HTTP, and the application configures no TLS of its own. HTTPS comes from whatever the backend sits behind: in development that is the Vite dev server, which serves `https://localhost:5173` with local certificates and forwards `/api` and `/soundLib` to the backend; in production it is the web server of the hosting environment. Nothing in the application has to be configured for that. `"trustProxy"` stays off unless the endpoint in front forwards the original host and protocol as headers and the backend should trust them; [Configuring the Backend](configuration.md) documents the key and [Security Notes](security.md) explains the cookie.

## What the Deployment Package Contains

The package is built from the repository with `npm run package`. It writes `dist-package/animada-score-book-<version>.tar.gz` and contains:

| Path                                           | Purpose                                                         |
| ---------------------------------------------- | --------------------------------------------------------------- |
| `dist/`                                        | The built browser application                                   |
| `server.js`                                    | The backend, bundled with all of its dependencies into one file |
| `public/`                                      | Music fonts, sound samples, logos, and uploaded files           |
| `build/seed.sql`                               | Initial scores, instruments and tags for an empty database      |
| `migrations/`                                  | The schema and its migrations                                   |
| `package.json`                                 | A manifest with a single `start` script and no dependencies     |
| `backend-config.example.json`                  | Template for the configuration file                             |
| `docs/en/`, `docs/images/`                     | The English handbook with the screenshots it shows              |
| `readme.md`, `release-notes.md`, `License.txt` | Product overview, version history, and licence                  |

The archive never contains `backend-config.json`, `.env` files, `node_modules`, TypeScript sources, or a lock file.

The architecture decision records in `docs/adr/` and the design contracts in `docs/design/` stay in the repository. They describe the implementation rather than the operation of an installation, and the [Architecture and Decisions](../development/architecture.md) chapter of the handbook links to them there.

## Unpacking

```bash
tar -xzf animada-score-book-<version>.tar.gz
cd animada-score-book-<version>
```

There is no dependency installation step: `server.js` carries the backend and its dependencies, including `mysql2`,
`jsonwebtoken`, `mime-types` and `nodemailer`. `dist/` carries the browser application. The server still needs the
database and SMTP services described above.

## Running the Backend on a Server

The backend serves the whole application itself: `dist/index.html`, the built assets, the API under `/api`, the sound library under `/soundLib/`, and the files in `public/`. That has two consequences, and both are mandatory for the application to come up:

1. **The working directory of the process is the package directory.** Every path is resolved against it: `dist/`, `public/`, `migrations/`, `build/seed.sql`, and `backend-config.json`. Start the process there:

   ```bash
   cd /path/to/animada-score-book-<version>
   JWT_SECRET="<long random value>" node server.js
   ```

   If the hosting panel starts the process from somewhere else, use `cd /path/to/animada-score-book-<version> && node server.js` as its start command.

2. **The domain points at the process, not at a folder.** Configure the host name as a reverse proxy to the port from `backend-config.json` (`3100` by default). A document root that serves the package directory or `dist/` statically does not work: the browser application calls `/api`, `/soundLib/`, and `/public/uploads/` on the same origin, and only the backend answers those.

**Binding and the front end.** The examples bind to `0.0.0.0`, which is also the default, and most hosters need exactly that: their front end terminates TLS and forwards to the application from another host or container, so a process that listens on `127.0.0.1` disappears from the domain while everything else looks correct. Test it before deviating from the default: switch `host` to `127.0.0.1`, restart, reload the page. When the site stays reachable, the forwarder runs on the same host and the loopback binding keeps the port off the network; when it breaks, keep `0.0.0.0`. Check the port once from outside as well, for example `curl -I https://<host>:3100/`: if it answers, the backend is reachable around the front end and belongs behind a firewall. `"trustProxy"` stays `false` unless the front end overwrites `X-Forwarded-For`, because otherwise any client can claim a foreign address and walk around the login rate limit; [Configuring the Backend](configuration.md) documents both keys.

The package has no `index.html` in its root, and `dist/` is not a document root; both are intentional, because the backend delivers the interface. Check a new deployment with `https://<host>/api?action=health`: it answers `"status":"ok"` together with `"configLoaded":true`, `"database":"…"`, and `"initialized":true`. A `404 Not found` for every address, or `"configLoaded":false`, means the process runs in another directory; a `Server Unreachable` dialog in the browser means the domain is served statically instead of through the backend. [Troubleshooting and Known Limitations](../troubleshooting.md#the-page-shows-not-found) walks through the first symptom.

## Serving the Application from a Subpath

The frontend takes a build-time base path (`--base <path>`). A deployment that serves other documents from the origin root builds the application with `--base /app/`, so its assets, fonts, and samples are requested below `/app/`, while `/api`, `/soundLib/`, and `/uploads/` stay origin-absolute server routes.

The application itself knows nothing about that layout: `--base` only changes the URLs it emits, a build without it keeps `/`, and both deployments share one `backend-config.json`, one database, and one process. Registration and the demo catalog are configured there as well, see [Configuring the Backend](configuration.md).

A build with `--base /app/` also shows the `Documentation` button in the footer. It opens `<origin>/docs` in a new tab, so the site has to serve the published handbook there. A build from the origin root has no documentation address and hides the button; the sign-in handover follows the same rule.

## Configuring the Backend

The backend reads `backend-config.json` from the directory it is started in. The file is not optional: it carries the database connection, and without a usable database block the browser only reports that the configuration is missing. In a hosting environment the database account and its credentials are supplied by the hoster, which cannot be reached from the application, so these values are always entered by hand.

Create the file from the template:

```bash
cp backend-config.example.json backend-config.json
```

Then edit the database and mail blocks. An example MySQL configuration with SMTP looks like this:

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

For MariaDB use `"engine": "mariadb"` with the appropriate port. PostgreSQL is not supported.
Every key and its environment override is described in [Configuring the Backend](configuration.md).

The backend also needs the `JWT_SECRET` environment variable and refuses to start without it. Keep it out of the configuration file and provide it through the service manager, for example:

```bash
JWT_SECRET="<long random value>" node server.js
```

## Preparing the Database

Create the database and a user for it before the first start. The backend creates the tables inside that database on start; it does not create the database itself. The account needs the right to create tables, indexes, and foreign keys in that database.

MySQL or MariaDB:

```sql
CREATE DATABASE animada CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'animada'@'localhost' IDENTIFIED BY 'secret';
GRANT ALL PRIVILEGES ON animada.* TO 'animada'@'localhost';
```

## The First Start

```bash
JWT_SECRET="<long random value>" node server.js
```

The process connects to the database, applies the pending migrations, imports `build/seed.sql` into an empty database, and then listens. Once the schema is ready it logs `Backend initialised: <engine> @ <host>:<port>/<database>`, and a successful start ends with a line like:

```
Backend server listening on http://127.0.0.1:3100 (bound to 0.0.0.0:3100)
```

The first part of the line is the address you can use on the server itself; the second part is the interface the process is bound to.

## The Installation Wizard

Open the address in a browser. The backend has already created the tables and imported the demo data, so the application asks for the first administrator:

1. `Finish Installation` asks for `Admin User` (`Email`, `Password`, `Confirm`, `Display Name`) and an
   `Initial Group` (`Group Name`).

   ![The Finish Installation dialog](../../images/en/administration/first-run.png)

   *`Finish Installation` collects the first administrator and one group; the button at the bottom submits both.*

2. Submitting sends a confirmation email and opens a waiting panel. Open the link within 24 hours to finish creating
   the administrator and initial group. `Resend link` requests a fresh link and invalidates the previous one.
3. Choose `Reload page` in the waiting panel to continue. If login is requested, use the confirmed email and password.

![The waiting panel after the setup: recipient address, next steps and the Reload page button](../../images/en/administration/email-confirmation.png)

*`Check your inbox` names the recipient address. `Open mail app`, `Resend link` and `Reload page` sit at the bottom.*

Without mail configuration the request is refused, not completed offline. Correct SMTP settings and restart.

`Backend Setup` appears instead when no usable configuration exists or the backend cannot reach the database. It shows the engine, host, port, and database name from the configuration and offers `Initialize Database`, which applies the pending migrations, and `Reset Database`, which drops every table and rebuilds the schema.

![The Backend Setup dialog with engine, host, port and database](../../images/en/administration/backend-setup.png)

*The `Backend Setup` dialog shows the configured connection and offers to create the tables. The database itself has to exist already.*

`Reset Database` is meant for a fresh installation or for use with a backup at hand; see [Backup, Restore and Upgrades](backup-restore-upgrades.md).

When the dialog reports `Backend configuration is missing or invalid.`, the backend could not read `backend-config.json`. The message names what is missing; correct the file and restart the process.

## Upgrading an Existing Installation

Regular upgrades start from **3.0.0 or newer**. No pre-3.0.0 deployment is assumed: if you ran an older repository
version, completely empty the application database before starting 3.0.0 and perform fresh setup.
There is no conversion of the old schema or accounts. Take a separate backup before this destructive step.

[Backup, Restore and Upgrades](backup-restore-upgrades.md) explains the baseline policy, backups and the regular
upgrade procedure from 3.0.0 onward.

## Related Chapters

- [Configuring the Backend](configuration.md) documents every configuration key.
- [Security Notes](security.md) explains sessions, cookies, and hardening.
- [Backup, Restore and Upgrades](backup-restore-upgrades.md) covers backups and migrations.
