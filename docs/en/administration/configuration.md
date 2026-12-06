# Configuring the Backend

The backend reads one file, `backend-config.json`, from the directory it is started in. Environment variables override the file, which lets a service manager keep secrets out of it. Nothing else holds backend settings.

## The Configuration File

| Key                    | Default         | Effect                                                                             |
| ---------------------- | --------------- | ---------------------------------------------------------------------------------- |
| `host`                 | `0.0.0.0`       | Interface the process listens on                                                   |
| `port`                 | `3100`          | Port it listens on                                                                 |
| `database.engine`      | `mysql`         | `mysql` or `mariadb`; other values make the configuration invalid                   |
| `database.host`        | empty           | Database server                                                                    |
| `database.port`        | `0`             | Database port; set it explicitly, usually `3306`                                   |
| `database.database`    | empty           | Database name                                                                      |
| `database.user`        | empty           | Database account                                                                   |
| `database.password`    | empty           | Password of that account                                                           |
| `soundLibPath`         | `public/sounds` | Directory served as the sound library, relative to the working directory           |
| `allowedOrigins`       | none            | Origins that receive CORS headers                                                  |
| `trustProxy`           | `false`         | Whether forwarded headers from a proxy are trusted                                 |
| `registration.enabled` | `false`         | Whether `?action=register` may create accounts                                     |
| `mail.host`            | empty           | SMTP server; required for account creation                                        |
| `mail.port`            | `587`           | SMTP port                                                                         |
| `mail.secure`          | `false`         | Implicit TLS when true (usually port 465), otherwise STARTTLS                       |
| `mail.user`            | empty           | SMTP account                                                                      |
| `mail.password`        | empty           | SMTP password                                                                     |
| `mail.from`            | empty           | Sender address; required for account creation                                     |
| `mail.publicUrl`       | unset           | Public base URL for confirmation links; otherwise derived from the request         |

Copy `backend-config.example.json` and adjust the database and mail blocks. The template includes an example sender
address, which must be replaced with your own. The [installation chapter](installation.md) shows a configuration.

The installation dialog in the browser only displays these values. Changing them means editing the file and restarting the process.

## Environment Variables

All values except `soundLibPath` can be overridden from the environment. The environment wins over the file, and unset variables fall back to the file and then to the default.

| Variable               | Overrides              | Notes                                                  |
| ---------------------- | ---------------------- | ------------------------------------------------------ |
| `HOST`                 | `host`                 | Interface to bind                                      |
| `PORT`                 | `port`                 | Port, as a number                                      |
| `ALLOWED_ORIGINS`      | `allowedOrigins`       | Comma-separated list, surrounding spaces are trimmed   |
| `TRUST_PROXY`          | `trustProxy`           | Only the value `true` enables it                       |
| `DB_ENGINE`            | `database.engine`      | Only `mysql` or `mariadb`; an unknown engine is an error |
| `DB_HOST`              | `database.host`        |                                                        |
| `DB_PORT`              | `database.port`        | As a number                                            |
| `DB_NAME`              | `database.database`    |                                                        |
| `DB_USER`              | `database.user`        |                                                        |
| `DB_PASSWORD`          | `database.password`    |                                                        |
| `REGISTRATION_ENABLED` | `registration.enabled` | Only the value `true` opens the registration           |
| `MAIL_HOST`            | `mail.host`            | SMTP server                                            |
| `MAIL_PORT`            | `mail.port`            | Numeric SMTP port                                      |
| `MAIL_SECURE`          | `mail.secure`          | Only `true` enables implicit TLS                       |
| `MAIL_USER`            | `mail.user`            | SMTP account                                           |
| `MAIL_PASSWORD`        | `mail.password`        | SMTP password                                          |
| `MAIL_FROM`            | `mail.from`            | Sender address                                         |
| `MAIL_PUBLIC_URL`      | `mail.publicUrl`       | Public base URL of confirmation links                   |
| `JWT_SECRET`           | —                      | Required; see below                                    |

## Registration and the Demo Catalog

`registration.enabled` permits public registration with an email address and password. It defaults to `false`.
Registration sends a confirmation link; the account is created only when the address is confirmed.
SMTP must be configured even when public registration is disabled: the first administrator and accounts created by
administrators also need confirmation mail.

A demo offers only these scores: assigning the built-in `Demo` tag publishes a score by granting the `World`
group read access, `listDemoScores` publishes the ids and names of those scores, and `getScore` checks the ordinary
permission rows like for every other score. Removing the tag withdraws the `World` grant again. Every score outside
the catalog stays where the permissions put it, which for a caller without a session means the `World` grants.

The demo catalog is managed by tags, not by configuration IDs. `demo.scoreIds` and `DEMO_SCORE_IDS` are no longer
used. Without usable demo scores, the application opens a blank one-bar sheet.

## Confirmation Mail

Configure `mail.host`, `mail.from` and any SMTP credentials required by your provider. Use port 587 with
`secure: false` for STARTTLS, or the provider's implicit TLS port with `secure: true`.
`mail.from` holds the sender address, optionally with a display name (`Animada Score Book <no-reply@example.org>`).
A display name without an address is sent from `mail.user`, because providers reject a sender their SMTP account
does not own (`550 5.7.1 Sender mismatch`). The configuration is read once when the process starts; the backend logs
`Mail: <host>:<port> as <account>, sender <address>` so a changed file shows whether a restart has applied it.
Set `mail.publicUrl` to the externally reachable application URL if the request-derived address is unsuitable.
Links must be reachable by the recipient, not just from the backend machine.

Confirmation links expire after 24 hours and are single-use. An administrator-created account receives a page
asking its owner to choose a password. Registration and initial setup already supply a password.
The confirmation page is served by the application backend and needs no separate website.

Missing mail configuration refuses account creation with status 503. A delivery failure is reported with status 502;
it is not treated as a successful registration.

## The JWT Secret

`JWT_SECRET` has no counterpart in the configuration file on purpose: it is the key that signs every session token, and the backend refuses to start without it. Provide it through the service manager, for example `JWT_SECRET="<long random value>" node server.js`.

Replacing the secret invalidates all tokens that were issued with the old one, so every user has to sign in again. [Security Notes](security.md) explains tokens, lifetimes, and the refresh cookie.

## Database Settings

- `mysql` and `mariadb` share one adapter and one SQL dialect. PostgreSQL is not supported.
- `host`, `port`, `database`, `user`, and `password` are passed to that adapter unchanged, so the database must already exist, together with an account that may create tables, indexes, and foreign keys in it.
- On start the backend tests the connection. When it succeeds, it applies the pending migrations from `migrations/`, seeds an empty database, and logs `Backend initialised: <engine> @ <host>:<port>/<database>`. When the connection fails, it logs `Could not auto-connect: …` and `Waiting for setup from frontend…`, keeps listening, and the browser reports that the database is unreachable.
- The account therefore needs the right to create tables, indexes, and foreign keys. Without that right the migrations fail and the schema stays as it is, which is how an administrator holds back an upgrade.

The database can be rebuilt from the schema at any time; [Backup, Restore and Upgrades](backup-restore-upgrades.md) covers that.

## Separate Databases per Branch in Development

In a checkout, the backend does not always use the configured database name:

- On `main` and on branches starting with `release`, it uses `database.database` as configured.
- On any other branch it appends the branch name: `<name>__<branch>`, with characters outside `a-z`, `A-Z`, `0-9`, `_`, and `-` replaced by `_`.
- Under Vitest, the configured name is used unchanged.

This keeps experimental data away from the real database. `npm run db:cleanup` scans for databases whose branch no longer exists and reports them.

## Allowed Origins

`allowedOrigins` is empty by default, and an empty list sends no CORS headers at all. Add the origins that a separate frontend or tool may use:

```json
"allowedOrigins": ["https://scores.example.org", "http://localhost:5173"]
```

For a matching `Origin` the backend echoes it in `Access-Control-Allow-Origin`, adds `Vary: Origin`, and allows the methods `GET`, `POST`, `PUT`, `DELETE`, and `OPTIONS` with the headers `Content-Type` and `Authorization`. Requests without an `Origin` header are unaffected.

The application itself is served from the backend's own origin, so it needs no entry here.

## Proxy Trust

`trustProxy` stays `false` unless the backend sits behind something that terminates TLS and forwards the original request:

- With `false`, the backend uses the address of the connection for the client IP and ignores `X-Forwarded-For` and `X-Forwarded-Proto`.
- With `true`, it reads those headers.

The client IP reaches the brute-force limiter and the login audit, so enabling this behind a trusted proxy keeps those records correct. Behind no proxy it would let a client claim any address.

## Static Files and the Sound Library

The backend serves the application and its assets itself:

- `dist/` holds the built browser application. Requests without a matching file fall back to `dist/index.html`, so links into the application work.
- `public/` is served as-is, including music fonts and the uploaded instrument images below `public/uploads/instruments`. The backend creates that directory on start when it is missing.
- `soundLibPath` is resolved against the working directory and served under `/soundLib/`. The default points at the samples the package ships; point it elsewhere to use a different sound library.

## Related Chapters

- [Installing Animada Score Book](installation.md) creates and starts the installation.
- [Security Notes](security.md) covers the JWT secret, tokens, and hardening.
- [Development Setup](../development/setup.md) explains the development configuration, including the branch databases.
