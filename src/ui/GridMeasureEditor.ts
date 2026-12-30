/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type {
    INoteWriteRequest, ISbDmArrangement, ISbDmNoteEvent, ISbDmTrack, ISbDmTrackPiece,
} from "../core/ScoreBookDataModel.js";
import {
    addFractions, compareFractions, formatFraction, reduceFraction,
} from "../core/serialisation/numeric-functions.js";
import type { IAudioData, IFraction, IMeasureEvent } from "../core/types/general.js";
import { modelEventAt } from "../core/MeasureProjection.js";
import { StepGrid } from "../core/StepGrid.js";
import type { ISubdivisionCreationRequest } from "../supplement/Requisitions.js";
import { requisitions } from "../supplement/Requisitions.js";
import { MeasureEditor, type IAddressedEvent, type IMeasurePosition } from "./MeasureEditor.js";
import { ScoreElementKind } from "./ScoreElementRegistry.js";
import {
    SelectionGranularity, SelectionSerializer, type INoteTarget, type ISelectionEntry,
} from "./SelectionSerializer.js";
import { selectionEventTargets } from "./selection-ranges.js";

/** Identifies a cell in the grid view using zero-based step indexing. */
export interface IGridEditorPosition {
    bar: number;
    trackId: number;
    step: number;

    /** Exact start fraction for subdivision slots, which do not align to grid steps. */
    start?: IFraction;
}

/** A resolved grid cell and its current data-model content. */
export interface IGridEditorCell extends IGridEditorPosition {
    arrangement: ISbDmArrangement;
    track: ISbDmTrack;
    note?: ISbDmNoteEvent;
}

/** A contiguous subdivision target within a single measure of one track. */
interface ISubdivisionRange {
    trackId: number;
    bar: number;
    start: IFraction;
    end: IFraction;
    spanSteps: number;
}

/**
 * Owns the grid view: the raster with its cells and subdivision slots, the space making that follows
 * fixed steps (ADR-0003) and the input that works on them. Cursor movement follows the rendered
 * cells, and the view's note action menu lives here, next to the edits its items perform (ADR-0005).
 */
export class GridMeasureEditor extends MeasureEditor {
    protected override readonly cursorElementClass = ".note-viewer";
    protected override readonly cursorElementKind = ScoreElementKind.GridCell;

    /**
     * Applies a note style to a grid cell. A cell covers one grid step, so a style written into an
     * empty cell takes that step's length. A cell that addresses a position inside a step — a slot of
     * a subdivision or of a step that holds thirty-seconds — keeps the length of the event it shows.
     *
     * @param position The target grid cell.
     * @param noteStyleId The selected instrument note-style id.
     * @returns The selected audio data, or undefined when the edit was invalid.
     */
    public setNote(position: IGridEditorPosition, noteStyleId: string): IAudioData | undefined {
        const cell = this.resolveCell(position);
        const style = this.noteStyleOf(position.trackId, noteStyleId);
        const measure = cell?.track.measures[position.bar - 1];
        const start = this.resolveStartFraction(position);
        if (!style || measure === undefined || start === undefined) {
            return undefined;
        }

        const stepsPerBar = StepGrid.stepsPerBarOfMeter(measure.meter);
        const step = reduceFraction(1, stepsPerBar);
        const event = modelEventAt(measure, start);
        const eventStartsHere = event !== undefined && compareFractions(event.start, start) === 0;
        const duration = eventStartsHere ? event.duration : step;

        this.dataModel.setNoteAt(position.trackId, position.bar, start, duration, noteStyleId);

        return style;
    }

    /**
     * Checks whether a note starts at the given position. Such a position is the target of a style
     * change, while a position that only holds rest space is the target of a note insertion.
     *
     * @param position The grid position to inspect.
     *
     * @returns True when the position holds a note.
     */
    public hasNoteAt(position: IGridEditorPosition): boolean {
        const cell = this.resolveCell(position);

        return cell?.note?.audioData !== undefined;
    }

    /**
     * Checks whether the position marks a subdivision slot, whose duration is always the slot's own
     * fraction of the bar.
     *
     * @param position The grid position whose exact start identifies the slot.
     *
     * @returns True when the position is a subdivision slot.
     */
    public isSubdivisionSlot(position: IGridEditorPosition): boolean {
        const start = this.resolveStartFraction(position);

        return start !== undefined
            && this.dataModel.isSubdivisionSlot(position.trackId, position.bar, start);
    }

    /**
     * Inserts a note of the given duration at the given position, replacing existing content.
     *
     * @param position The grid position marking the note start.
     * @param duration The note duration as a fraction of the bar.
     * @param noteStyleId The selected instrument note-style id.
     *
     * @returns The selected audio data, or undefined when the edit was invalid.
     */
    public insertNote(position: IGridEditorPosition, duration: IFraction, noteStyleId: string): IAudioData | undefined {
        const cell = this.resolveCell(position);
        const style = this.noteStyleOf(position.trackId, noteStyleId);
        if (!cell || !style) {
            return undefined;
        }

        const start = this.resolveStartFraction(position);
        if (start === undefined) {
            return undefined;
        }

        const end = addFractions(start, duration);
        if (compareFractions(end, { numerator: 1, denominator: 1 }) > 0) {
            return undefined;
        }

        return this.dataModel.setNoteAt(position.trackId, position.bar, start, duration, noteStyleId)
            ? style
            : undefined;
    }

    /**
     * Applies a note style to all selected grid cells. Each selected cell receives a note of one
     * grid step; a subdivision slot keeps its own length, and an existing note starting at the
     * cell keeps its own length when only its style changes.
     *
     * @param entries The selected grid cells.
     * @param noteStyleId The instrument note-style id to apply.
     *
     * @returns True when at least one cell changed.
     */
    public override setSelectionNoteStyle(entries: ISelectionEntry[], noteStyleId: string): boolean {
        const targets = this.noteTargetsOf(entries);
        if (targets === undefined) {
            return super.setSelectionNoteStyle(entries, noteStyleId);
        }

        const requests = this.gridNoteWrites(targets, noteStyleId);
        if (requests.length === 0) {
            return false;
        }

        return this.dataModel.setNotesAt(requests);
    }

    /**
     * Clears the note style at a grid cell.
     *
     * @param position The grid cell to clear.
     * @returns True when the cell changed.
     */
    public clearNote(position: IGridEditorPosition): boolean {
        const cell = this.resolveCell(position);
        const measure = cell?.track.measures[position.bar - 1];
        const start = this.resolveStartFraction(position);
        if (measure === undefined || start === undefined) {
            return false;
        }

        return this.dataModel.setNoteAt(position.trackId, position.bar, start,
            reduceFraction(1, StepGrid.stepsPerBarOfMeter(measure.meter)), undefined);
    }

    /**
     * Creates a subdivision starting at the given cursor position. A subdivision-slot cursor
     * always creates a child that replaces exactly one parent slot.
     *
     * @param position The cursor position marking the subdivision start.
     * @param actual The number of equal slots the subdivision contains.
     * @param normal The number of grid steps the subdivision replaces.
     *
     * @returns True when the subdivision was created.
     */
    public createSubdivisionAtCursor(position: IGridEditorPosition, actual: number, normal: number): boolean {
        const measure = this.resolveMeasure(position.trackId, position.bar);
        if (!measure) {
            return false;
        }

        const stepsPerBar = StepGrid.stepsPerBarOfMeter(measure.meter);
        const start = position.start ?? reduceFraction(position.step, stepsPerBar);
        const selectedEvent = position.start === undefined
            ? undefined
            : measure.events.find((event) => {
                return compareFractions(event.start, position.start!) === 0;
            });
        const endStep = position.step + normal;
        if (!selectedEvent && endStep > stepsPerBar) {
            void requisitions.execute("showWarning", { key: "notice.subdivisionNoSpace" });

            return false;
        }

        const resolvedNormal = selectedEvent ? 1 : normal;
        const end = selectedEvent ? addFractions(start, selectedEvent.duration) : reduceFraction(endStep, stepsPerBar);

        return this.dataModel.createSubdivision(position.trackId, position.bar, start, end, actual, resolvedNormal);
    }

    /**
     * Creates a subdivision covering the contiguous, single-track selection described by the given
     * entries. The selection span becomes the subdivision's `normal` step count.
     *
     * @param entries The selection entries defining the subdivision span.
     * @param actual The number of equal slots the subdivision contains.
     *
     * @returns True when the subdivision was created.
     */
    public createSubdivisionForSelection(entries: ISelectionEntry[], actual: number): boolean {
        const range = this.resolveSelectionRange(entries);
        if (!range) {
            return false;
        }

        const measure = this.resolveMeasure(range.trackId, range.bar);
        if (!measure) {
            return false;
        }

        return this.dataModel.createSubdivision(range.trackId, range.bar, range.start, range.end,
            actual, range.spanSteps, this.selectedEventsOf(entries));
    }

    /**
     * Deletes the subdivision whose first event starts at the given position.
     *
     * @param position The grid position whose exact start identifies the subdivision.
     *
     * @returns True when a subdivision was deleted.
     */
    public deleteSubdivisionAt(position: IGridEditorPosition): boolean {
        const start = this.resolveStartFraction(position);

        return start === undefined
            ? false
            : this.dataModel.deleteSubdivisionAt(position.trackId, position.bar, start);
    }

    /**
     * Checks whether an empty subdivision starts at the given position.
     *
     * @param position The grid position whose exact start identifies the subdivision.
     *
     * @returns True when the position marks the first slot of an empty subdivision.
     */
    public hasEmptySubdivisionAt(position: IGridEditorPosition): boolean {
        const start = position.start;

        return start !== undefined
            && this.dataModel.hasEmptySubdivisionAt(position.trackId, position.bar, start);
    }

    /**
     * Resolves a grid position against the current arrangement.
     *
     * @param position The zero-based grid position.
     * @returns The resolved cell, or undefined when the position is invalid.
     */
    public resolveCell(position: IGridEditorPosition): IGridEditorCell | undefined {
        const arrangement = this.dataModel.arrangement;
        if (!arrangement || position.bar < 1 || position.bar > arrangement.timeParams.length) {
            return undefined;
        }

        const track = arrangement.tracks.find((candidate) => {
            return candidate.id === position.trackId;
        });
        if (!track) {
            return undefined;
        }

        const measure = track.measures[position.bar - 1];
        const stepsPerBar = StepGrid.stepsPerBarOfMeter(measure.meter);
        const note = track.getNoteAt(position.bar, reduceFraction(position.step, stepsPerBar),
            reduceFraction(1, stepsPerBar));

        return { ...position, arrangement, track, note };
    }

    /**
     * Returns the current arrangement cell for an existing note event.
     *
     * @param noteId The note event identifier.
     * @returns The note position, or undefined when the note is not present.
     */
    public findNote(noteId: number): IGridEditorCell | undefined {
        const arrangement = this.dataModel.arrangement;
        if (!arrangement) {
            return undefined;
        }

        for (const track of arrangement.tracks) {
            for (const measure of track.measures) {
                const event = measure.noteEvents.find((candidate) => {
                    return candidate.id === noteId;
                });
                if (event) {
                    return {
                        arrangement,
                        track,
                        bar: measure.number,
                        trackId: track.id,
                        step: Math.floor(event.start.numerator * StepGrid.stepsPerBarOfMeter(measure.meter)
                            / event.start.denominator),
                        note: event,
                    };
                }
            }
        }

        return undefined;
    }

    /**
     * Removes the content before the cursor: the note of the previous cell, or the subdivision the
     * cursor's cell sits in when that subdivision is still empty.
     *
     * @returns True when content changed.
     */
    protected override deleteContentBeforeCursor(): boolean {
        const cursor = this.cursor;
        if (cursor === undefined) {
            return false;
        }

        const cell = this.elementAt(cursor);
        const previousCell = cell === undefined ? undefined : this.findPreviousCell(cell);
        const previousPosition = previousCell === undefined ? undefined : this.positionAt(previousCell);
        if (previousPosition === undefined) {
            return false;
        }

        const position = this.gridPositionOf(cursor);
        if (this.hasEmptySubdivisionAt(position)) {
            this.deleteSubdivisionAt(position);
        } else {
            this.clearNote(this.gridPositionOf(previousPosition));
        }

        this.selectCursorAt(previousPosition);

        return true;
    }

    /**
     * Creates a subdivision. A selection of several cells spans the subdivision; a single cell at the
     * cursor starts it, replacing the steps the request names (ADR-0007).
     *
     * @param request The requested subdivision size.
     *
     * @returns True when the subdivision was created.
     */
    protected override createRequestedSubdivision(request: ISubdivisionCreationRequest): boolean {
        if (!this.editMode) {
            return false;
        }

        const entries = this.selectionEntries();
        if (this.isMultiCellSelection(entries)) {
            return this.createSubdivisionForSelection(entries, request.actual);
        }

        const cursor = this.cursor;

        return cursor !== undefined
            && this.createSubdivisionAtCursor(this.gridPositionOf(cursor), request.actual, request.normal);
    }

    /**
     * Writes a note at the cursor. A subdivision slot keeps its own duration and is only restyled;
     * an existing note starting at the cell is restyled and keeps its length; every other cell gets
     * a note of exactly one grid step, because the grid has no smaller raster to offer.
     *
     * @param noteStyleId The selected instrument note-style id.
     *
     * @returns True when the edit was applied.
     */
    protected override writeNoteAtCursor(noteStyleId: string): boolean {
        const cursor = this.cursor;
        if (cursor === undefined) {
            return false;
        }

        const position = this.gridPositionOf(cursor);
        const style = this.resolveNoteStyle(this.getNoteStyles(position.trackId), noteStyleId);
        if (style === undefined) {
            return false;
        }

        const start = this.resolveStartFraction(position);
        const startsNote = start !== undefined && this.hasNoteStartAt(position.trackId, position.bar, start);
        const applied = this.isSubdivisionSlot(position) || startsNote
            ? this.setNote(position, style.id)
            : this.insertStep(position, style.id);
        this.playNote(applied);
        this.advanceCursor();
        this.focusInput();

        return true;
    }

    /**
     * Turns the addressed cell into a rest. A cell covers one grid step, so there is no length to apply.
     *
     * @returns True when the edit was applied.
     */
    protected override writeRestAtCursor(): boolean {
        const cursor = this.cursor;
        if (cursor === undefined) {
            return false;
        }

        // An empty cell is already a rest, so clearing it changes nothing and must still move on.
        this.clearNote(this.gridPositionOf(cursor));
        this.advanceCursor();
        this.focusInput();

        return true;
    }

    /**
     * The grid has no free note lengths: every entry has the length of a grid step, or of the
     * subdivision slot it addresses, so a selected note value never applies here.
     *
     * @returns Always undefined.
     */
    protected override noteLengthAtCursor(): IFraction | undefined {
        return undefined;
    }

    /**
     * Checks whether a selection entry places the cursor. The grid addresses cells, so only a note does.
     *
     * @param entry The entry to inspect.
     *
     * @returns True when the entry places the cursor.
     */
    protected override isCursorEntry(entry: ISelectionEntry): boolean {
        return entry.granularity === SelectionGranularity.Note;
    }

    /**
     * Checks whether a selection covers more than one grid cell. A single selection entry can span
     * several cells when the cells share one event, which is the case for an empty cell range.
     *
     * @param entries The selection entries to inspect.
     *
     * @returns True when the selection covers more than one cell or a coarser element.
     */
    protected override isMultiCellSelection(entries: ISelectionEntry[]): boolean {
        if (super.isMultiCellSelection(entries)) {
            return true;
        }

        const target = entries.at(0)?.target;
        if (target?.granularity !== SelectionGranularity.Note) {
            return false;
        }

        const start = target.start ?? target.event.start;
        const measure = target.measure;
        if (this.dataModel.isSubdivisionSlot(measure.track.id, measure.number, start)) {
            return false;
        }

        const range = this.cellRangeOf(target);

        return range !== undefined && range.lastStep > range.firstStep;
    }

    protected override cursorSelectionEnd(event: IMeasureEvent, start: IFraction,
        measure: ISbDmTrackPiece): IFraction {
        return SelectionSerializer.spanEnd(event, start, measure);
    }

    protected override selectCursorAt(position: IMeasurePosition): void {
        super.selectCursorAt(position);
        this.revealCursor();
    }

    protected override drawnAnchorOf(cursor: IMeasurePosition): IFraction {
        return { ...cursor.start };
    }

    /**
     * The grid does not offer note lengths: every entry is one grid step, so a note value change
     * never alters existing content.
     *
     * @returns False, because no selection changes.
     */
    protected override resizeSelectionForLengthChange(): boolean {
        return false;
    }

    /**
     * Resolves the events addressed by a selection entry. The grid edits cells, so only a cell that
     * starts a note is addressed: a cell inside a longer note is grid layout and holds no note of its
     * own, and a rest keeps its length, because the grid has no free positions to move content into.
     *
     * @param entry The selection entry to resolve.
     *
     * @returns The addressed notes, in measure order.
     */
    protected override addressedEventsOf(entry: ISelectionEntry): IAddressedEvent[] {
        const { target } = entry;

        // A track, a whole measure or a track piece addresses every event it covers, so a length
        // applies to all of them at once.
        if (target.granularity === SelectionGranularity.Track || target.granularity === SelectionGranularity.Measure
            || target.granularity === SelectionGranularity.TrackPiece) {
            const arrangement = this.dataModel.arrangement;

            return arrangement ? selectionEventTargets(arrangement, [entry]) : [];
        }

        if (target.granularity === SelectionGranularity.Note) {
            const start = target.start ?? target.event.start;
            const event = modelEventAt(target.measure, start);
            if (event?.noteStyleId === undefined || compareFractions(event.start, start) !== 0) {
                return [];
            }

            return [this.addressedEventOf(event.start, target.measure)];
        }

        const addressed: IAddressedEvent[] = [];
        for (const event of target.events) {
            if (event.noteStyleId !== undefined) {
                addressed.push(this.addressedEventOf(event.start, target.measure));
            }
        }

        return addressed;
    }

    /**
     * Resolves the exact start fraction of a grid position, falling back to the grid step when the
     * position does not carry an exact subdivision-slot start.
     *
     * @param position The grid position to resolve.
     *
     * @returns The exact start fraction, or undefined when the position is invalid.
     */
    private resolveStartFraction(position: IGridEditorPosition): IFraction | undefined {
        if (position.start !== undefined) {
            return position.start;
        }

        const cell = this.resolveCell(position);
        if (!cell) {
            return undefined;
        }

        const measure = cell.track.measures[position.bar - 1];

        return reduceFraction(position.step, StepGrid.stepsPerBarOfMeter(measure.meter));
    }

    /**
     * Describes a position inside a measure the way the data model addresses a note.
     *
     * @param start The position as a fraction of the measure.
     * @param measure The measure the position belongs to.
     *
     * @returns The addressed event.
     */
    private addressedEventOf(start: IFraction, measure: ISbDmTrackPiece): IAddressedEvent {
        return { trackId: measure.track.id, bar: measure.number, start: { ...start } };
    }

    /**
     * Resolves the selection entries into a contiguous subdivision range. The entries must belong
     * to a single measure of a single track, be grid-aligned, and use note-level granularity.
     *
     * @param entries The selection entries to resolve.
     *
     * @returns The resolved range, or undefined when the selection is not a usable subdivision span.
     */
    private resolveSelectionRange(entries: ISelectionEntry[]): ISubdivisionRange | undefined {
        if (entries.length === 0) {
            return undefined;
        }

        const first = entries[0].target;
        if (first.granularity === SelectionGranularity.Track
            || first.granularity === SelectionGranularity.Measure
            || first.granularity === SelectionGranularity.TrackPiece) {
            return undefined;
        }

        const measure = first.measure;
        const stepsPerBar = StepGrid.stepsPerBarOfMeter(measure.meter);

        let minStep = Number.MAX_SAFE_INTEGER;
        let maxStep = Number.MIN_SAFE_INTEGER;

        for (const entry of entries) {
            const target = entry.target;
            if (target.granularity === SelectionGranularity.Track
                || target.granularity === SelectionGranularity.Measure
                || target.granularity === SelectionGranularity.TrackPiece || target.measure !== measure) {
                return undefined;
            }

            const spans: Array<{ start: IFraction; end: IFraction; }> = [];
            if (target.granularity === SelectionGranularity.Note) {
                spans.push({
                    start: target.start ?? target.event.start,
                    end: target.end ?? addFractions(target.event.start, target.event.duration),
                });
            } else {
                for (const event of target.events) {
                    spans.push({ start: event.start, end: addFractions(event.start, event.duration) });
                }
            }

            for (const span of spans) {
                const start = span.start.numerator * stepsPerBar / span.start.denominator;
                const end = span.end.numerator * stepsPerBar / span.end.denominator;

                // A subdivision slot does not align to a step and cannot become a subdivision again.
                if (!Number.isInteger(start) || !Number.isInteger(end)) {
                    return undefined;
                }

                minStep = Math.min(minStep, start);
                maxStep = Math.max(maxStep, end - 1);
            }
        }

        if (minStep === Number.MAX_SAFE_INTEGER || minStep < 0 || maxStep >= stepsPerBar) {
            return undefined;
        }

        const spanSteps = maxStep - minStep + 1;

        return {
            trackId: measure.track.id,
            bar: measure.number,
            start: reduceFraction(minStep, stepsPerBar),
            end: reduceFraction(maxStep + 1, stepsPerBar),
            spanSteps,
        };
    }

    /**
     * Writes a note of exactly one grid step into the cell a position addresses.
     *
     * @param position The cell to write to.
     * @param noteStyleId The selected instrument note-style id.
     *
     * @returns The selected audio data, or undefined when the edit was invalid.
     */
    private insertStep(position: IGridEditorPosition, noteStyleId: string): IAudioData | undefined {
        const measure = this.resolveMeasure(position.trackId, position.bar);
        if (measure === undefined) {
            return undefined;
        }

        const step = reduceFraction(1, StepGrid.stepsPerBarOfMeter(measure.meter));

        return this.insertNote(position, step, noteStyleId);
    }

    /**
     * Resolves the selected grid cells into note writes. Each selected cell writes a note of one
     * grid step or keeps the length of the event starting or subdividing there.
     *
     * @param targets The selected note targets.
     * @param noteStyleId The instrument note-style id to apply.
     *
     * @returns The writes to apply, or an empty array when the style cannot be applied to all tracks.
     */
    private gridNoteWrites(targets: INoteTarget[], noteStyleId: string): INoteWriteRequest[] {
        const tracks = new Map<number, ISbDmTrack>();
        for (const target of targets) {
            const track = target.measure.track;
            tracks.set(track.id, track);
        }

        let instrumentId: string | undefined;
        for (const track of tracks.values()) {
            if (instrumentId === undefined) {
                instrumentId = track.instrument.id;
            } else if (track.instrument.id !== instrumentId) {
                return [];
            }
        }

        const writes = new Map<string, INoteWriteRequest>();
        const addWrite = (request: INoteWriteRequest): void => {
            const start = reduceFraction(request.start.numerator, request.start.denominator);
            writes.set(`${request.trackId}:${request.bar}:${formatFraction(start)}`, { ...request, start });
        };

        for (const target of targets) {
            const measure = target.measure;
            const trackId = measure.track.id;
            const start = target.start ?? target.event.start;
            const stepsPerBar = StepGrid.stepsPerBarOfMeter(measure.meter);
            const step = reduceFraction(1, stepsPerBar);

            if (this.dataModel.isSubdivisionSlot(trackId, measure.number, start)) {
                const event = modelEventAt(measure, start);
                addWrite({
                    trackId, bar: measure.number, start, duration: event?.duration ?? step, noteStyleId,
                });

                continue;
            }

            const range = this.cellRangeOf(target);
            if (range === undefined) {
                continue;
            }

            for (let stepIndex = range.firstStep; stepIndex <= range.lastStep; stepIndex++) {
                const cellStart = reduceFraction(stepIndex, stepsPerBar);
                const event = modelEventAt(measure, cellStart);
                let duration = step;
                if (event?.noteStyleId !== undefined && compareFractions(event.start, cellStart) === 0) {
                    duration = event.duration;
                }

                addWrite({ trackId, bar: measure.number, start: cellStart, duration, noteStyleId });
            }
        }

        return [...writes.values()];
    }

    /**
     * Resolves the grid step range a note target covers within its measure.
     *
     * @param target The note target to inspect.
     *
     * @returns The measure and inclusive step range, or undefined when the start lies outside the grid.
     */
    private cellRangeOf(target: INoteTarget):
        { measure: ISbDmTrackPiece; firstStep: number; lastStep: number } | undefined {
        const measure = target.measure;
        const start = target.start ?? target.event.start;
        const end = target.end ?? addFractions(target.event.start, target.event.duration);
        const stepsPerBar = StepGrid.stepsPerBarOfMeter(measure.meter);
        if (start.numerator < 0 || compareFractions(start, { numerator: 1, denominator: 1 }) >= 0) {
            return undefined;
        }

        const firstStep = SelectionSerializer.cellOf(start, measure);
        const endSteps = end.numerator * stepsPerBar;
        const lastCell = Math.floor(((endSteps + end.denominator) - 1) / end.denominator) - 1;
        const lastStep = Math.min(stepsPerBar - 1, Math.max(firstStep, lastCell));

        return { measure, firstStep, lastStep };
    }

    /**
     * Resolves note targets for a selection of grid cells.
     *
     * @param entries The selection entries to resolve.
     *
     * @returns The note targets, or undefined when the selection contains a coarser element.
     */
    private noteTargetsOf(entries: ISelectionEntry[]): INoteTarget[] | undefined {
        const targets: INoteTarget[] = [];
        for (const entry of entries) {
            if (entry.granularity !== SelectionGranularity.Note
                || entry.target.granularity !== SelectionGranularity.Note) {
                return undefined;
            }

            targets.push(entry.target);
        }

        return targets;
    }

    /**
     * Describes a cursor position the way the grid addresses a cell. The raster needs the step the
     * exact position falls on, which the grid derives from the measure here (ADR-0006).
     *
     * @param position The fraction position to describe.
     *
     * @returns The grid position addressing the same element.
     */
    private gridPositionOf(position: IMeasurePosition): IGridEditorPosition {
        const measure = this.resolveMeasure(position.trackId, position.bar);
        const step = measure === undefined ? 0 : SelectionSerializer.cellOf(position.start, measure);

        return { bar: position.bar, trackId: position.trackId, step, start: { ...position.start } };
    }

    /**
     * Moves the cursor behind the written cell: to the next cell of the measure, or to the first cell
     * of the following measure of the track.
     */
    private advanceCursor(): void {
        const cursor = this.cursor;
        const cell = cursor === undefined ? undefined : this.elementAt(cursor);
        const nextCell = cell === undefined ? undefined : this.findNextCell(cell);
        const position = nextCell === undefined ? undefined : this.positionAt(nextCell);
        if (position !== undefined) {
            this.selectCursorAt(position);
        }
    }

    private findNextCell(cell: HTMLElement): HTMLElement | undefined {
        const row = cell.closest<HTMLElement>(".grid-measure-row");
        const rowLocation = row === null ? undefined : this.scoreElementRegistry.getLocation(row);
        if (row === null || rowLocation === undefined) {
            return undefined;
        }

        const cells = this.getCells(rowLocation.bar, rowLocation.trackId);
        const cellIndex = cells.indexOf(cell);
        if (cellIndex + 1 < cells.length) {
            return cells[cellIndex + 1];
        }

        const rows = this.getTrackRows(rowLocation.trackId);
        rows.sort((left, right) => {
            return (this.scoreElementRegistry.getLocation(left)?.bar ?? 0)
                - (this.scoreElementRegistry.getLocation(right)?.bar ?? 0);
        });
        const rowIndex = rows.indexOf(row);
        if (rowIndex < 0 || rowIndex + 1 >= rows.length) {
            return undefined;
        }

        const nextRowLocation = this.scoreElementRegistry.getLocation(rows[rowIndex + 1]);

        return nextRowLocation === undefined
            ? undefined
            : this.getCells(nextRowLocation.bar, nextRowLocation.trackId).at(0);
    }

    private findPreviousCell(cell: HTMLElement): HTMLElement | undefined {
        const row = cell.closest<HTMLElement>(".grid-measure-row");
        const rowLocation = row === null ? undefined : this.scoreElementRegistry.getLocation(row);
        if (row === null || rowLocation === undefined) {
            return undefined;
        }

        const cells = this.getCells(rowLocation.bar, rowLocation.trackId);
        const cellIndex = cells.indexOf(cell);
        if (cellIndex > 0) {
            return cells[cellIndex - 1];
        }

        const rows = this.getTrackRows(rowLocation.trackId);
        rows.sort((left, right) => {
            return (this.scoreElementRegistry.getLocation(left)?.bar ?? 0)
                - (this.scoreElementRegistry.getLocation(right)?.bar ?? 0);
        });
        const rowIndex = rows.indexOf(row);
        if (rowIndex <= 0) {
            return undefined;
        }

        const previousRowLocation = this.scoreElementRegistry.getLocation(rows[rowIndex - 1]);
        const previousCells = previousRowLocation === undefined
            ? []
            : this.getCells(previousRowLocation.bar, previousRowLocation.trackId);

        return previousCells[previousCells.length - 1];
    }

    private getTrackRows(trackId: number): HTMLElement[] {
        return this.scoreElementRegistry.findElements(ScoreElementKind.TrackRow)
            .filter((row) => {
                return row.classList.contains("grid-measure-row")
                    && this.scoreElementRegistry.getLocation(row)?.trackId === trackId;
            });
    }

    private getCells(bar: number, trackId: number): HTMLElement[] {
        return this.scoreElementRegistry.findElements(ScoreElementKind.GridCell, bar, trackId);
    }
}
