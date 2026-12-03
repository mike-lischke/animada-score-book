# ADR-0023: Give portable objects stable 96-bit IDs

- Status: accepted
- Date: 2026-11-30
- Related: [#81](https://github.com/mike-lischke/animada-score-book/issues/81), [ADR-0022](./0022-single-database-dialect.md)
- Relevant when: object identity, database keys, API contracts, arrangement snapshots, seeds, backup and restore

## Context

Auto-increment IDs identify objects only within one database. Some of these IDs also appear in arrangement
snapshots. An application backup should restore the same objects, not copies, without rewriting identifiers in
relationships or snapshots. Installations must be able to create IDs independently.

## Decision

We will use stable IDs as primary keys for portable entities. The server generates each new ID from 12
cryptographically random bytes. MySQL and MariaDB store the bytes in `BINARY(12)`; TypeScript, the API, snapshots
and archives use the same ID as 16 canonical, case-sensitive Base64url characters (`A-Z`, `a-z`, `0-9`, `-`, `_`).
Accept exactly that spelling, without padding, trimming or case folding. Validate IDs at input boundaries and share
the binary conversion at the database boundary. The [object catalog](../planning/portable-object-catalog.md)
identifies which keys follow this contract.

## Invariants

- A portable object's ID does not change during its lifetime or in a normal export and restore. New snapshots
  contain no installation-local database IDs and need no ID rewriting on a normal restore.
- The database enforces uniqueness. On creation, retry only a collision on the generated primary key, a bounded
  number of times. A duplicate email, scoped tag name or other business key is not an ID collision.
  On restore, preserve the supplied ID and flag conflicting target data instead of rekeying or overwriting it.
- IDs have no ordering or authorization semantics. Document-local identifiers, such as track IDs, remain separate.
  Semantic keys, such as instrument types, remain unchanged. Relationship-only rows need no portable ID of their own.

## Alternatives considered

| Option | Why not / why chosen |
|---|---|
| Random 96-bit IDs | Compact keys with negligible collision risk at the expected scale, without coordination. |
| 10–12 hexadecimal characters | At 40–48 bits, collisions across independent installations are more likely. |
| Standard UUIDs | Larger keys; neither UUID format interoperability nor time ordering is required. |
| Auto-increment keys plus portable aliases | Requires two identities for each portable object. |

## Consequences

- The schema, queries, API and snapshot changes ship together. Development databases may be rebuilt explicitly;
  no in-place conversion of existing databases is planned.
- Shipped seed identities stay stable. Previously supported arrangement files stay readable, but an old numeric
  score ID cannot reattach a file to a database object after rebuild.
- Verify fresh setup and that an export followed by restore preserves portable IDs and relationships.
