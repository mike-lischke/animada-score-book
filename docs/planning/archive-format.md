# Application archive format

This is the backup contract of [#81](https://github.com/mike-lischke/animada-score-book/issues/81), phases 4–6
([#84](https://github.com/mike-lischke/animada-score-book/issues/84),
[#85](https://github.com/mike-lischke/animada-score-book/issues/85),
[#82](https://github.com/mike-lischke/animada-score-book/issues/82)). It defines the document the backend writes and
reads; it is not a SQL dump.

## Purpose and hard invariants

An archive transfers the **content of an installation** to an existing, working installation, so its database can be
rebuilt without a SQL dump. It also supports the smaller variant of moving scores from one installation to another.
The following rules are part of the format, not merely of a later restore step:

1. **The target is always a working installation with at least one administrator.** A restore adds content to it; it
   never sets an installation up from scratch.
2. **The archive carries no accounts.** There is no section for users, group memberships, ownership links or
   credentials. It therefore cannot recreate a login, and it cannot make anybody an administrator.
3. **Restoring never creates, changes or removes an account and never touches the Admins group.** The account that
   applies an archive becomes the owner of what it imports.
4. **The archive carries no disk files.** Instrument images and the sound library are deployment assets. A rebuilt
   database alone is enough.
5. **Formats that would break these rules are rejected, not interpreted.** An archive that declares users, media or
   credentials is invalid, whichever direction it travels.

Implementation: `src/server/archive/`. The portable identity of the objects is defined by
[ADR-0023](../adr/0023-stable-portable-object-ids.md) and the [portable object catalog](./portable-object-catalog.md).

## Envelope

The archive is one UTF-8 JSON document:

```json
{
  "format": "animada-score-book-archive",
  "formatVersion": 1,
  "createdAt": "2026-12-01T00:00:00.000Z",
  "generator": { "name": "Animada Score Book", "version": "2.1.0" },
  "manifest": { "...": "see below" },
  "sections": { "groups": [], "scores": [], "...": "..." }
}
```

- `format` and `formatVersion` identify the contract. A reader accepts only the versions it lists; anything else is
  reported as an unsupported archive, never guessed at.
- `createdAt` and `generator` describe the export, not the data. Restore comparisons ignore them.
- The envelope accepts exactly the fields shown. Any additional top-level field — `users`, `media`, `credentials` or
  anything else — makes the document invalid.

## Manifest and checksums

```json
{
  "sections": [{ "name": "groups", "count": 1, "sha256": "<hex>" }],
  "externalDependencies": [{ "kind": "sound-library", "detail": "..." }],
  "problems": [{ "kind": "unsupported-extension", "objectId": "<portable id>", "detail": "..." }]
}
```

- Every section is declared exactly once, with its record count and the SHA-256 of its **canonical JSON**.
- Canonical JSON sorts every object's key and omits `undefined` fields, so equal content always has the same
  checksum, regardless of property order or formatting.
- A reader verifies envelope, counts and section checksums before looking at a single record.
- Writers sort records by their portable keys, so an unchanged database produces byte-identical section content.
- The manifest accepts exactly the fields shown. A `media` or `credentials` declaration makes the archive invalid.

## Sections and records

Records are typed by domain area, not by SQL table. Optional fields are omitted rather than written as `null`.

| Section | Fields |
| --- | --- |
| `groups` | `id`, `name`, `description?`, `colorIndex` |
| `scores` | `id`, `name`, `content` (packed arrangement, verbatim), `notes?` |
| `instruments` | `id`, `name`, `description?`, `imageUrl?`, `articulations` (JSON) |
| `tags` | `id`, `name`, `colorIndex`, `instrumentId?`, `ownerGroupId?`, `userOwned?` |
| `scoreTags` | `scoreId`, `tagId` |
| `setLists` | `id`, `tagId` |
| `setListEntries` | `id`, `setListId`, `kind`, `scoreId?`, `position`, `note?`, `icon?`, `durationSeconds?` |
| `grants` | `entityType`, `entityId`, `groupId`, `writable` |

`setListEntries.position` is the running order, not an identity. `grants` reference groups only and never accounts.

### Deliberately absent

| Data | Why it is not in the archive |
| --- | --- |
| `users` | An account can log in; restoring one — especially an administrator — is too risky. Access is re-established in the target installation, not imported. |
| `user_groups` memberships | Without accounts they would be dangling, and a membership is the only way to become an administrator. |
| `groups.admin_id`, `groups.password_hash` | A group administrator is an account; a shared group password is a credential. |
| `tags.owner_user_id` | The owner account is not restorable. The boolean `userOwned` remembers only whether the tag was private, so a restore can hand it to the importing administrator. |
| `permissions` | Ownership is deliberately redirected to the importing administrator; there is nothing to preserve. |
| `instrument_images` and media bytes | Disk files are not needed to rebuild the database, and the record is meaningless without its file. |
| Sessions, refresh tokens, login audit, email verifications, score locks, migration history, `features` | Transient or installation-local state. |
| All timestamps and counters | Operational metadata; restore comparisons ignore them. |

### Ownership after a restore

- Every restored score and set list belongs to the account that applies the archive.
- A tag with `userOwned: true` becomes private to that account.
- A tag with `ownerGroupId` keeps its group scope; a tag without either remains global.
- A restored group belongs to no group administrator. The applying account manages it as an installation
  administrator.
- The built-in Admins and World groups are not exported; the baseline creates them with fixed IDs, so grants to them
  stay resolvable. Custom groups are exported, because they carry grant scopes.

## External dependencies and problems

`manifest.externalDependencies` lists what the archive needs but does not carry:

- `sound-library` — the deployment's instrument samples, present whenever the archive contains scores.
- `instrument-image-url` — an `instruments.imageurl` the backend does not own.

`manifest.problems` reports content the writer could not fully represent instead of dropping it silently:

- `unsupported-extension` — an arrangement carries an extension chunk this build does not understand. The packed
  content is preserved verbatim; the restore plan decides what to do with it.

Problems do not make the archive unreadable; a restore must show them before applying anything.

## Limits

| Limit | Value |
| --- | --- |
| Format version | `1` (read and written) |
| Archive document | 256 MiB |
| Records per section | 500 000 |

A writer refuses to produce an archive beyond these limits, and a reader rejects one that exceeds them, with a
machine-readable reason (`tooLarge`, `unsupportedVersion`).

## Consistent view

The exporter reads every section on one connection whose transaction sees a single snapshot of the database
(`START TRANSACTION WITH CONSISTENT SNAPSHOT` under `REPEATABLE READ`). Because no files are read, metadata and
content cannot diverge.

## Restore policy (phases 5 and 6)

The format makes the safety rules structural, and the restore repeats them as checks:

- An archive that mentions accounts, memberships, media or credentials is rejected; a restore never tries to
  interpret it.
- The importing account must currently be a member of the Admins group, checked on the server for both export and
  restore.
- A restore adds missing content. It does not create accounts, does not add members to the Admins group, and does not
  delete or change existing accounts.
- Equal names, or even a matching portable ID, never authorize overwriting existing content. A selective import
  either adds an object or reports a blocking conflict.

## Validation and restore plan

Phase 5 adds a read-only preview at `POST /api?action=previewArchive`; only current members of the Admins group may
call it. Nothing in this step writes to the database or to disk.

```json
{
  "archive": { "...": "the archive document" },
  "selection": {
    "sections": ["scores"],
    "objects": [{ "section": "setLists", "id": "<portable id>" }]
  },
  "mappings": [{ "section": "groups", "archiveId": "<portable id>", "targetId": "<portable id>" }]
}
```

`selection` is optional; leaving out both fields selects the whole archive. Sections are the content areas of the
format, and individual objects are addressed by portable ID. Relationship rows (`scoreTags`, `grants`) cannot be
selected directly: they follow the objects that carry them, so no edge can be restored without its endpoint.

### What validation checks

- Envelope, manifest, counts and section checksums, as on every read of an archive.
- Field types, name limits and palette indices, portable IDs and duplicate records or keys inside every section.
- References: tag owner groups and instruments, score/tag assignments, the defining tag of a list, its entries and
  their scores, and the entity and group of a grant. A missing endpoint is a blocker, never a silently dropped edge.
- The packed arrangement of a score: an unreadable snapshot version or an unknown extension chunk is a warning,
  because the content travels verbatim; a packaged score ID that differs from the record that carries it is a block.
- Unique names in the target scope. A user-owned tag becomes private to the importing administrator, so two formerly
  private tags with the same name collide.

### Dependency closure

A selection is expanded to everything it needs, and every pulled-in object states what required it (`requiredBy`):

- A score brings its tag assignments, its tags, its archived instruments and the grants of the score and its tags.
- A tag brings its owner group, its archived instrument and its grants.
- A set list brings its defining tag, its ordered entries, the scores of those entries (with their own closure) and
  its grants.
- A grant brings its entity and its group.
- Groups and instruments are leaves.

The closure explains `requiredBy` with the section and key of the object that pulled the dependency in.

### Destination comparison

Every archived object is compared with the target installation:

- **Create** — no object with that portable ID or with the same unique name exists.
- **Reuse** — an object with the same portable ID exists and has equal content: name, scope, color, instruments,
  packed score content, notes, running order or grant permission, as applicable.
- **Map** — an explicit mapping binds an archived group or tag to an existing target object. Only groups and tags can
  be mapped, because their references are known; scores and set lists own packed or ordered content that must not be
  rekeyed. A mapping to the built-in Admins or World group is refused, and a mapped tag must have the same owner scope
  and instrument as the archived tag. A tag whose instrument already has a tag in the target is bound to that tag
  automatically, because the database holds at most one tag per instrument and every installation seeds its
  instrument tags; the plan reports this with the `instrument-tag-bound` warning. If that tag has a different owner
  scope, the object is blocked instead.

Differences are blocking: a matching portable ID with different content, a different object using the same group or
tag name, another set list defining the same tag, an entry at the same position or with the same score, or a grant
with a different write flag. Equal names never establish identity; they only name the object that needs a mapping.

The built-in groups and the deployment instruments are not carried by the archive. The plan lists them as reserved
bindings: the target must already hold the Admins and World groups, and score and tag references resolve against the
application's instrument catalogue.

### Plan and confirmation

The response is a stable plan:

```json
{
  "archiveDigest": "<sha-256 of the archive document>",
  "destinationDigest": "<sha-256 of the target content the plan compares against>",
  "planDigest": "<sha-256 of the resolved plan>",
  "ownerAccountId": "<the importing administrator>",
  "selection": { "sections": [], "objects": [] },
  "mappings": [],
  "objects": [{ "section": "scores", "key": "<id>", "id": "<id>", "operation": 0 }],
  "reserved": [{ "kind": "group", "id": "<built-in id>", "detail": "Admins" }],
  "blockers": [],
  "warnings": []
}
```

`operation` is the numeric enum `ArchiveOperation`: `0` = create, `1` = reuse, `2` = map.

- `ownerAccountId` is the account that applies the archive; imported scores, set lists and formerly user-owned tags
  belong to it.
- `archiveDigest`, `selection`, `mappings` and `destinationDigest` make the plan reproducible. Phase 6 recomputes the
  plan from the submitted archive and compares `planDigest`; a changed destination changes `destinationDigest` and
  therefore `planDigest`, so a stale preview is refused instead of applied.
- Blockers prevent an application. Warnings describe content that travels verbatim or a mapping the selection does
  not use.
- The plan contains no list of writes the client could edit: it is a derived result, and Phase 6 derives it again.

## Applying a plan

Phase 6 makes the plan real at `POST /api?action=applyArchive`; only current members of the Admins group may call it.
The request carries the archive, the same optional `selection` and `mappings` as the preview, and the `planDigest` the
caller confirmed. A request without that digest is refused with `missingPlan`.

Everything happens on one transaction connection:

1. An advisory lock (`GET_LOCK`) serializes restores across application instances; a second restore is refused with
   `restoreBusy` instead of waiting behind the first.
2. The plan is derived again from the submitted archive, with every compared destination row read `FOR UPDATE`. The
   locking reads see the latest committed state and hold every row and gap they traversed until the transaction ends,
   so a concurrent writer — a second app instance included — cannot insert a conflicting name or change a mapped
   object under the plan.
3. A plan with blockers is refused with `planBlocked` and the blockers. Then the `planDigest` is compared: a
   destination that changed since the preview produces a different digest and is refused with `stalePlan`, so a
   preview is never applied to content the caller did not see, and the same plan cannot be applied twice.
4. The missing objects are inserted in dependency order: groups, instruments, tags, scores, tag assignments, set
   lists, running-order entries, grants. Foreign key checks stay on and no DDL runs.
5. The transaction commits. A failure anywhere rolls every statement back; the destination is either restored or
   unchanged.

Writes follow the ownership rules of the format: a created score and set list get a `permissions` row owned by the
importing administrator, a `userOwned` tag becomes private to that account, a group-owned tag keeps its group (which
may be a mapping target), a tag without an owner stays global, and a grant to the World group is stored read-only.
A restored group has neither an administrator nor a shared password. Accounts, memberships, sessions and score locks
are never written.

The response is a report with the confirmed plan digest, the importing account and, per section, how many objects were
created, reused and mapped, plus the plan's warnings. It carries no content and no identifiers beyond those of the
plan.

## Fixtures

`tests/fixtures/archives/` holds checked-in archives for the restore work:

- `installation-v1.json` — a full content transfer: custom group, scores, instrument, group-owned, user-owned and
  global tags, set list with running order, and grants.
- `scores-v1.json` — the score transfer variant: scores, their tags and assignments only; no groups, lists or grants.

`build/archive-fixtures.ts` regenerates both files through the same serializer the backend uses:
`npx tsx build/archive-fixtures.ts`.
