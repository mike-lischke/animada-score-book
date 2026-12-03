# ADR-0024: Publish Demo-tagged scores through an explicit World read grant

- Status: accepted
- Date: 2026-12-03
- Related: `DemoScores`, score tag actions, score permissions
- Relevant when: Demo catalog, tags, score permissions, World visibility, publication

## Context

The built-in Demo tag identifies scores in the demo catalog. Treating the tag itself as a permission would make score
visibility depend on special-case read logic, separate from the permission model. The catalog also needs ordinary
users, including users in other groups, to see published demo scores.

## Decision

Assigning the built-in Demo tag publishes a score by granting the World group read access. Removing the tag withdraws
that access. The tag is a publication marker, not an independent permission override.

## Invariants

- A score is readable only through its ordinary permissions; Demo-tagged scores receive an explicit World read grant.
- Adding or removing the Demo tag and its World grant happen atomically.
- Only the score owner or an administrator may publish or withdraw a score.
- World read access cannot be removed through permission editing while the Demo tag remains assigned.
- Removing the Demo tag removes the World grant; other group grants are unaffected.

## Alternatives considered

| Option | Why not / why chosen |
|---|---|
| Let the Demo tag override score permissions | Rejected because it creates a separate visibility rule and makes permissions misleading. |
| Keep Demo catalog membership independent of World visibility | Rejected because demo scores should be readable through the same permission checks as other scores. |
| Use an explicit World read grant tied to Demo assignment | Chosen because it keeps permissions authoritative while publishing scores to everyone. |

## Consequences

- Positive: Score reads and catalog listings can rely on ordinary permissions.
- Trade-off: Removing Demo withdraws World access even if it was previously granted independently; other group grants remain.
- Follow-up: Existing Demo-tagged scores need a data migration to add the World grant.
