# Backup, Restore and Upgrades

Everything that cannot be recreated lives in the database or in the files below `public/uploads`. This chapter shows what to protect, how to back it up, and what the backend does on the next start after an upgrade.

## What Lives Where

| Location           | Content                                                                                                                            |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Database           | Scores, set lists, instruments, tags, users, groups, memberships, grants and migration history                         |
| `public/uploads`   | Files uploaded through the instrument image endpoint                                                                               |
| Browser            | Interface settings, the current score as a local copy, and the selection                                                           |
| Deployment package | Application, music fonts, sound samples, and migrations — replaceable at any time                                                  |

The browser copy is a convenience, not a backup: it belongs to one browser profile and one device, and clearing site data removes it.

## Backing Up the Database

Use the effective database name, which the backend prints at startup as `Backend initialised: <engine> @ <host>:<port>/<database>`. In development that can be a branch database, not the configured name.

MySQL or MariaDB:

```bash
mysqldump --single-transaction --routines --triggers -u animada -p animada > animada-$(date +%F).sql
```

The dump includes schema, data and `migration_history`, which the next start relies on. `--single-transaction`
keeps the dump consistent without locking InnoDB tables. Only MySQL and MariaDB are supported.

Copy the upload directory as well if files were ever uploaded:

```bash
tar -czf animada-uploads-$(date +%F).tar.gz public/uploads
```

## Content Archives

An administrator can move the content of one installation into another working installation as a single JSON file,
without a database dump. The `Backup & Restore` entry in the user menu opens the workflow; the backend checks the
administrator role on every call.

An archive contains scores with their packed content, set lists with their running order, groups, instruments, tags,
tag assignments and permission grants. It contains **no accounts**, no memberships, no passwords, no sessions, no
score locks and no files from `public/uploads`, so it cannot recreate a login or make anybody an administrator.

![The Backup & Restore dialog with the Export and Restore cards](../../images/en/administration/backup-restore.png)

*`Export` saves the archive; `Restore` takes a file and the areas to restore. `Preview Restore` stays disabled until a
file is chosen.*

### Exporting

Choose `Save Archive`. The backend reads every section on one consistent database snapshot, so the file describes
a single point in time. An archive is limited to 256 MiB and 500 000 records per section.

### Restoring

1. Choose the archive file and the areas to restore; all of them are selected by default.
2. Choose `Preview Restore`. The dialog scrolls to the result once it is ready.
   A table shows how many objects in each area would be created, reused or bound.
   Badges show the total number of objects and how many would be created, and the number of unresolved blocking
   conflicts; notes appear below the table. Objects that the selected areas pull in are listed with the object that
   required them, so a set list explains the scores and tags it brings along.
   Nothing is written during a preview.

   ![The restore preview with counts per area, dependencies and a note](../../images/en/administration/backup-restore-preview.png)

   *The preview of an archive with two scores: their tag assignments are listed as dependencies, and a note explains
   that an instrument tag is bound to the existing one.*

3. A blocking conflict identifies the object by name and ID and explains the next step. Where binding is supported,
   choose `Use destination object`; the preview refreshes automatically. Equal names never establish identity.
   A tag whose instrument already has a tag in the
   destination is bound to that tag automatically, because the database keeps one tag per instrument.
4. `Apply Confirmed Plan` asks for confirmation and then writes everything in one transaction. If the destination
   changed since the preview, the apply is refused as stale, and a new preview is required. A failure rolls the whole
   restore back.

   ![The result card after a completed restore](../../images/en/administration/backup-restore-result.png)

   *After the apply, `Result` lists per area how many objects were created, reused and bound.*

Admins and World are supplied by the destination and cannot be imported or bound. If an older archive contains the
matching built-in group records, the preview notes that the destination's groups will be used instead. A group whose
reserved name and ID do not match remains a conflict; correct it at the source before creating a new archive.

Imported scores and set lists belong to the administrator who applies the archive, and a formerly private tag becomes
private to that account. Existing content is never overwritten, and the same plan cannot be applied twice.

### What a content archive is not

It complements a database dump; it does not replace one. It carries no schema, no migration history, no sessions, no
score locks and no uploaded images, and it cannot repair a damaged installation. The target has to be
a working installation with an administrator, the built-in Admins and World groups, and the deployment assets.

## Restoring

1. Stop the backend.
2. Recreate an empty database and restore into it.

   ```bash
   mysql -u animada -p animada < animada-2026-10-27.sql
   ```

3. Restore `public/uploads` next to the application.
4. Start the backend and check the log: `All migrations already applied.` means the dump matches the version of the code.
5. Verify the result: sign in, open a score, check a group grant in the permission editor, and play a bar.

A restore into a database that already holds tables fails on the first duplicate table. Drop and recreate the database first, or restore into a new name and point `backend-config.json` at it.

## Migrations on Startup

The backend applies the schema itself:

- On start it creates or reads `migration_history` and applies every file from `migrations/` that it has not recorded yet, in file-name order.
- Each applied file is stored with its SHA-256 checksum.
- SQL files use the dialect shared by MySQL and MariaDB; there are no engine-specific sections.
- Pending migrations run right after the process starts, before it accepts requests. The log lists them, and `Backend initialised: …` appears once the schema is ready.

## A Modified Migration File

If a migration file changes after it has been applied — during a rebase, for example — the start fails with:

```
Migration "<file>" was modified after it was applied.
Drop the branch database and restart the server to re-apply all migrations.
```

There are no down migrations and no repair step. The only ways forward are restoring a backup that matches the code, or rebuilding the database, which loses every user and score. This is why `migrations/` is treated as append-only.

## The 3.0.0 Baseline and Earlier Repository Versions

**3.0.0 is the first version treated as an installed deployment.** There are no supported pre-3.0.0 installations.
The schema changes made before this release were largely consolidated into
`migrations/00000000T000000_baseline.sql`; subsequent migration files supplement that baseline.
They do not form an upgrade chain from earlier repository versions.

If you ran an older tag or commit from the repository, **empty the entire application database before starting
3.0.0**. All old tables, data and `migration_history` must be removed; deleting only rows or clearing the migration
history is not enough. The new startup applies the baseline to an empty database and runs fresh setup.

This is destructive: old accounts, groups, permissions and server scores are not migrated. Keep a database dump and
uploaded files separately if needed before clearing anything. Do not restore that old dump into the 3.0.0 database.
Previously supported arrangement snapshots remain readable, but old numeric database IDs do not reconnect them to
new objects. Individual arrangements can be imported again through their supported import format.

## Upgrading Between Releases from 3.0.0 Onward

The regular upgrade procedure assumes a source installation of **3.0.0 or newer**. From this baseline onward,
released migrations are retained unchanged and later schema changes receive new migration files.

1. Stop the backend.
2. Unpack the new package into a new directory.
3. Copy `backend-config.json` and `public/uploads` from the old installation.
4. Start the backend with `node server.js`. The pending migrations run right away, before the process starts listening.

3.1.0 also converts data during the upgrade: every tag receives an owner, so tags that had none move to the `Admins`
group. Where that group already holds a tag of the same name, its tag stays and the assignments of the ownerless
duplicate move over. The same start drops the unused `login_audit` table and removes expired confirmation links.

After the upgrade:

- The browser may still hold the previous version of the application; a reload fetches the new one.
- Sessions survive as long as `JWT_SECRET` stays the same.
- The footer shows the version of the application the browser loaded, so a reload after the upgrade confirms the new version.

## Branch Databases in Development

On a checkout, the backend appends the current branch to the database name, as described in [Configuring the Backend](configuration.md).

- `npm run db:cleanup` lists databases whose branch no longer exists and prints the `DROP DATABASE` commands to run manually.

A checksum mismatch in development usually means the branch was rebased; dropping the branch database is the intended fix.

## Resetting the Database as a Last Resort

`Reset Database` in the `Backend Setup` dialog drops every table and rebuilds the schema. Afterwards the seed data and the shared `anonymous` account exist again, and `Finish Installation` asks for the first administrator.

Everything else is gone: scores, users, groups and grants. Export what you need and take a backup before using it.

## Related Chapters

- [Installing Animada Score Book](installation.md) covers the first start and the wizard.
- [Configuring the Backend](configuration.md) explains the database settings and branch databases.
- [Troubleshooting and Known Limitations](../troubleshooting.md) lists the limitations around migrations and backups.
