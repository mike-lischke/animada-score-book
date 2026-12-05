# Portable object catalog

This is the identity contract for [#81](https://github.com/mike-lischke/animada-score-book/issues/81), not an archive
format. It classifies the [baseline tables](../../migrations/00000000T000000_baseline.sql) and the IDs embedded in
[arrangement snapshots](../../src/core/types/general.ts). [ADR-0023](../adr/0023-stable-portable-object-ids.md)
defines the encoding. The table and field names below refer to the schema after the cutover. Not every object here is
portable through an archive: account records, memberships and ownership links are deliberately not. The format is
specified in [archive-format.md](./archive-format.md).

## Naming rule for ID columns

A column named `id` or ending in `_id` holds a portable ID; the backend encodes and decodes it without a list of
columns. An installation-local counter that is not portable ends in `_seq` instead, so the rule never touches it.

## Portable objects

Each row in these tables gets its own portable ID. A child may have a stable identity without being meaningful on
its own: selecting it for restore requires resolving its parent. A reference must resolve to the right object
kind, not just match the syntax of an ID.

| Table | Dependencies and scope |
| --- | --- |
| `users` | An account has its own identity. Email is unique but is not an identity match on restore. Membership is separate from authentication state. |
| `groups` | A group can reference a user as its administrator (`admin_id`). Restore the link after both objects exist. The built-in Admins and World groups come with the baseline and carry fixed IDs; World membership is implicit. |
| `scores` | The arrangement is score content. Its optional `scoreId` identifies the backing score; an unbound arrangement has none. Ownership, access and tags are separate links. |
| `instruments` | The shipped instruments carry fixed IDs, the same ones as `src/bateria-instruments.ts`. The BananaDrum type key (`typeId`) only maps imported BananaDrum content to an instrument. Referenced local media are dependencies; an external URL is an external dependency, not an object ID. |
| `instrument_images` | Each image record belongs to one instrument (`instrument_id`) and refers to a media file. Neither its path nor identical file contents establish record identity. |
| `tags` | A tag belongs to one user or one group, or it has no owner. Names are unique within that scope; sharing does not change it. `name_user_scope` and `name_group_scope` support uniqueness, not additional owner links. An instrument tag is an ordinary tag of the Admins group, shared with World, that also names its instrument in `instrument_id`; code finds it by that column, never by its editable name. The baseline also creates the demo tag with a fixed ID, owned by Admins and shared read-only with World. |
| `set_lists` | Each list requires exactly one defining tag (`tag_id`), unique to the list. Keep the two identities distinct. The tag supplies the name, score assignments supply membership, and the list has its own grants. |
| `set_list_entries` | Each entry requires its list. A score entry also requires a score carrying the defining tag; an interlude has no score. Preserve the entry ID, position and entry-specific data. Position is order, not identity. |

Shipped seed objects retain the same IDs across rebuilds. An unrelated target object with the same name is a
conflict where uniqueness requires it, not an automatic mapping. Even a matching portable ID does not authorize
an overwrite.

## Relationships without independent portable IDs

| Table | Logical key and meaning |
| --- | --- |
| `user_groups` | `(user_id, group_id)` records explicit membership, distinct from administering the group. |
| `permissions` | `(entity_type, entity_id)` identifies the object whose owner is `owner_id`. A feature check without an entity ID does not reference a portable object. |
| `entity_groups` | `(entity_type, entity_id, group_id)` identifies a grant; `writable` is its payload. Resolve the polymorphic target by type. World grants, tag shares and set-list shares remain read-only. |
| `score_tags` | `(score_id, tag_id)` is the assignment, including membership through a list's defining tag. It does not encode running order. |

Restore links only when their endpoints exist. A selected object must bring its required dependencies or have an
explicitly validated target mapping; do not silently drop ownership or grants to make a subset fit.

## Document-local identifiers and semantic keys

- Track IDs and range-articulation IDs stay numeric and local to an arrangement. An articulation's `trackId` refers
  to a track in that same arrangement. Bar numbers, event positions and subdivision indices are coordinates.
- `tracks[].instrumentId` stores the portable ID of the instrument. Snapshots of schema 7 and older stored the
  BananaDrum type key instead; unpacking maps it to the ID through the instrument catalogue. `noteStyleId` is a key
  within the instrument's note styles. Keep it unchanged, along with extension chunk names. Do not scan opaque chunks
  for numbers that look like database IDs.
- Palette indices and entry icon keys select presentation, not database objects. `features.key` already names a
  setting; it does not need a generated ID.
- A legacy numeric `scoreId` is not evidence that a file belongs to any score in a rebuilt database. Import the
  music without that binding. A new-format backup preserves the portable score reference without rewriting it.

## Installation-local state

`login_audit.audit_seq` and `email_verifications.verification_seq` are operational row counters. Audit references to
users and groups still follow their new key types, but login history and pending confirmations are not domain objects
to restore.
`score_locks` references a portable score and user but the lock itself is transient. Do not restore locks, sessions,
refresh tokens, the user's session `auth_type` or session `group_id`, server secrets, or `migration_history`.
Password hashes are credentials, not identifiers: any later archive support for them is optional and encrypted.
