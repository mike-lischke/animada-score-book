# Editing in the Grid View

The grid view is the fast lane for rhythm: one cell per step, one symbol per cell. It is the better view for entering patterns quickly, and the staff view is the better one for detail. Both edit the same score.

## The Raster

The grid divides every bar into fixed steps:

- A score created in the application uses 16 steps per bar in 4/4, 6 in 6/8, 10 in 5/4, and 7 in 7/8.
- One cell covers exactly one step and holds at most one note or rest.
- Each cell draws the symbol of its note style, colored with the track's color.

Because the raster is fixed, every note entered in the grid starts on a step and has exactly one grid step's length. The grid shows longer notes from the staff view in the cell where they start; the following cells stay empty.

![Two bars of the grid view with accent and ghost cells](../../images/en/grid-editing/grid-cells.png)

*Two bars in the grid: one symbol per step, colored per track. The smaller symbols in the rounded cells are ghost notes and weak strokes.*

## Entering and Removing Notes

1. Click a cell to place the cursor, or move the cursor with the arrow keys.
2. Press `1` to `9` for the note style in that position of the instrument's list, or use the note style buttons of the
   toolbar.
3. The new note always gets the length of one grid step — a sixteenth in 4/4. The note length of the toolbar does
   not apply in the grid view. Inside a subdivision, the new note gets the length of the slot. Following notes are
   not shifted.

A cell without content shows nothing. `0` turns the cell at the cursor into a rest, and `Delete` or `Backspace` removes the note or rest there.

## Note Styles

Both views offer note styles in the same place: the note style section of the toolbar above the score, or the number
keys for the addressed track. The grid adds no menu of its own, so a right-click on a cell has no action.

## Which Controls the Grid Offers

The grid keeps the controls that its raster can honour and hides the rest:

| Control                             | In the grid view | Why                                     |
| ----------------------------------- | ---------------- | --------------------------------------- |
| Note style and technique            | available        | Every cell holds one style              |
| Articulations                       | available        | A mark on the note in the cell          |
| Note value / duration               | hidden           | Every cell writes one grid step          |
| `Entry` mode (`Overwrite`/`Insert`) | hidden           | The grid always overwrites              |
| Dynamics                            | hidden           | Only the staff view places dynamics     |

## Selecting

- Click a cell to select it.
- Drag a rectangle to select the cells it covers.
- `Shift`-click adds cells to the selection.
- `Escape` clears the selection.

A selection is the input for the toolbar: choosing a note style applies it to the selected cells, and choosing an articulation marks the selected notes. Each selected cell gets a note of one grid step; a cell where a note already starts keeps that note's length.

## Subdivisions in the Grid

A subdivision occupies a cell and shows its sub-steps inside it. Two rules follow from that:

- Inside a subdivision, each slot is addressed on its own and gets the length of the slot, not the length of a grid
  step.
- An empty subdivision is removed with `Delete` or `Backspace`; a subdivision that still holds notes has to be emptied
  first.

![A quintuplet with a triplet nested in its third slot, drawn in the grid view](../../images/en/grid-editing/tuplets.png)

*The same nested tuplet as in the staff view: the quintuplet fills the first half of the bar, so its five slots are
narrower than the cells around them, and the triplet inside the third slot becomes three slots of its own.*

[Editing in the Staff View](staff-editing.md) explains the ratios, nesting, and the three ways of pasting a copied subdivision.

## What the Grid Cannot Do

Some things exist only in the staff view, because they need more room than a cell:

- Free note values that do not fit the raster.
- Bar widths, which are adjusted by dragging a barline.
- Dynamics such as crescendo, decrescendo, and forte.
- Setting a one-bar repeat (simile): the mark belongs to a track piece, and the grid does not select track pieces. A
  simile placed in the staff view does show in the grid, as the repeat sign across that measure.

![A simile bar in the grid view: one track shows only the repeat sign while the other tracks keep their notes](../../images/en/grid-editing/simile.png)

*Bar 4 of one track: the simile stands for bar 3, so the grid draws the repeat sign in place of that track's cells.*

If a change needs one of these, switch to the staff view and back; both views show the same score.

## Switching Views during a Session

`Grid` and `Staff` in the mode bar, or the keys `G` and `S`, switch at any time. Playback continues, the score stays loaded, and unsaved changes stay unsaved — nothing is lost by looking at the score from the other side.

## Related Chapters

- [Editing in the Staff View](staff-editing.md) covers note values, articulations, subdivisions, dynamics, and the
  clipboard.
- [Reading a Score](presentation.md) explains what each view is good for.
- [Playback and Practice](playback.md) explains selected bars, which the grid uses as well.
