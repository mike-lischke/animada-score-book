/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { describe, expect, it, vi } from "vitest";

import { MetronomeSound } from "../../src/core/MetronomeSound.js";
import { RangeArticulations } from "../../src/core/RangeArticulations.js";
import {
    Damping, SbDmEntityType, type ISbDmArrangement, type ISbDmInstrument, type ISbDmNoteEvent, type ISbDmTrack,
    type ISbDmTrackPiece, type RealTime
} from "../../src/core/ScoreBookDataModel.js";
import { instrumentIdOf } from "../instrument-ids.js";
import type { IAudioData, IFraction, ITimeParamsBase, Mutable } from "../../src/core/types/general.js";
import { RangeArticulationKind } from "../../src/core/types/general.js";
import type { TimeCoordinator } from "../../src/player/TimeCoordinator.js";
import { TrackPlayer } from "../../src/player/TrackPlayer.js";
import type { IAudioEvent } from "../../src/player/types.js";
import { requisitions } from "../../src/supplement/Requisitions.js";

/**
 * Minimal stub for the ITimeCoordinator used by TrackPlayer.
 *
 * @param realTimeLength The real time length of the arrangement.
 * @returns The stub coordinator.
 */
const makeTimeCoordinator = (realTimeLength: RealTime = 4): TimeCoordinator => {
    return {
        metrics: {
            realTimeLength,
            secondsPerBar: 1,
            secondsPerStep: 0.1,
            bars: 1,
            beatsPerBar: 4,
            stepsPerBar: 16,
            beatGroups: [2, 2, 2, 2, 2, 2, 2, 2],
            stepsPerPulse: 2,
            beatUnit: 4,
            pulsesPerBar: 8,
        },
        convertToLoopProgress: () => {
            return 0;
        },
        reset: vi.fn(),
    } as unknown as TimeCoordinator;
};

const makeNote = (
    track: ISbDmTrack,
    start: IFraction,
    noteStyle?: IAudioData,
): ISbDmNoteEvent => {
    const measure = {
        type: SbDmEntityType.TrackPiece,
        id: 1,
        track,
        number: 1,
        meter: { beats: 4, beatUnits: 4 },
        events: [],
        subdivisions: [],
        noteEvents: [],
    } as ISbDmTrackPiece;

    return {
        type: SbDmEntityType.NoteEvent,
        id: Math.floor(Math.random() * 100000),
        measure,
        start: { ...start },
        duration: { numerator: 1, denominator: 16 },
        track,
        audioData: noteStyle,
    };
};

const makeTrack = (opts?: {
    instrumentLoaded?: boolean;
    withPolyrhythmNote?: boolean;
}): ISbDmTrack & { testNotes: ISbDmNoteEvent[]; } => {
    const instrumentLoaded = opts?.instrumentLoaded ?? true;
    const timeParams: ITimeParamsBase = {
        timeSignature: "4/4",
        tempo: 120,
        length: 1,
        pulse: "2/8",
    };

    const arrangement: ISbDmArrangement = {
        id: 1,
        type: SbDmEntityType.Arrangement,
        title: "Test",
        timeParams,
        tracks: [] as ISbDmTrack[],
        mainVolume: 100,
        loop: false,
        useMetronome: false,
        metronomeSound: MetronomeSound.Beep,
        metronomeVolume: 100,
        countIn: false,
        toSnapshot: vi.fn(() => {
            return { version: 2, title: "Test", timeParams, tracks: [] };
        }),
        addTrack: vi.fn(() => {
            return track;
        }),
        removeTrack: vi.fn(),
        duplicateTrack: vi.fn(),
        insertBars: vi.fn(),
        deleteBar: vi.fn(),
        clearBar: vi.fn(),
        duplicateBar: vi.fn(),
        applyArrangementSnapshot: vi.fn(),
    };

    const track: Mutable<ISbDmTrack> & { testNotes: ISbDmNoteEvent[]; } = {
        type: SbDmEntityType.Track,
        id: 1,
        name: "Track 1",
        volume: 1,
        effectiveVolume: 1,
        arrangement,
        instrument: {
            type: SbDmEntityType.Instrument,
            id: instrumentIdOf("inst"),
            typeId: "inst",
            state: {
                initialized: instrumentLoaded,
                expanded: false,
                expandedOnce: false,
                isLeaf: true,
            },
            range: [0, 10],
            displayOrder: 1,
            displayName: "Test",
            image: {
                type: SbDmEntityType.InstrumentImage,
                id: 1,
                filePath: "",
            },
            color: "blue",
            noteStyles: {},
        },
        measures: [],
        getNoteAt: () => {
            return undefined;
        },
        get notes() {
            const ns = this.testNotes;

            return (function* () {
                yield* ns;
            })();
        },
        testNotes: [],
        clear: vi.fn(),
    };

    arrangement.tracks.push(track);

    // One simple audible note at bar 1, step 1
    const noteStyle: IAudioData = {
        id: "x",
        audioBuffer: {} as AudioBuffer,
        instrument: track.instrument,

        sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false }

    } as IAudioData;

    // The player resolves the measure events' style ids through the instrument, so the stub publishes the style.
    (track.instrument as Mutable<ISbDmInstrument>).noteStyles = { [noteStyle.id]: noteStyle };

    const note = makeNote(track, { numerator: 0, denominator: 1 }, noteStyle);
    track.testNotes.push(note);

    if (opts?.withPolyrhythmNote) {
        const polyNote = makeNote(track, { numerator: 1, denominator: 16 }, noteStyle);
        track.testNotes.push(polyNote);
    }

    const measureEvents: ISbDmNoteEvent[] = [];
    const measure: ISbDmTrackPiece = {
        type: SbDmEntityType.TrackPiece,
        id: 1,
        track,
        number: 1,
        meter: {
            beats: 4,
            beatUnits: 4,
        },
        events: track.testNotes.map((currentNote, index) => {
            return {
                start: { numerator: index, denominator: track.testNotes.length },
                duration: { numerator: 1, denominator: track.testNotes.length },
                noteStyleId: currentNote.audioData?.id,
            };
        }),
        subdivisions: [],
        noteEvents: measureEvents,
    };

    track.testNotes.forEach((currentNote, index) => {
        measureEvents.push({
            type: SbDmEntityType.NoteEvent,
            id: currentNote.id,
            measure,
            start: {
                numerator: index,
                denominator: track.testNotes.length,
            },
            duration: {
                numerator: 1,
                denominator: track.testNotes.length,
            },
            track,
            audioData: currentNote.audioData,
        });
    });

    track.measures = [measure];

    return track;
};

describe("TrackPlayer", () => {
    it("returns no events when instrument not loaded", () => {
        const track = makeTrack({ instrumentLoaded: false });
        const player = new TrackPlayer(track, makeTimeCoordinator());

        const events = player.getEvents({ start: 0, end: 1 });
        expect(events.length).toBe(0);
    });

    it("emits audio events for notes in interval", () => {
        const track = makeTrack({ instrumentLoaded: true });
        const player = new TrackPlayer(track, makeTimeCoordinator());

        const events = player.getEvents({ start: 0, end: 1 });

        // Expect at least one audio event for the first note.
        expect(events.some((e) => {
            return "audioBuffer" in e;
        })).toBe(true);

        // All events should be within the interval and ordered
        for (let i = 1; i < events.length; i++) {
            expect(events[i - 1].realTime).toBeLessThanOrEqual(events[i].realTime);
            expect(events[i].realTime).toBeGreaterThanOrEqual(0);
            expect(events[i].realTime).toBeLessThan(1);
        }
    });

    it("returns no events after dispose", () => {
        const track = makeTrack({ instrumentLoaded: true });
        const player = new TrackPlayer(track, makeTimeCoordinator());
        player.dispose();
        const events = player.getEvents({ start: 0, end: 1 });
        expect(events.length).toBe(0);
    });

    it("keeps note event ids stable across cache rebuilds", async () => {
        const track = makeTrack({ instrumentLoaded: true });
        const player = new TrackPlayer(track, makeTimeCoordinator());

        const idsBefore = track.measures[0].noteEvents.map((event) => {
            return event.id;
        });

        // Trigger a rebuild as it happens after any track edit.
        await requisitions.execute("trackChanged", track.id);

        const idsAfter = track.measures[0].noteEvents.map((event) => {
            return event.id;
        });

        expect(idsAfter).toEqual(idsBefore);

        player.dispose();
    });

    it("leaves a bar it has no measure for to the track that holds it", async () => {
        const track = makeTrack({ instrumentLoaded: true });
        const player = new TrackPlayer(track, makeTimeCoordinator());

        // An arrangement that grew a bar states an order covering it before every track holds the measure, so the
        // player has to skip it instead of reading notes from nothing.
        await expect(requisitions.execute("playbackOrderChanged", {
            arrangementId: track.arrangement.id, bars: [1, 2],
        })).resolves.toBe(true);

        const events = player.getEvents({ start: 0, end: 2 });
        expect(events.length).toBeGreaterThan(0);

        player.dispose();
    });

    it("resolves the dynamic level of a hairpin per note", () => {
        const track = makeTrack({ instrumentLoaded: true, withPolyrhythmNote: true });
        const arrangement = track.arrangement;
        arrangement.rangeArticulations = new RangeArticulations();
        arrangement.rangeArticulations.add({
            id: 5,
            trackId: track.id,
            kind: RangeArticulationKind.Crescendo,
            from: { bar: 1, start: { numerator: 0, denominator: 2 } },
            to: { bar: 1, start: { numerator: 1, denominator: 2 } },
        });

        const player = new TrackPlayer(track, makeTimeCoordinator());
        const audio = player.getEvents({ start: 0, end: 1 }).filter((event): event is IAudioEvent => {
            return event.kind === "audio";
        });

        expect(audio).toHaveLength(2);
        expect(audio[0].dynamicsFactor).toBeCloseTo(0.2);
        expect(audio[1].dynamicsFactor).toBeCloseTo(1);

        player.dispose();
    });
});
