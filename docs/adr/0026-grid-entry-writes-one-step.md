# ADR-0026: Give grid entries one grid step instead of a selected note length

- Status: accepted
- Date: 2026-12-30
- Related: ADR-0003, ADR-0011, ADR-0021, `src/ui/GridMeasureEditor.ts`, `src/core/ScoreBookDataModel.ts`
- Relevant when: note entry, grid view, note length, multi-cell selection, subdivision slots

## Context

The grid raster has one cell per meter step and offers no note-length control, yet an entry used the hidden selected note length and shortened it to the free space before the next note. In the grid this produced notes longer than a cell for no visible reason, made the result depend on a value the user cannot see, and left no sensible way to distribute one selected length over several selected cells.

## Decision

We will give every note entered in the grid the length of one grid step, or of the subdivision slot it addresses. Imported score content keeps its lengths and is shown at its start cell; editing a cell inside a longer note replaces the addressed span with a grid-step note.

Supersedes: ADR-0003, part "the grid shortens the selected length before the next note"; ADR-0011, part "the grid writes the selected length in overwrite mode".

## Invariants

- A new grid note takes one grid step (for example a sixteenth in 4/4); inside a subdivision it takes the slot's length.
- The selected note value has no effect in the grid, and note-length shortcuts are unavailable there.
- A style change on a cell where a note already starts keeps that note's length; a subdivision slot keeps its own length.
- A multi-cell selection writes one grid-step note per selected cell as one edit and one undo step.
- Content from the staff view may be longer than a grid step; the grid does not reshape it on load.

## Alternatives considered

| Option | Why not / why chosen |
|---|---|
| One grid step per entry | Chosen: matches what the grid can display and edit, and makes a cell selection unambiguous. |
| Shorten the selected note length to the free space | Rejected: the selected length is invisible in the grid, and multi-cell selections cannot distribute it per cell. |
| Transform imported notes into grid-step notes on load | Rejected: it would silently destroy durations authored in the staff view. |

## Consequences

- Positive: grid entries are predictable and independent of hidden toolbar state.
- Trade-off: entering notes longer than a step requires the staff view.
- Follow-up / verification: `tests/ui/GridMeasureEditor.spec.ts` covers single cells, multi-cell selections, subdivision slots and imported longer notes.
