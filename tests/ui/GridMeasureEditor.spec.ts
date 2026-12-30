/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MeasureProjection, ProjectedItemKind, modelEventAt } from "../../src/core/MeasureProjection.js";
import { NoteLength } from "../../src/core/rest-notation.js";
import { ScoreBookDataModel, type ISbDmTrackPiece } from "../../src/core/ScoreBookDataModel.js";
import { addFractions, compareFractions } from "../../src/core/serialisation/numeric-functions.js";
import { StepGrid } from "../../src/core/StepGrid.js";
import { EditEntryMode, type IAudioData } from "../../src/core/types/general.js";
import { requisitions } from "../../src/supplement/Requisitions.js";
import { GridMeasureEditor } from "../../src/ui/GridMeasureEditor.js";
import type { IMeasureEditorInput } from "../../src/ui/MeasureEditor.js";
import { ScoreElementKind } from "../../src/ui/ScoreElementRegistry.js";
import { SelectionGranularity, SelectionSerializer, type ISelectionEntry } from "../../src/ui/SelectionSerializer.js";
import {
    createEditorInput, createGridEditor, createInstrument, hydrateMeasureEvents, measureEntry, noteEntry,
    noteGroupEntry, noteValue, setCellNote, trackEntry, trackPieceEntry,
} from "../unit-test-helpers.js";

/**
 * Returns the note style id covering the given step of a measure, or undefined for rests.
 *
 * @param measure The measure to inspect.
 * @param step The 0-based grid step to look up.
 * @returns The note style id covering the step, or undefined.
 */
const noteAtStep = (measure: ISbDmTrackPiece, step: number): string | undefined => {
    const stepsPerBar = StepGrid.stepsPerBarOfMeter(measure.meter);
    const start = { numerator: step, denominator: stepsPerBar };

    const event = measure.events.find((candidate) => {
        if (candidate.noteStyleId === undefined) {
            return false;
        }

        const end = addFractions(candidate.start, candidate.duration);

        return compareFractions(candidate.start, start) <= 0 && compareFractions(start, end) < 0;
    });

    return event?.noteStyleId;
};

describe("GridMeasureEditor clearSelection", { concurrent: false }, () => {
    let model: ScoreBookDataModel;
    let editor: GridMeasureEditor;
    let mutatedCalls: number;

    const mutationSpy = (): Promise<boolean> => {
        mutatedCalls++;

        return Promise.resolve(true);
    };

    beforeEach(() => {
        vi.restoreAllMocks();
        model = new ScoreBookDataModel();
        model.startNewArrangement([createInstrument("0", 0, 0), createInstrument("1", 1, 1)]);
        editor = createGridEditor(model);
        mutatedCalls = 0;
        requisitions.register("arrangementMutated", mutationSpy);
    });

    afterEach(() => {
        requisitions.unregister("arrangementMutated", mutationSpy);
    });

    it("clears a single note", () => {
        const track = model.arrangement!.tracks[0];
        setCellNote(model, track.id, 1, 2, "1");
        mutatedCalls = 0;

        const entry = noteEntry(track.measures[0], { numerator: 2, denominator: 16 });

        expect(editor.clearSelection([entry])).toBe(true);
        expect(noteAtStep(track.measures[0], 2)).toBeUndefined();
        expect(mutatedCalls).toBe(1);
    });

    it("clearNote targets a subdivision slot via its exact start", () => {
        const track = model.arrangement!.tracks[0];
        const measure = track.measures[0];

        measure.events.splice(0, measure.events.length,
            { start: { numerator: 0, denominator: 16 }, duration: { numerator: 1, denominator: 16 }, noteStyleId: "1" },
            { start: { numerator: 1, denominator: 16 }, duration: { numerator: 1, denominator: 16 }, noteStyleId: "1" },
            { start: { numerator: 1, denominator: 8 }, duration: { numerator: 1, denominator: 24 }, noteStyleId: "1" },
            { start: { numerator: 1, denominator: 6 }, duration: { numerator: 1, denominator: 24 }, noteStyleId: "1" },
            { start: { numerator: 5, denominator: 24 }, duration: { numerator: 1, denominator: 24 }, noteStyleId: "1" },
            { start: { numerator: 1, denominator: 4 }, duration: { numerator: 3, denominator: 4 } },
        );
        measure.subdivisions.push({ startIndex: 2, actual: 3, normal: 2, isTuplet: true });

        const position = {
            bar: 1,
            trackId: track.id,
            step: 2,
            start: { numerator: 1, denominator: 6 },
        };

        expect(editor.clearNote(position)).toBe(true);
        expect(measure.events[3].noteStyleId).toBeUndefined();
        expect(measure.events[3].start).toEqual({ numerator: 1, denominator: 6 });
        expect(measure.subdivisions).toEqual([{ startIndex: 2, actual: 3, normal: 2, isTuplet: true }]);
    });

    it("clears a note group range", () => {
        const track = model.arrangement!.tracks[0];
        for (let i = 0; i < 4; i++) {
            setCellNote(model, track.id, 1, i, "1");
        }

        const measure = track.measures[0];
        const entry = noteGroupEntry(measure, measure.events.slice(1, 3));

        expect(editor.clearSelection([entry])).toBe(true);

        // The cleared middle cells become a combined rest; the surrounding notes keep their durations.
        const notes = track.measures[0].events.filter((event) => {
            return event.noteStyleId !== undefined;
        });
        expect(notes).toHaveLength(2);
        expect(notes[0].start).toEqual({ numerator: 0, denominator: 1 });
        expect(notes[0].duration).toEqual({ numerator: 1, denominator: 16 });
        expect(notes[1].start).toEqual({ numerator: 3, denominator: 16 });
    });

    it("clears a track piece (track × measure)", () => {
        const track = model.arrangement!.tracks[0];
        setCellNote(model, track.id, 1, 0, "1");

        const entry = trackPieceEntry(track, track.measures[0]);

        expect(editor.clearSelection([entry])).toBe(true);
        expect(noteAtStep(track.measures[0], 0)).toBeUndefined();
    });

    it("clears a whole measure across all tracks", () => {
        for (const track of model.arrangement!.tracks) {
            setCellNote(model, track.id, 1, 0, "1");
        }

        mutatedCalls = 0;

        const entry = measureEntry(model.arrangement!.tracks[0].measures[0]);

        expect(editor.clearSelection([entry])).toBe(true);
        for (const track of model.arrangement!.tracks) {
            expect(noteAtStep(track.measures[0], 0)).toBeUndefined();
        }

        expect(mutatedCalls).toBe(1);
    });

    it("clears a whole track", () => {
        const track = model.arrangement!.tracks[0];
        setCellNote(model, track.id, 1, 0, "1");

        const entry = trackEntry(track);

        expect(editor.clearSelection([entry])).toBe(true);
        expect(noteAtStep(track.measures[0], 0)).toBeUndefined();
    });
});

describe("GridMeasureEditor setSelectionNoteStyle", { concurrent: false }, () => {
    let model: ScoreBookDataModel;
    let editor: GridMeasureEditor;
    let mutatedCalls: number;

    const mutationSpy = (): Promise<boolean> => {
        mutatedCalls++;

        return Promise.resolve(true);
    };

    beforeEach(() => {
        vi.restoreAllMocks();
        model = new ScoreBookDataModel();
        model.startNewArrangement([createInstrument("0", 0, 0), createInstrument("1", 1, 1)]);
        editor = createGridEditor(model);
        mutatedCalls = 0;
        requisitions.register("arrangementMutated", mutationSpy);
    });

    afterEach(() => {
        requisitions.unregister("arrangementMutated", mutationSpy);
    });

    it("sets the note style across all selected cells of one track", () => {
        const track = model.arrangement!.tracks[0];
        const measure = track.measures[0];
        const entries = [0, 1, 2].map((step) => {
            return noteEntry(measure, { numerator: step, denominator: StepGrid.stepsPerBarOfMeter(measure.meter) });
        });

        expect(editor.setSelectionNoteStyle(entries, "1")).toBe(true);
        expect(noteAtStep(track.measures[0], 0)).toBe("1");
        expect(noteAtStep(track.measures[0], 1)).toBe("1");
        expect(noteAtStep(track.measures[0], 2)).toBe("1");
        expect(mutatedCalls).toBe(1);
    });

    it("sets the note style across multiple tracks with the same instrument", () => {
        const trackA = model.arrangement!.tracks[0];
        const trackB = model.addTrack(trackA.instrument);

        const entries = [trackA, trackB].map((track) => {
            return noteEntry(track.measures[0], { numerator: 0, denominator: 1 });
        });

        expect(editor.setSelectionNoteStyle(entries, "1")).toBe(true);
        expect(noteAtStep(trackA.measures[0], 0)).toBe("1");
        expect(noteAtStep(trackB.measures[0], 0)).toBe("1");
    });

    it("writes one grid step per cell of a multi-cell note selection", () => {
        const track = model.arrangement!.tracks[0];
        const measure = track.measures[0];
        const entry: ISelectionEntry = {
            granularity: SelectionGranularity.Note,
            target: {
                granularity: SelectionGranularity.Note,
                measure,
                event: measure.events[0],
                start: { numerator: 2, denominator: 16 },
                end: { numerator: 5, denominator: 16 },
            },
        };

        expect(editor.setSelectionNoteStyle([entry], "1")).toBe(true);
        expect(noteAtStep(measure, 1)).toBeUndefined();
        expect(noteAtStep(measure, 2)).toBe("1");
        expect(noteAtStep(measure, 3)).toBe("1");
        expect(noteAtStep(measure, 4)).toBe("1");
        expect(noteAtStep(measure, 5)).toBeUndefined();

        const notes = measure.events.filter((event) => {
            return event.noteStyleId !== undefined;
        });
        expect(notes.map((event) => {
            return event.duration;
        })).toEqual([
            { numerator: 1, denominator: 16 },
            { numerator: 1, denominator: 16 },
            { numerator: 1, denominator: 16 },
        ]);
        expect(mutatedCalls).toBe(1);
    });

    it("keeps the length of an existing note starting at a selected cell", () => {
        const track = model.arrangement!.tracks[0];
        track.instrument.noteStyles["2"] = { id: "2" } as IAudioData;
        const measure = track.measures[0];
        measure.events.splice(0, measure.events.length,
            { start: { numerator: 0, denominator: 1 }, duration: { numerator: 1, denominator: 4 }, noteStyleId: "1" },
            { start: { numerator: 1, denominator: 4 }, duration: { numerator: 3, denominator: 4 } },
        );
        hydrateMeasureEvents(model.arrangement!);

        const entry = noteEntry(measure, { numerator: 0, denominator: 1 });
        expect(editor.setSelectionNoteStyle([entry], "2")).toBe(true);
        expect(measure.events[0].duration).toEqual({ numerator: 1, denominator: 4 });
        expect(measure.events[0].noteStyleId).toBe("2");
    });

    it("keeps a subdivision slot's length when its style changes", () => {
        const track = model.arrangement!.tracks[0];
        const measure = track.measures[0];
        measure.events.splice(0, measure.events.length,
            { start: { numerator: 0, denominator: 1 }, duration: { numerator: 1, denominator: 8 } },
            { start: { numerator: 1, denominator: 8 }, duration: { numerator: 1, denominator: 24 }, noteStyleId: "1" },
            { start: { numerator: 1, denominator: 6 }, duration: { numerator: 1, denominator: 24 }, noteStyleId: "1" },
            { start: { numerator: 5, denominator: 24 }, duration: { numerator: 1, denominator: 24 }, noteStyleId: "1" },
            { start: { numerator: 1, denominator: 4 }, duration: { numerator: 3, denominator: 4 } },
        );
        measure.subdivisions.push({ startIndex: 1, actual: 3, normal: 2, isTuplet: true });
        hydrateMeasureEvents(model.arrangement!);
        model.arrangement!.tracks[0].instrument.noteStyles["2"] = { id: "2" } as IAudioData;

        const event = modelEventAt(measure, { numerator: 1, denominator: 8 })!;
        const entry: ISelectionEntry = {
            granularity: SelectionGranularity.Note,
            target: {
                granularity: SelectionGranularity.Note,
                measure,
                event,
                start: { numerator: 1, denominator: 8 },
                end: { numerator: 1, denominator: 6 },
            },
        };

        expect(editor.setSelectionNoteStyle([entry], "2")).toBe(true);
        expect(measure.events[1].duration).toEqual({ numerator: 1, denominator: 24 });
        expect(measure.events[1].noteStyleId).toBe("2");
    });

    it("does not apply when selected cells use different instruments", () => {
        const trackA = model.arrangement!.tracks[0];
        const trackB = model.arrangement!.tracks[1];

        const entries = [trackA, trackB].map((track) => {
            return noteEntry(track.measures[0], { numerator: 0, denominator: 1 });
        });

        expect(editor.setSelectionNoteStyle(entries, "1")).toBe(false);
        expect(noteAtStep(trackA.measures[0], 0)).toBeUndefined();
        expect(noteAtStep(trackB.measures[0], 0)).toBeUndefined();
        expect(mutatedCalls).toBe(0);
    });

    it("returns false when the style is already applied to all cells", () => {
        const track = model.arrangement!.tracks[0];
        const measure = track.measures[0];
        const entries = [0, 1].map((step) => {
            return noteEntry(measure, { numerator: step, denominator: StepGrid.stepsPerBarOfMeter(measure.meter) });
        });

        expect(editor.setSelectionNoteStyle(entries, "1")).toBe(true);
        expect(editor.setSelectionNoteStyle(entries, "1")).toBe(false);
    });

    it("refreshSelection re-resolves the model event of every selected cell", () => {
        const track = model.arrangement!.tracks[0];
        track.instrument.noteStyles["1"] = { id: "1" } as IAudioData;

        // A note placed at step 0 occupies a single cell; the following cells are rest space.
        setCellNote(model, track.id, 1, 0, "1");
        hydrateMeasureEvents(model.arrangement!);

        const measure = track.measures[0];
        const stepsPerBar = StepGrid.stepsPerBarOfMeter(measure.meter);
        const entries: ISelectionEntry[] = [0, 1, 2].map((step) => {
            return noteEntry(measure, { numerator: step, denominator: stepsPerBar });
        });

        const refreshed = editor.refreshSelection(entries);

        expect(refreshed).toHaveLength(3);
        expect(refreshed.map((entry) => {
            return SelectionSerializer.coordinatesOf(entry).start;
        })).toEqual([
            { numerator: 0, denominator: 1 },
            { numerator: 1, denominator: 16 },
            { numerator: 1, denominator: 8 },
        ]);
    });
});

describe("GridMeasureEditor note length entry", { concurrent: false }, () => {
    let model: ScoreBookDataModel;
    let editor: GridMeasureEditor;

    beforeEach(() => {
        vi.restoreAllMocks();
        model = new ScoreBookDataModel();
        model.startNewArrangement([createInstrument("0", 0, 0)]);
        editor = createGridEditor(model);
    });

    it("offers no note length shortcuts", () => {
        editor.editMode = true;
        editor.entryMode = EditEntryMode.Insert;

        expect(editor.canApplyNoteLength(noteValue(NoteLength.Quarter))).toBe(false);
        expect(editor.canApplyNoteLength(noteValue(NoteLength.Sixteenth))).toBe(false);
    });

    it("inserts a note spanning the explicitly requested duration", () => {
        const track = model.arrangement!.tracks[0];
        track.instrument.noteStyles["1"] = { id: "1" } as IAudioData;
        const position = { bar: 1, trackId: track.id, step: 0 };

        const style = editor.insertNote(position, { numerator: 1, denominator: 4 }, "1");

        expect(style?.id).toBe("1");
        expect(noteAtStep(track.measures[0], 0)).toBe("1");
        expect(noteAtStep(track.measures[0], 3)).toBe("1");
        expect(noteAtStep(track.measures[0], 4)).toBeUndefined();
    });

    it("keeps a rest's length when a length is applied to a rest cell", () => {
        const track = model.arrangement!.tracks[0];
        const measure = track.measures[0];
        const rest = measure.events[0];
        expect(rest.noteStyleId).toBeUndefined();

        const entry = noteEntry(measure, { numerator: 0, denominator: 1 });

        // The grid addresses cells of its raster, so a rest keeps its length: the space a longer
        // rest would need can only come from the staff, which has free positions.
        expect(editor.resizeSelection([entry], noteValue(NoteLength.Half))).toBe(false);
        expect(measure.events).toHaveLength(1);
        expect(measure.events[0].duration).toEqual({ numerator: 1, denominator: 1 });
    });

    it("rejects a note that would extend past the bar", () => {
        const track = model.arrangement!.tracks[0];
        track.instrument.noteStyles["1"] = { id: "1" } as IAudioData;
        const position = { bar: 1, trackId: track.id, step: 13 };

        expect(editor.insertNote(position, { numerator: 1, denominator: 4 }, "1")).toBeUndefined();
    });

    it("writes a cell inside a longer note with the cell length", () => {
        const track = model.arrangement!.tracks[0];
        track.instrument.noteStyles["1"] = { id: "1" } as IAudioData;
        track.instrument.noteStyles["2"] = { id: "2" } as IAudioData;
        const measure = track.measures[0];
        measure.events.splice(0, measure.events.length,
            { start: { numerator: 0, denominator: 1 }, duration: { numerator: 1, denominator: 4 }, noteStyleId: "1" },
            { start: { numerator: 1, denominator: 4 }, duration: { numerator: 3, denominator: 4 } },
        );
        hydrateMeasureEvents(model.arrangement!);

        const style = editor.setNote({ bar: 1, trackId: track.id, step: 1 }, "2");

        expect(style?.id).toBe("2");
        expect(measure.events.filter((event) => {
            return event.noteStyleId !== undefined;
        }).map((event) => {
            return `${event.start.numerator}/${event.start.denominator}`
                + `+${event.duration.numerator}/${event.duration.denominator}:${event.noteStyleId}`;
        })).toEqual(["0/1+1/16:1", "1/16+1/16:2", "1/8+1/8:1"]);
    });

    it("keeps the length of an event that sits inside a step", () => {
        const track = model.arrangement!.tracks[0];
        track.instrument.noteStyles["1"] = { id: "1" } as IAudioData;
        const measure = track.measures[0];
        measure.events.splice(0, measure.events.length,
            {
                start: { numerator: 0, denominator: 1 }, duration: { numerator: 1, denominator: 32 },
                noteStyleId: "1"
            },
            { start: { numerator: 1, denominator: 32 }, duration: { numerator: 1, denominator: 32 } },
            { start: { numerator: 1, denominator: 16 }, duration: { numerator: 15, denominator: 16 } },
        );
        hydrateMeasureEvents(model.arrangement!);

        // The part of the step keeps its own length, so the thirty-second pair stays intact, while a
        // style written into a whole cell still takes the step's length.
        const position = { bar: 1, trackId: track.id, step: 0, start: { numerator: 1, denominator: 32 } };
        const style = editor.setNote(position, "1");

        expect(style?.id).toBe("1");
        expect(measure.events.slice(0, 2).map((event) => {
            return `${event.start.numerator}/${event.start.denominator}`
                + `+${event.duration.numerator}/${event.duration.denominator}:${event.noteStyleId}`;
        })).toEqual(["0/1+1/32:1", "1/32+1/32:1"]);
    });
});

describe("GridMeasureEditor subdivision editing", { concurrent: false }, () => {
    let model: ScoreBookDataModel;
    let editor: GridMeasureEditor;
    let mutatedCalls: number;

    const mutationSpy = (): Promise<boolean> => {
        mutatedCalls++;

        return Promise.resolve(true);
    };

    beforeEach(() => {
        vi.restoreAllMocks();
        model = new ScoreBookDataModel();
        model.startNewArrangement([createInstrument("0", 0, 0)]);
        editor = createGridEditor(model);
        mutatedCalls = 0;
        requisitions.register("arrangementMutated", mutationSpy);
    });

    afterEach(() => {
        requisitions.unregister("arrangementMutated", mutationSpy);
    });

    it("creates a triplet over the given range", () => {
        const track = model.arrangement!.tracks[0];

        const created = model.createSubdivision(track.id, 1,
            { numerator: 0, denominator: 1 }, { numerator: 1, denominator: 8 }, 3, 2);

        expect(created).toBe(true);
        expect(track.measures[0].subdivisions).toEqual([{ startIndex: 0, actual: 3, normal: 2, isTuplet: true }]);
        expect(mutatedCalls).toBe(1);
    });

    it("creates a nested subdivision within the selected parent slot", () => {
        const track = model.arrangement!.tracks[0];
        const measure = track.measures[0];
        model.createSubdivision(track.id, 1,
            { numerator: 0, denominator: 1 }, { numerator: 3, denominator: 16 }, 4, 3);

        const parentSlotStart = { ...measure.events[1].start };
        const parentSlotDuration = { ...measure.events[1].duration };

        const created = editor.createSubdivisionAtCursor({
            bar: 1,
            trackId: track.id,
            step: 0,
            start: parentSlotStart,
        }, 2, 3);

        expect(created).toBe(true);
        expect(measure.subdivisions).toHaveLength(2);
        expect(measure.subdivisions).toContainEqual({ startIndex: 0, actual: 4, normal: 3, isTuplet: true });
        expect(measure.subdivisions).toContainEqual({ startIndex: 1, actual: 2, normal: 1, isTuplet: false });
        expect(measure.events[1].start).toEqual(parentSlotStart);
        expect(measure.events[1].duration).toEqual({
            numerator: parentSlotDuration.numerator,
            denominator: parentSlotDuration.denominator * 2,
        });
    });

    it("preserves nested subdivision rendering when an inner slot changes", () => {
        const track = model.arrangement!.tracks[0];
        const measure = track.measures[0];
        model.createSubdivision(track.id, 1,
            { numerator: 0, denominator: 1 }, { numerator: 1, denominator: 2 }, 3, 8);
        const parentSlotStart = { ...measure.events[1].start };
        editor.createSubdivisionAtCursor({
            bar: 1,
            trackId: track.id,
            step: 0,
            start: parentSlotStart,
        }, 2, 3);

        const childSlotStart = { ...measure.events[2].start };
        const childSlotEnd = addFractions(childSlotStart, measure.events[2].duration);
        expect(model.setNoteAt(track.id, 1, childSlotStart, { numerator: 1, denominator: 16 }, "test"))
            .toBe(true);

        const projected = MeasureProjection.project(measure);
        const parent = projected[0];
        expect(parent.kind).toBe(ProjectedItemKind.Subdivision);
        if (parent.kind !== ProjectedItemKind.Subdivision) {
            return;
        }

        expect(parent.actual).toBe(3);
        expect(parent.normal).toBe(8);
        expect(parent.items[1].kind).toBe(ProjectedItemKind.Subdivision);
        if (parent.items[1].kind === ProjectedItemKind.Subdivision) {
            expect(parent.items[1]).toMatchObject({ actual: 2, normal: 1 });
        }

        expect(model.clearRanges([{
            trackId: track.id,
            bar: 1,
            start: childSlotStart,
            end: childSlotEnd,
        }])).toBe(true);

        const projectedAfterClear = MeasureProjection.project(measure);
        const parentAfterClear = projectedAfterClear[0];
        expect(parentAfterClear.kind).toBe(ProjectedItemKind.Subdivision);
        if (parentAfterClear.kind === ProjectedItemKind.Subdivision) {
            expect(parentAfterClear).toMatchObject({ actual: 3, normal: 8 });
            expect(parentAfterClear.items[1]).toMatchObject({
                kind: ProjectedItemKind.Subdivision,
                actual: 2,
                normal: 1,
            });
        }
    });

    it("deletes a fully selected empty subdivision", () => {
        const track = model.arrangement!.tracks[0];
        const measure = track.measures[0];
        model.createSubdivision(track.id, 1,
            { numerator: 0, denominator: 1 }, { numerator: 1, denominator: 8 }, 3, 2);

        const entries: ISelectionEntry[] = [0, 1, 2].map((index) => {
            const start = { numerator: index, denominator: 24 };

            return {
                granularity: SelectionGranularity.Note,
                bar: 1,
                trackId: track.id,
                startStep: 0,
                endStep: 0,
                start,
                target: {
                    granularity: SelectionGranularity.Note, measure, event: measure.events[index], start,
                },
            };
        });

        const deleted = editor.deleteEmptySubdivisionsForSelection(entries);

        expect(deleted).toBe(true);
        expect(measure.subdivisions).toHaveLength(0);
    });

    it("does not delete an empty subdivision when only part is selected", () => {
        const track = model.arrangement!.tracks[0];
        const measure = track.measures[0];
        model.createSubdivision(track.id, 1,
            { numerator: 0, denominator: 1 }, { numerator: 1, denominator: 8 }, 3, 2);

        const deleted = editor.deleteEmptySubdivisionsForSelection([{
            granularity: SelectionGranularity.Note,
            target: {
                granularity: SelectionGranularity.Note,
                measure,
                event: measure.events[0],
                start: { numerator: 0, denominator: 24 },
            },
        }]);

        expect(deleted).toBe(false);
        expect(measure.subdivisions).toHaveLength(1);
    });

    it("copies selected note values into the first subdivision slots", () => {
        const track = model.arrangement!.tracks[0];
        const measure = track.measures[0];
        setCellNote(model, track.id, 1, 0, "low");
        setCellNote(model, track.id, 1, 1, "mid");
        setCellNote(model, track.id, 1, 2, "high");

        const entries: ISelectionEntry[] = [0, 1, 2].map((step) => {
            return noteEntry(measure, { numerator: step, denominator: StepGrid.stepsPerBarOfMeter(measure.meter) });
        });

        const created = editor.createSubdivisionForSelection(entries, 5);

        expect(created).toBe(true);
        expect(measure.events.slice(0, 5).map((event) => {
            return event.noteStyleId;
        })).toEqual(["low", "mid", "high", undefined, undefined]);
    });

    it("uses the selected cells of a spanning note entry as the subdivision range", () => {
        const track = model.arrangement!.tracks[0];
        const measure = track.measures[0];
        const entry: ISelectionEntry = {
            granularity: SelectionGranularity.Note,
            target: {
                granularity: SelectionGranularity.Note,
                measure,
                event: measure.events[0],
                start: { numerator: 4, denominator: 16 },
                end: { numerator: 8, denominator: 16 },
            },
        };

        const created = editor.createSubdivisionForSelection([entry], 3);

        expect(created).toBe(true);
        expect(measure.subdivisions).toHaveLength(1);
        const subdivision = measure.subdivisions[0];
        expect(subdivision).toMatchObject({ actual: 3, normal: 4, isTuplet: true });
        expect(measure.events[subdivision.startIndex].start).toEqual({ numerator: 1, denominator: 4 });
    });

    it("deleteSubdivisionAt removes the subdivision at a step position", () => {
        const track = model.arrangement!.tracks[0];
        model.createSubdivision(track.id, 1,
            { numerator: 0, denominator: 1 }, { numerator: 1, denominator: 8 }, 3, 2);
        mutatedCalls = 0;

        const deleted = editor.deleteSubdivisionAt({ bar: 1, trackId: track.id, step: 0 });

        expect(deleted).toBe(true);
        expect(track.measures[0].subdivisions).toHaveLength(0);
        expect(mutatedCalls).toBe(1);
    });

    it("deleteSubdivisionAt honours an exact subdivision-slot start", () => {
        const track = model.arrangement!.tracks[0];
        model.createSubdivision(track.id, 1,
            { numerator: 0, denominator: 1 }, { numerator: 1, denominator: 8 }, 3, 2);
        mutatedCalls = 0;

        const deleted = editor.deleteSubdivisionAt({
            bar: 1, trackId: track.id, step: 0, start: { numerator: 0, denominator: 1 },
        });

        expect(deleted).toBe(true);
        expect(track.measures[0].subdivisions).toHaveLength(0);
    });
});

describe("GridMeasureEditor input", { concurrent: false }, () => {
    let model: ScoreBookDataModel;
    let editor: GridMeasureEditor;
    let input: IMeasureEditorInput;
    let trackId: number;

    beforeEach(() => {
        vi.restoreAllMocks();
        model = new ScoreBookDataModel();
        model.startNewArrangement([createInstrument("0", 0, 0)]);
        trackId = model.arrangement!.tracks[0].id;
        model.arrangement!.tracks[0].instrument.noteStyles["1"] = { id: "1" } as IAudioData;
        model.arrangement!.tracks[0].instrument.noteStyles["2"] = { id: "2" } as IAudioData;
        input = createEditorInput(model);
        editor = new GridMeasureEditor(model, input);
        editor.editMode = true;
    });

    /**
     * Builds the rendered measure row the way the grid renderer registers it: one cell per step.
     *
     * @returns The row element, holding its cells in step order.
     */
    const renderRow = (): HTMLElement => {
        const measure = model.arrangement!.tracks[0].measures[0];
        const stepsPerBar = StepGrid.stepsPerBarOfMeter(measure.meter);
        const row = document.createElement("div");
        row.className = "grid-measure-row";
        input.scoreElementRegistry.createRef({
            kind: ScoreElementKind.TrackRow, bar: 1, trackId, measure,
        })(row);

        for (let step = 0; step < stepsPerBar; step++) {
            const start = { numerator: step, denominator: stepsPerBar };
            const cell = document.createElement("div");
            cell.className = "note-viewer";
            row.append(cell);
            input.scoreElementRegistry.createRef({
                kind: ScoreElementKind.GridCell, bar: 1, trackId, step, start, measure,
            }, modelEventAt(measure, start))(cell);
        }

        return row;
    };

    it("ignores the selected note length and writes one grid step at the addressed cell", () => {
        const measure = model.arrangement!.tracks[0].measures[0];
        const cells = [...renderRow().querySelectorAll<HTMLElement>(".note-viewer")];

        expect(editor.hitTest(cells[2])).toBe(true);
        editor.setNoteLength(noteValue(NoteLength.Quarter));

        expect(editor.enterNote("1")).toBe(true);
        expect(noteAtStep(measure, 2)).toBe("1");
        expect(noteAtStep(measure, 3)).toBeUndefined();
        const inserted = measure.events.find((event) => {
            return compareFractions(event.start, { numerator: 2, denominator: 16 }) === 0;
        });
        expect(inserted?.duration).toEqual({ numerator: 1, denominator: 16 });
    });

    it.each([1, 2])(
        "writes one grid step at the last cell with %s bar(s) and leaves the next bar untouched",
        (barCount) => {
            if (barCount === 2) {
                model.insertBars(1, 1, false, false);
            }

            const track = model.arrangement!.tracks[0];
            const measure = track.measures[0];
            const cells = [...renderRow().querySelectorAll<HTMLElement>(".note-viewer")];
            editor.setNoteLength(noteValue(NoteLength.Eighth));
            expect(editor.hitTest(cells[cells.length - 1])).toBe(true);

            expect(editor.enterNote("1")).toBe(true);
            expect(noteAtStep(measure, 15)).toBe("1");
            const inserted = measure.events.find((event) => {
                return compareFractions(event.start, { numerator: 15, denominator: 16 }) === 0;
            });
            expect(inserted?.duration).toEqual({ numerator: 1, denominator: 16 });
            expect(model.arrangement!.timeParams.length).toBe(barCount);
            if (barCount === 2) {
                expect(noteAtStep(track.measures[1], 0)).toBeUndefined();
            }
        },
    );

    it("nests a tuplet inside a selected slot of a wide triplet", () => {
        const track = model.arrangement!.tracks[0];
        const measure = track.measures[0];
        model.createSubdivision(track.id, 1,
            { numerator: 0, denominator: 1 }, { numerator: 8, denominator: 16 }, 3, 8);

        const slot = measure.events[0];
        const slotEntry: ISelectionEntry = {
            granularity: SelectionGranularity.Note,
            target: {
                granularity: SelectionGranularity.Note,
                measure,
                event: slot,
                start: { ...slot.start },
                end: addFractions(slot.start, slot.duration),
            },
        };
        input.selectionManager.replaceSelection([slotEntry]);
        editor.cursorFromSelection({ added: [slotEntry], removed: [] });

        expect(editor.createSubdivision({ actual: 3, normal: 2 })).toBe(true);
        expect(measure.subdivisions).toHaveLength(2);
        expect(measure.subdivisions[1]).toMatchObject({ actual: 3, normal: 1 });
    });

    it("creates a tuplet over the selected cells instead of the whole track piece", () => {
        const measure = model.arrangement!.tracks[0].measures[0];
        const entry: ISelectionEntry = {
            granularity: SelectionGranularity.Note,
            target: {
                granularity: SelectionGranularity.Note,
                measure,
                event: measure.events[0],
                start: { numerator: 4, denominator: 16 },
                end: { numerator: 8, denominator: 16 },
            },
        };
        input.selectionManager.replaceSelection([entry]);

        expect(editor.createSubdivision({ actual: 3, normal: 2 })).toBe(true);
        expect(measure.subdivisions[0]).toMatchObject({ actual: 3, normal: 4, isTuplet: true });
        expect(measure.events[measure.subdivisions[0].startIndex].start).toEqual({ numerator: 1, denominator: 4 });
    });

    it("keeps notes entered at the bar end inside the bar and leaves the selection usable", () => {
        const track = model.arrangement!.tracks[0];
        const measure = track.measures[0];
        const cells = [...renderRow().querySelectorAll<HTMLElement>(".note-viewer")];
        editor.setNoteLength(noteValue(NoteLength.Quarter));
        expect(editor.hitTest(cells[14])).toBe(true);

        expect(editor.enterNote("1")).toBe(true);
        hydrateMeasureEvents(model.arrangement!);
        expect(editor.enterNote("1")).toBe(true);
        hydrateMeasureEvents(model.arrangement!);

        const second = measure.events.find((event) => {
            return compareFractions(event.start, { numerator: 15, denominator: 16 }) === 0;
        });
        expect(second?.duration).toEqual({ numerator: 1, denominator: 16 });
        expect(measure.events.every((event) => {
            return compareFractions(addFractions(event.start, event.duration), { numerator: 1, denominator: 1 }) <= 0;
        })).toBe(true);

        const first = noteEntry(measure, { numerator: 14, denominator: 16 });
        input.selectionManager.replaceSelection([first]);
        editor.cursorFromSelection({ added: [first], removed: [] });
        expect(editor.deleteForward()).toBe(true);

        const remaining = measure.events.find((event) => {
            return compareFractions(event.start, { numerator: 15, denominator: 16 }) === 0;
        })!;
        const arrowSelection: ISelectionEntry = {
            granularity: SelectionGranularity.Note,
            target: {
                granularity: SelectionGranularity.Note,
                measure,
                event: remaining,
                start: { numerator: 15, denominator: 16 },
            },
        };
        input.selectionManager.replaceSelection([arrowSelection]);
        editor.cursorFromSelection({ added: [arrowSelection], removed: [] });
        expect(editor.deleteForward()).toBe(true);
        expect(input.selectionManager.currentSelection.size).toBe(1);
    });

    it("follows a selection change to place the cursor", () => {
        const measure = model.arrangement!.tracks[0].measures[0];
        const entry = noteEntry(measure, { numerator: 1, denominator: 16 });
        input.selectionManager.replaceSelection([entry]);

        editor.cursorFromSelection({
            added: [entry],
            removed: [],
        });
        editor.setNoteLength(noteValue(NoteLength.Quarter));
        editor.enterNote("1");

        expect(noteAtStep(measure, 1)).toBe("1");
        expect(noteAtStep(measure, 2)).toBeUndefined();
    });

    it("leaves an existing style unchanged in overwrite mode and advances the cursor", () => {
        const measure = model.arrangement!.tracks[0].measures[0];
        setCellNote(model, trackId, 1, 0, "1");
        const cells = [...renderRow().querySelectorAll<HTMLElement>(".note-viewer")];

        editor.entryMode = EditEntryMode.Overwrite;
        expect(editor.hitTest(cells[0])).toBe(true);
        expect(editor.enterNote("1")).toBe(true);

        expect(noteAtStep(measure, 0)).toBe("1");
        expect(SelectionSerializer.coordinatesOf(
            [...input.selectionManager.currentSelection.values()][0],
        ).start).toEqual({ numerator: 1, denominator: 16 });
    });

    it("changes an existing note to style 2 repeatedly in overwrite mode", () => {
        const measure = model.arrangement!.tracks[0].measures[0];
        setCellNote(model, trackId, 1, 0, "1");
        setCellNote(model, trackId, 1, 1, "1");
        setCellNote(model, trackId, 1, 2, "1");
        const cells = [...renderRow().querySelectorAll<HTMLElement>(".note-viewer")];

        editor.entryMode = EditEntryMode.Overwrite;
        expect(editor.hitTest(cells[0])).toBe(true);
        expect(editor.enterNote("2")).toBe(true);
        expect(noteAtStep(measure, 0)).toBe("2");

        expect(editor.enterNote("2")).toBe(true);
        expect(noteAtStep(measure, 1)).toBe("2");

        expect(editor.enterNote("2")).toBe(true);
        expect(noteAtStep(measure, 2)).toBe("2");
    });

    it("keeps one cell selected and continues from the next cell after entering into an empty track piece", () => {
        const measure = model.arrangement!.tracks[0].measures[0];
        const cells = [...renderRow().querySelectorAll<HTMLElement>(".note-viewer")];
        const focusSpy = vi.spyOn(input.eventContainer, "focus");

        editor.entryMode = EditEntryMode.Overwrite;
        editor.setNoteLength(noteValue(NoteLength.Sixteenth));
        const entry = noteEntry(measure, { numerator: 0, denominator: 1 });
        input.selectionManager.replaceSelection([entry]);
        editor.cursorFromSelection({ added: [entry], removed: [] });
        expect(editor.hitTest(cells[0])).toBe(true);

        expect(editor.enterNote("1")).toBe(true);
        expect(noteAtStep(measure, 0)).toBe("1");

        const selected = [...input.selectionManager.currentSelection.values()];
        expect(selected).toHaveLength(1);
        expect(SelectionSerializer.coordinatesOf(selected[0])).toMatchObject({
            start: { numerator: 1, denominator: 16 },
            end: { numerator: 1, denominator: 8 },
        });

        editor.cursorFromSelection({ added: selected, removed: [] });
        expect(editor.enterNote("2")).toBe(true);
        expect(noteAtStep(measure, 1)).toBe("2");
        expect(focusSpy).toHaveBeenCalled();
    });

    it.each([EditEntryMode.Insert, EditEntryMode.Overwrite])(
        "advances through an empty track piece when rest is entered repeatedly (%s)",
        (entryMode) => {
            const track = model.arrangement!.tracks[0];
            const cells = [...renderRow().querySelectorAll<HTMLElement>(".note-viewer")];
            const focusSpy = vi.spyOn(input.eventContainer, "focus");

            editor.entryMode = entryMode;
            input.selectionManager.replaceSelection([trackPieceEntry(track, track.measures[0])]);
            expect(editor.hitTest(cells[0])).toBe(true);

            expect(editor.enterRest()).toBe(true);
            let entries = [...input.selectionManager.currentSelection.values()];
            expect(SelectionSerializer.coordinatesOf(entries[0]).start).toEqual({ numerator: 1, denominator: 16 });

            expect(editor.enterRest()).toBe(true);
            entries = [...input.selectionManager.currentSelection.values()];
            expect(SelectionSerializer.coordinatesOf(entries[0]).start).toEqual({ numerator: 1, denominator: 8 });

            expect(focusSpy).toHaveBeenCalled();
        },
    );

    it("asks the viewer to reveal the next cell after an entry advances the cursor", () => {
        const cells = [...renderRow().querySelectorAll<HTMLElement>(".note-viewer")];
        const execute = vi.spyOn(requisitions, "execute");
        editor.entryMode = EditEntryMode.Overwrite;
        editor.setNoteLength(noteValue(NoteLength.Sixteenth));
        expect(editor.hitTest(cells[0])).toBe(true);

        expect(editor.enterNote("1")).toBe(true);

        expect(execute).toHaveBeenCalledWith("measureVisibilityRequested", {
            bar: 1,
            trackId,
            position: { numerator: 1, denominator: 16 },
            centre: true,
        });
    });

    it("drops the cursor when the selection is cleared", () => {
        const measure = model.arrangement!.tracks[0].measures[0];
        editor.cursorFromSelection({ added: [noteEntry(measure, { numerator: 1, denominator: 16 })], removed: [] });

        editor.cursorFromSelection({ added: [], removed: [] });
        editor.setNoteLength(noteValue(NoteLength.Quarter));

        // Without a cursor no cell is addressed, so nothing is written.
        expect(editor.enterNote("1")).toBe(false);
        expect(noteAtStep(measure, 1)).toBeUndefined();
    });

    it("removes the note of the cell before the cursor", () => {
        const measure = model.arrangement!.tracks[0].measures[0];
        setCellNote(model, trackId, 1, 2, "1");
        setCellNote(model, trackId, 1, 3, "1");
        const cells = [...renderRow().querySelectorAll<HTMLElement>(".note-viewer")];

        expect(editor.hitTest(cells[3])).toBe(true);
        expect(editor.deleteBackward()).toBe(true);

        expect(noteAtStep(measure, 2)).toBeUndefined();
        expect(noteAtStep(measure, 3)).toBe("1");
    });

    it("keeps the cleared cell selected, so the cursor stands where the note stood", () => {
        const measure = model.arrangement!.tracks[0].measures[0];
        setCellNote(model, trackId, 1, 2, "1");
        input.selectionManager.replaceSelection([noteEntry(measure, { numerator: 2, denominator: 16 })]);

        expect(editor.deleteForward()).toBe(true);

        // The cell holds a rest now and stays selected: the view derives its cursor from a selection of one
        // element, so the cursor keeps standing on the cell the delete emptied.
        expect(noteAtStep(measure, 2)).toBeUndefined();
        const entries = [...input.selectionManager.currentSelection.values()];
        expect(entries).toHaveLength(1);

        // The coordinates come back reduced, so step 2 of 16 cells reads as an eighth.
        expect(SelectionSerializer.coordinatesOf(entries[0]).start).toEqual({ numerator: 1, denominator: 8 });
    });

    it("rejects a hit test outside the edit mode", () => {
        const cells = [...renderRow().querySelectorAll<HTMLElement>(".note-viewer")];
        editor.editMode = false;

        expect(editor.hitTest(cells[2])).toBe(false);
    });
});
