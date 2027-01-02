/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppStorage } from "../../src/core/AppStorage.js";
import { MetronomeSound } from "../../src/core/MetronomeSound.js";
import {
    SbDmEntityType, type ISbDmArrangement, type ISbDmNoteEvent, type ISbDmTrack,
    type ISbDmTrackPiece, type ScoreBookDataModel,
} from "../../src/core/ScoreBookDataModel.js";
import type { IFraction, IMeasureEvent, Mutable } from "../../src/core/types/general.js";
import { TrackViewMode } from "../../src/core/types/general.js";
import { requisitions, type IMeasureVisibilityRequest } from "../../src/supplement/Requisitions.js";
import { SelectionManager } from "../../src/ui/SelectionManager.js";
import {
    SelectionGranularity, SelectionMode, type ISelectionDelta, type ISelectionEntry, type ISelectionHitEntry
} from "../../src/ui/SelectionSerializer.js";
import { measureEntry, trackEntry, trackPieceEntry } from "../unit-test-helpers.js";
import { instrumentIdOf } from "../instrument-ids.js";

const makeArrangement = (tracks: ISbDmTrack[]): ISbDmArrangement => {
    const arrangement: ISbDmArrangement = {
        type: SbDmEntityType.Arrangement,
        id: 1,
        title: "arr",
        tracks,
        timeParams: {
            timeSignature: "4/4",
            tempo: 120,
            length: 1,
            pulse: "1/4",
        },
        toSnapshot: vi.fn(() => {
            return {
                version: 2,
                timeParams: { timeSignature: "4/4", tempo: 120, length: 1, pulse: "1/4" },
                tracks: [],
            };
        }),
        addTrack: vi.fn(),
        removeTrack: vi.fn(),
        duplicateTrack: vi.fn(),
        insertBars: vi.fn(),
        deleteBar: vi.fn(),
        clearBar: vi.fn(),
        duplicateBar: vi.fn(),
        applyArrangementSnapshot: vi.fn(),
        mainVolume: 100,
        loop: false,
        useMetronome: false,
        metronomeSound: MetronomeSound.Beep,
        metronomeVolume: 100,
        countIn: false,
    };

    return arrangement;
};

const makeTrack = (notes: Array<Mutable<ISbDmNoteEvent>>, arrangement: ISbDmArrangement): ISbDmTrack => {
    const track: ISbDmTrack = {
        type: SbDmEntityType.Track,
        id: Math.floor(Math.random() * 1000),
        name: "track",
        volume: 1,
        effectiveVolume: 1,
        arrangement,
        instrument: {
            type: SbDmEntityType.Instrument,
            id: instrumentIdOf("inst"),
            typeId: "inst",
            displayOrder: 0,
            displayName: "inst",
            image: {
                type: SbDmEntityType.InstrumentImage,
                id: 1,
                filePath: "path/to/image.png",
            },
            color: "blue",
            state: {
                initialized: true,
                isLeaf: true,
                expanded: false,
                expandedOnce: false,
            },
            noteStyles: {},
            range: [21, 108],
        },
        measures: [],
        clear: vi.fn(),
        getNoteAt: () => {
            return undefined;
        },
        get notes() {
            return (function* () {
                for (const n of notes) {
                    yield n;
                }
            })();
        }
    };

    notes.forEach((n) => {
        n.track = track;
    });

    return track;
};

const makeNote = (id: number): Mutable<ISbDmNoteEvent> => {
    return {
        type: SbDmEntityType.NoteEvent,
        id,
        measure: {
            type: SbDmEntityType.TrackPiece,
            id: 1,
            track: { id: 7, measures: [] } as unknown as ISbDmTrack,
            number: 1,
            meter: { beats: 4, beatUnits: 4 },
            events: [],
            subdivisions: [],
            noteEvents: [],
        },
        start: { numerator: 0, denominator: 1 },
        duration: { numerator: 1, denominator: 1 },
        track: undefined as unknown as ISbDmTrack,
    };
};

/**
 * Builds the selection entry of a note cell. The selection holds model objects, so the tests only
 * need a note, its measure and the addressed start.
 *
 * @param note The note the cell belongs to.
 * @param start The cell start within the note's measure.
 *
 * @returns The selection entry addressing that cell.
 */
const cellEntry = (note: Mutable<ISbDmNoteEvent>, start: IFraction): ISelectionEntry => {
    return {
        granularity: SelectionGranularity.Note,
        target: { granularity: SelectionGranularity.Note, measure: note.measure, event: note, start },
    };
};

/**
 * @param x The rectangle's X coordinate.
 * @param y The rectangle's Y coordinate.
 * @param width The rectangle's width.
 * @param height The rectangle's height.
 *
 * @returns The rectangle, in the shape the DOM hands out.
 */
const rectOf = (x: number, y: number, width: number, height: number): DOMRect => {
    return {
        x, y, width, height,
        left: x, top: y, right: x + width, bottom: y + height,
        toJSON: () => {
            return {};
        },
    };
};

/**
 * Builds a tiny rect at the origin, standing in for the click position a hit test runs on.
 *
 * @returns The click rect.
 */
const clickRect = (): DOMRect => {
    return rectOf(0, 0, 1, 1);
};

describe("SelectionManager (class)", { concurrent: false }, () => {
    let manager: SelectionManager;
    let track: ISbDmTrack;
    let noteA: Mutable<ISbDmNoteEvent>;
    let noteB: Mutable<ISbDmNoteEvent>;

    beforeEach(() => {
        noteA = makeNote(1);
        noteB = makeNote(2);
        const arrangement = makeArrangement([] as ISbDmTrack[]);
        track = makeTrack([noteA, noteB], arrangement);
        arrangement.tracks.push(track);
        manager = new SelectionManager();
    });

    it("starts with nothing selected", () => {
        expect(manager.currentSelection.size).toBe(0);
        expect(manager.hasSelection).toBe(false);
    });

    it("stores a selection without its model objects", () => {
        vi.useFakeTimers();

        const entry = cellEntry(noteA, { numerator: 0, denominator: 1 });

        manager.replaceSelection([entry]);
        vi.advanceTimersByTime(400);
        vi.useRealTimers();

        const stored = AppStorage.loadUISettings()?.viewSettings?.selectionState ?? "";

        expect(stored).not.toBe("");
        expect(JSON.parse(stored)).toEqual({
            version: 1,
            anchor: {
                granularity: SelectionGranularity.Note,
                bar: 1,
                trackId: 7,
                position: { numerator: 0, denominator: 1 },
            },
            entries: [{
                granularity: SelectionGranularity.Note,
                bar: 1,
                trackId: 7,
                start: { numerator: 0, denominator: 1 },
                end: { numerator: 1, denominator: 1 },
            }],
        });
    });

    it("can construct via new", () => {
        const m = new SelectionManager();
        expect(m).toBeInstanceOf(SelectionManager);
    });

    it("replaceSelection swaps the whole selection and publishes a single delta", () => {
        const added: ISelectionEntry[] = [];
        const removed: ISelectionEntry[] = [];

        const spy = (delta: ISelectionDelta): Promise<boolean> => {
            added.push(...delta.added);
            removed.push(...delta.removed);

            return Promise.resolve(true);
        };

        requisitions.register("selectionChanged", spy);

        const note = cellEntry(noteA, { numerator: 0, denominator: 1 });

        manager.selectSingleNote(note);
        added.length = 0;
        removed.length = 0;

        const clearedA = cellEntry(noteA, { numerator: 0, denominator: 1 });
        const clearedB = cellEntry(noteB, { numerator: 2, denominator: 16 });

        manager.replaceSelection([clearedA, clearedB]);
        requisitions.unregister("selectionChanged", spy);

        expect(manager.currentSelection.size).toBe(2);
        expect([...manager.currentSelection.values()]).toEqual([clearedA, clearedB]);
        expect(added).toEqual([clearedA, clearedB]);
        expect(removed).toEqual([note]);
    });

    it("publishes the pointer-down hit and only changed drag-selection entries", async () => {
        const first = cellEntry(noteA, { numerator: 0, denominator: 1 });
        const second = cellEntry(noteB, { numerator: 2, denominator: 16 });
        const previous = cellEntry(noteB, { numerator: 4, denominator: 16 });
        const firstHit: ISelectionHitEntry = { ...first, rect: rectOf(0, 0, 1, 1) };
        const secondHit: ISelectionHitEntry = { ...second, rect: rectOf(0, 0, 1, 1) };
        const deltas: ISelectionDelta[] = [];
        const spy = (delta: ISelectionDelta): Promise<boolean> => {
            deltas.push(delta);

            return Promise.resolve(true);
        };

        manager.registerHitTester({
            hitTest: (rect) => {
                return rect.width > 1 ? [firstHit, secondHit] : [firstHit];
            },
        });
        requisitions.register("selectionChanged", spy);

        try {
            manager.replaceSelection([previous]);
            deltas.length = 0;

            manager.beginSelection(SelectionMode.New, clickRect());

            expect(deltas).toEqual([
                { added: [], removed: [previous] },
                { added: [first], removed: [] },
            ]);

            const dragRect = rectOf(0, 0, 10, 10);
            await requisitions.execute("selectionRectChanged", { rect: dragRect });

            expect(deltas).toEqual([
                { added: [], removed: [previous] },
                { added: [first], removed: [] },
                { added: [second], removed: [] },
            ]);

            await requisitions.execute("selectionRectChanged", { rect: dragRect });
            manager.finishSelection();

            expect(deltas).toHaveLength(3);
        } finally {
            requisitions.unregister("selectionChanged", spy);
            manager.dispose();
        }
    });

    it("keeps note selections for subdivision slots after note ids are cleared", () => {
        const entries: ISelectionEntry[] = [0, 1, 2].map((slot) => {
            return cellEntry(noteA, { numerator: slot, denominator: 3 });
        });

        manager.replaceSelection(entries);

        expect(manager.currentSelection.size).toBe(3);
        expect([...manager.currentSelection.values()]).toEqual(entries);
    });

    it("places the cursor on the addressed note when a click only places a cursor", () => {
        const cursor = cellEntry(noteA, { numerator: 0, denominator: 1 });
        manager.registerHitTester({
            hitTest: () => {
                return [trackEntry(track), measureEntry(noteA.measure), cursor].map((entry) => {
                    return { ...entry, rect: rectOf(0, 0, 0, 0) };
                });
            },
        });

        manager.endSelection(clickRect(), true);

        expect([...manager.currentSelection.values()]).toEqual([cursor]);
    });

    it("leaves the cursor alone when a click that only places a cursor addresses no note", () => {
        const cursor = cellEntry(noteA, { numerator: 0, denominator: 1 });
        manager.replaceSelection([cursor]);
        manager.registerHitTester({
            hitTest: () => {
                return [measureEntry(noteA.measure)].map((entry) => {
                    return { ...entry, rect: rectOf(0, 0, 0, 0) };
                });
            },
        });

        manager.endSelection(clickRect(), true);

        expect([...manager.currentSelection.values()]).toEqual([cursor]);
    });
});

describe("SelectionManager click resolution", { concurrent: false }, () => {
    let manager: SelectionManager;
    let track: ISbDmTrack;
    let referenceMeasure: ISbDmTrackPiece;

    /**
     * Builds a hit entry for a track piece whose element spans the given band.
     *
     * @param measureNumber The measure number, which tells the pieces apart.
     * @param top The element's top edge.
     *
     * @returns The hit entry with the rect of its element.
     */
    const piece = (measureNumber: number, top: number): ISelectionHitEntry => {
        const measure = { ...referenceMeasure, number: measureNumber } as ISbDmTrackPiece;

        return { ...trackPieceEntry(track, measure), rect: rectOf(0, top, 100, 80) };
    };

    /**
     * @param top The click rectangle's top edge.
     *
     * @returns A click rectangle whose centre sits a half pixel below that edge.
     */
    const click = (top: number): DOMRect => {
        return rectOf(0, top, 1, 1);
    };

    /**
     * @param hit A hit-test entry.
     *
     * @returns The entry as the selection stores it, without the rect it was hit at.
     */
    const stored = (hit: ISelectionHitEntry): ISelectionEntry => {
        return { granularity: hit.granularity, target: hit.target };
    };

    beforeEach(() => {
        const note = makeNote(1);
        const arrangement = makeArrangement([] as ISbDmTrack[]);
        track = makeTrack([note], arrangement);
        arrangement.tracks.push(track);
        referenceMeasure = note.measure;
        manager = new SelectionManager();
    });

    it("selects the track piece closest to the click's centre", () => {
        const upper = piece(1, 0);
        const lower = piece(2, 80);
        manager.registerHitTester({
            hitTest: () => {
                return [upper, lower];
            },
        });

        manager.endSelection(click(60));
        expect([...manager.currentSelection.values()]).toEqual([stored(upper)]);

        manager.endSelection(click(100));
        expect([...manager.currentSelection.values()]).toEqual([stored(lower)]);
    });

    it("keeps the track piece later in the DOM when both are equally close", () => {
        const upper = piece(1, 0);
        const lower = piece(2, 80);
        manager.registerHitTester({
            hitTest: () => {
                return [upper, lower];
            },
        });

        // The click's centre sits on the shared edge, which both elements include.
        manager.endSelection(click(79.5));
        expect([...manager.currentSelection.values()]).toEqual([stored(lower)]);
    });
});

describe("SelectionManager note groups", { concurrent: false }, () => {
    /**
     * Builds a measure holding five sixteenths, which is what the group fixtures address.
     *
     * @returns The measure to build groups in.
     */
    const makeGroupMeasure = (): ISbDmTrackPiece => {
        return {
            id: 1,
            type: SbDmEntityType.TrackPiece,
            track: { id: 9, measures: [] } as unknown as ISbDmTrack,
            number: 1,
            meter: { beats: 4, beatUnits: 4, stepResolution: 16, beatGroups: [4, 4, 4, 4] },
            events: [0, 1, 2, 3, 4].map((index) => {
                return {
                    start: { numerator: index, denominator: 16 },
                    duration: { numerator: 1, denominator: 16 },
                };
            }),
            subdivisions: [],
            noteEvents: [],
        } as unknown as ISbDmTrackPiece;
    };

    it("extends a group selection to include every covered event", () => {
        const measure = makeGroupMeasure();
        const beamGroup: ISelectionEntry = {
            granularity: SelectionGranularity.NoteGroup,
            target: {
                granularity: SelectionGranularity.NoteGroup,
                measure,
                events: measure.events.slice(0, 3),
            },
        };
        const tupletGroup: ISelectionEntry = {
            granularity: SelectionGranularity.NoteGroup,
            target: { granularity: SelectionGranularity.NoteGroup, measure, events: [...measure.events] },
        };

        const removed: ISelectionEntry[] = [];
        const spy = (delta: ISelectionDelta): Promise<boolean> => {
            removed.push(...delta.removed);

            return Promise.resolve(true);
        };

        const manager = new SelectionManager();
        requisitions.register("selectionChanged", spy);

        manager.selectNotes([beamGroup]);
        manager.selectionMode = SelectionMode.Add;
        manager.selectNotes([tupletGroup]);
        requisitions.unregister("selectionChanged", spy);

        // Extending to a covering group keeps the full contiguous event span.
        expect([...manager.currentSelection.values()]).toEqual([tupletGroup]);
        expect(removed).toEqual([beamGroup]);
    });

    it("does not shrink a group selection when extending to a narrower group", () => {
        const measure = makeGroupMeasure();
        const beamGroup: ISelectionEntry = {
            granularity: SelectionGranularity.NoteGroup,
            target: {
                granularity: SelectionGranularity.NoteGroup,
                measure,
                events: measure.events.slice(0, 3),
            },
        };
        const tupletGroup: ISelectionEntry = {
            granularity: SelectionGranularity.NoteGroup,
            target: { granularity: SelectionGranularity.NoteGroup, measure, events: [...measure.events] },
        };

        const manager = new SelectionManager();

        manager.selectNotes([tupletGroup]);
        manager.selectionMode = SelectionMode.Add;
        manager.selectNotes([beamGroup]);

        expect([...manager.currentSelection.values()]).toEqual([tupletGroup]);
    });
});

describe("SelectionManager re-validation after undo/redo", { concurrent: false }, () => {
    /**
     * Builds an arrangement with one track of two measures, each holding a single event.
     *
     * @returns The arrangement, its track and the two measures.
     */
    const makeUndoFixture = (): {
        arrangement: ISbDmArrangement; track: ISbDmTrack; measure1: ISbDmTrackPiece;
        measure2: ISbDmTrackPiece; measure2Events: IMeasureEvent[];
    } => {
        const arrangement = makeArrangement([] as ISbDmTrack[]);

        const measure1 = {
            id: 11,
            type: SbDmEntityType.TrackPiece,
            number: 1,
            meter: { beats: 4, beatUnits: 4, stepResolution: 8, beatGroups: [8] },
            events: [{ start: { numerator: 0, denominator: 1 }, duration: { numerator: 1, denominator: 4 } }],
            subdivisions: [],
            noteEvents: [makeNote(1_001_001)],
        } as unknown as ISbDmTrackPiece;

        const measure2Events = [
            { start: { numerator: 0, denominator: 1 }, duration: { numerator: 1, denominator: 4 } },
        ];
        const measure2 = {
            id: 12,
            type: SbDmEntityType.TrackPiece,
            number: 2,
            meter: { beats: 4, beatUnits: 4, stepResolution: 8, beatGroups: [8] },
            events: measure2Events,
            subdivisions: [],
            noteEvents: [makeNote(1_002_001)],
        } as unknown as ISbDmTrackPiece;

        const track = makeTrack([], arrangement);
        (track as Mutable<ISbDmTrack>).measures = [measure1, measure2];
        (measure1 as Mutable<ISbDmTrackPiece>).track = track;
        (measure2 as Mutable<ISbDmTrackPiece>).track = track;
        arrangement.tracks.push(track);

        return { arrangement, track, measure1, measure2, measure2Events };
    };

    it("keeps selections whose measure content survived an undo and drops the others", () => {
        const { arrangement, measure1, measure2, measure2Events } = makeUndoFixture();
        const manager = new SelectionManager({ arrangement } as unknown as ScoreBookDataModel);

        manager.selectNotes([
            {
                granularity: SelectionGranularity.Note,
                target: { granularity: SelectionGranularity.Note, measure: measure1, event: measure1.events[0] },
            },
            {
                granularity: SelectionGranularity.Note,
                target: { granularity: SelectionGranularity.Note, measure: measure2, event: measure2.events[0] },
            },
        ]);

        // Simulate an undo that removed the content of measure 2, so its selected cell no longer exists.
        measure2Events.splice(0, 1);

        void requisitions.execute("arrangementReverted", undefined);

        expect(manager.isCellSelected(measure1, { numerator: 0, denominator: 1 })).toBe(true);
        expect(manager.isCellSelected(measure2, { numerator: 0, denominator: 1 })).toBe(false);
    });

    it("restores the selection an undo reports", () => {
        const { arrangement, measure1, measure2 } = makeUndoFixture();
        const manager = new SelectionManager({ arrangement } as unknown as ScoreBookDataModel);
        const trackId = arrangement.tracks[0].id;

        manager.selectNotes([{
            granularity: SelectionGranularity.Note,
            target: { granularity: SelectionGranularity.Note, measure: measure1, event: measure1.events[0] },
        }]);

        // The undone edit was made with the second measure selected, so the cursor returns there.
        const reported = JSON.stringify([{
            granularity: SelectionGranularity.Note,
            bar: 2,
            trackId,
            start: { numerator: 0, denominator: 1 },
            end: { numerator: 1, denominator: 4 },
        }]);

        void requisitions.execute("arrangementReverted", reported);

        expect(manager.isCellSelected(measure1, { numerator: 0, denominator: 1 })).toBe(false);
        expect(manager.isCellSelected(measure2, { numerator: 0, denominator: 1 })).toBe(true);
    });
});

describe("SelectionManager cursor after undo/redo", { concurrent: false }, () => {
    let arrangement: ISbDmArrangement;
    let track: Mutable<ISbDmTrack>;
    let measure1: ISbDmTrackPiece;
    let measure2: ISbDmTrackPiece;
    let manager: SelectionManager;

    /**
     * Builds an arrangement with one track of two measures, each holding a single event, and a manager that works
     * in the staff view's insert mode — the only mode that keeps its selection in the cursor.
     *
     * @returns Nothing, the fixtures are stored in the describe's variables.
     */
    const openStaffInsertMode = async (): Promise<void> => {
        arrangement = makeArrangement([] as ISbDmTrack[]);
        measure1 = {
            id: 11,
            type: SbDmEntityType.TrackPiece,
            number: 1,
            meter: { beats: 4, beatUnits: 4, stepResolution: 8, beatGroups: [8] },
            events: [{ start: { numerator: 0, denominator: 1 }, duration: { numerator: 1, denominator: 4 } }],
            subdivisions: [],
            noteEvents: [makeNote(1_001_001)],
        } as unknown as ISbDmTrackPiece;
        measure2 = {
            id: 12,
            type: SbDmEntityType.TrackPiece,
            number: 2,
            meter: { beats: 4, beatUnits: 4, stepResolution: 8, beatGroups: [8] },
            events: [{ start: { numerator: 0, denominator: 1 }, duration: { numerator: 1, denominator: 4 } }],
            subdivisions: [],
            noteEvents: [makeNote(1_002_001)],
        } as unknown as ISbDmTrackPiece;

        const built = makeTrack([], arrangement);
        track = built;
        track.measures = [measure1, measure2];
        (measure1 as Mutable<ISbDmTrackPiece>).track = built;
        (measure2 as Mutable<ISbDmTrackPiece>).track = built;
        arrangement.tracks.push(built);

        manager = new SelectionManager({ arrangement } as unknown as ScoreBookDataModel);
        await requisitions.execute("editModeChanged", true);
        await requisitions.execute("trackViewModeToggled", TrackViewMode.Staff);
    };

    /**
     * Places the cursor on the first event of a measure, the way a click does in the staff view.
     *
     * @param measure The measure whose first event the cursor takes.
     */
    const placeCursor = (measure: ISbDmTrackPiece): void => {
        manager.registerHitTester({
            hitTest: () => {
                return [{
                    granularity: SelectionGranularity.Note,
                    target: { granularity: SelectionGranularity.Note, measure, event: measure.events[0] },
                    rect: rectOf(0, 0, 0, 0),
                }];
            },
        });

        manager.endSelection(clickRect(), true);
    };

    it("stores the cursor with the selection state and restores it onto the reverted objects", async () => {
        await openStaffInsertMode();
        placeCursor(measure1);

        expect(manager.currentCursor).toBeDefined();
        expect(manager.currentSelection.size).toBe(0);

        const state = manager.serialisedSelection!;
        expect(JSON.parse(state)).toMatchObject({
            entries: [],
            cursor: { granularity: SelectionGranularity.Note, bar: 1, start: { numerator: 0, denominator: 1 } },
        });

        // An undo replaces the model objects: the same score is rebuilt from the snapshot.
        const reverted1 = {
            ...measure1,
            track,
            events: measure1.events.map((event) => {
                return { ...event };
            }),
        } as unknown as ISbDmTrackPiece;
        track.measures = [reverted1, measure2];

        await requisitions.execute("arrangementReverted", state);

        const cursor = manager.currentCursor as { target: { measure: ISbDmTrackPiece; }; };
        expect(cursor).toBeDefined();
        expect(cursor.target.measure).toBe(reverted1);
        expect(manager.currentSelection.size).toBe(0);

        manager.dispose();
    });

    it("leaves the cursor in place when the reverted state records none", async () => {
        await openStaffInsertMode();
        placeCursor(measure2);

        await requisitions.execute("arrangementReverted", undefined);

        const cursor = manager.currentCursor as { target: { measure: ISbDmTrackPiece; }; };
        expect(cursor).toBeDefined();
        expect(cursor.target.measure).toBe(measure2);

        manager.dispose();
    });

    it("drops a cursor whose note the revert removed and asks the popup to close", async () => {
        await openStaffInsertMode();
        placeCursor(measure1);

        const state = manager.serialisedSelection!;
        const closeRequests: boolean[] = [];
        const spy = (): Promise<boolean> => {
            closeRequests.push(true);

            return Promise.resolve(true);
        };

        requisitions.register("selectionEditPopupCloseRequested", spy);

        const emptied = { ...measure1, track, events: [], noteEvents: [] } as unknown as ISbDmTrackPiece;
        track.measures = [emptied, measure2];

        await requisitions.execute("arrangementReverted", state);

        requisitions.unregister("selectionEditPopupCloseRequested", spy);

        expect(manager.currentCursor).toBeUndefined();
        expect(closeRequests.length).toBeGreaterThan(0);

        manager.dispose();
    });

    it("brings the measure the cursor moves into into view", async () => {
        await openStaffInsertMode();

        const requests: IMeasureVisibilityRequest[] = [];
        const spy = (request: IMeasureVisibilityRequest): Promise<boolean> => {
            requests.push(request);

            return Promise.resolve(true);
        };

        requisitions.register("measureVisibilityRequested", spy);
        placeCursor(measure2);
        requisitions.unregister("measureVisibilityRequested", spy);

        expect(requests).toEqual([{
            bar: 2, trackId: track.id, position: { numerator: 0, denominator: 1 },
        }]);

        manager.dispose();
    });

    it("brings the restored cursor's measure into view after a revert", async () => {
        await openStaffInsertMode();
        placeCursor(measure1);

        const state = manager.serialisedSelection!;
        const requests: IMeasureVisibilityRequest[] = [];
        const spy = (request: IMeasureVisibilityRequest): Promise<boolean> => {
            requests.push(request);

            return Promise.resolve(true);
        };

        requisitions.register("measureVisibilityRequested", spy);
        await requisitions.execute("arrangementReverted", state);
        requisitions.unregister("measureVisibilityRequested", spy);

        // The revert states the request twice — once while re-resolving, once for the restored state — which the
        // viewer answers with the same no-op scroll.
        expect(requests).toContainEqual({
            bar: 1, trackId: track.id, position: { numerator: 0, denominator: 1 },
        });

        manager.dispose();
    });
});
