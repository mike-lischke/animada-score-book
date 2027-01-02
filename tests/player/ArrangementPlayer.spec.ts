/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { afterAll, describe, expect, it, vi } from "vitest";
import { Damping } from "../../src/core/ScoreBookDataModel.js";
import { instrumentIdOf } from "../instrument-ids.js";

import type { IAudioData, Mutable } from "../../src/core/types/general.js";
import type { Event as PlaybackEvent, IInterval, IMetronomeEvent } from "../../src/player/types.js";

// A run that does not isolate its files shares one module graph between them. An earlier file may therefore already
// have loaded the real collaborators, which the mocks below could not replace any more, so the graph starts clean.
vi.hoisted(() => {
    vi.resetModules();
});

class TestScoreBookDataModel extends ScoreBookDataModel {
    private readonly testArrangement: ISbDmArrangement;

    public constructor(arrangement: ISbDmArrangement) {
        super();
        this.testArrangement = arrangement;
    }

    public override get arrangement(): ISbDmArrangement {
        return this.testArrangement;
    }
}

// Mock TimeCoordinator used by ArrangementPlayer
vi.mock("../../src/player/TimeCoordinator.js", () => {
    class MockTimeCoordinator {
        public realTimeLength: RealTime;

        public performedBars = 1;

        public constructor() {
            this.realTimeLength = 1;
        }

        public convertToLoopProgress(realTime: RealTime): number {
            return (realTime % this.realTimeLength) / this.realTimeLength;
        }

        public recomputeMetrics(): void {
            // No-op for mock.
        }

        public reset(): void {
            return;
        }

        public setPerformedBars(count: number): void {
            this.performedBars = count;
            this.realTimeLength = count;
        }

        public get metrics() {
            return {
                realTimeLength: this.realTimeLength,
                secondsPerBar: 1,
                bars: 1,
                performedBars: this.performedBars,
                beatsPerBar: 4,
                beatUnit: 4,
                pulsesPerBar: 4,
            };
        }
    }

    return { TimeCoordinator: MockTimeCoordinator };
});

// Mock TrackPlayer used inside ArrangementPlayer
vi.mock("../../src/player/TrackPlayer.js", () => {
    class MockTrackPlayer {
        public stopped = false;
        public constructor(public track: ISbDmTrack, _tc: TimeCoordinator) { }

        public getEvents(interval: IInterval) {
            const events = [] as Array<{ realTime: RealTime; } & (Record<string, unknown>)>;
            const t = interval.start;
            let firstEvent: ISbDmNoteEvent | undefined;
            for (const event of this.track.notes) {
                firstEvent = event;
                break;
            }

            if (firstEvent) {
                events.push({ realTime: t, audioBuffer: {}, event: firstEvent });
            }

            return events;
        }

        public onStop(): void {
            this.stopped = true;
        }

        public dispose(): void {
            return;
        }
    }

    return { TrackPlayer: MockTrackPlayer };
});

// Build simple track/arrangement factories
const makeMeasure = (track: ISbDmTrack): ISbDmTrackPiece => {
    return {
        type: SbDmEntityType.TrackPiece,
        id: getNewId(),
        track,
        number: 1,
        meter: { beats: 4, beatUnits: 4 },
        events: [],
        subdivisions: [],
        noteEvents: [],
    };
};

const makeNote = (track: ISbDmTrack, noteStyle?: IAudioData): ISbDmNoteEvent => {
    const measure = makeMeasure(track);

    return {
        type: SbDmEntityType.NoteEvent,
        id: getNewId(),
        measure,
        start: { numerator: 0, denominator: 16 },
        duration: { numerator: 1, denominator: 16 },
        track,
        audioData: noteStyle,
    };
};

const makeArrangement = (trackCount: number): ISbDmArrangement => {
    const timeParams: ISbDmTimeParams = {
        timeSignature: "4/4",
        tempo: 120,
        length: 1,
        pulse: "2/8",
    };

    const tracks: Array<Mutable<ISbDmTrack>> = [];
    for (let i = 0; i < trackCount; i++) {
        const instrument: ISbDmInstrument = {
            type: SbDmEntityType.Instrument,
            id: instrumentIdOf(`inst${i}`),
            state: {
                initialized: true,
                isLeaf: true,
                expanded: false,
                expandedOnce: false,
            },
            range: [21, 108],
            typeId: `inst${i}`,
            displayOrder: i + 1,
            displayName: `Inst ${i}`,
            image: {
                type: SbDmEntityType.InstrumentImage,
                id: i,
                filePath: `path/to/image${i}.png`,
            },
            color: "blue",
            noteStyles: {},
        };

        const notes: ISbDmNoteEvent[] = [];
        const track: ISbDmTrack = {
            type: SbDmEntityType.Track,
            id: i + 1,
            name: `Track ${i + 1}`,
            volume: 1,
            effectiveVolume: 1,
            arrangement: undefined as unknown as ISbDmArrangement,
            instrument,
            measures: [],
            getNoteAt: () => {
                return undefined;
            },
            get notes() {
                return (function* () {
                    for (const note of notes) {
                        yield note;
                    }
                })();
            },
            clear: vi.fn(),
        };

        const noteStyle: IAudioData = {
            id: "x",
            instrument: instrument,
            audioBuffer: {} as AudioBuffer,
            sampleProfile: { builtInDamping: Damping.Open, builtInAccent: false, ghost: false }
        } as IAudioData;

        const sourceNote = makeNote(track, noteStyle);
        notes.push(sourceNote);
        const measure = makeMeasure(track);
        measure.events.push({
            start: { numerator: 0, denominator: 1 },
            duration: { numerator: 1, denominator: 1 },
            noteStyleId: sourceNote.audioData?.id,
        });
        measure.noteEvents.push({
            type: SbDmEntityType.NoteEvent,
            id: sourceNote.id,
            measure,
            start: { numerator: 0, denominator: 1 },
            duration: { numerator: 1, denominator: 1 },
            track: track,
            audioData: sourceNote.audioData,
        });
        track.measures.push(measure);
        tracks.push(track);
    }

    const arrangement: ISbDmArrangement = {
        type: SbDmEntityType.Arrangement,
        id: 1,
        title: "Test",
        timeParams,
        tracks,
        toSnapshot: vi.fn(() => {
            return { version: 2, title: "Test", timeParams, tracks: [] };
        }),
        addTrack: vi.fn(),
        removeTrack: vi.fn(),
        duplicateTrack: vi.fn(),
        insertBars: vi.fn(),
        deleteBar: vi.fn(),
        clearBar: vi.fn(),
        duplicateBar: vi.fn(),
        applyArrangementSnapshot: vi.fn(),
        mainVolume: 1,
        loop: false,
        useMetronome: false,
        metronomeSound: MetronomeSound.Beep,
        metronomeVolume: 100,
        countIn: false,
    };

    tracks.forEach((t) => {
        t.arrangement = arrangement;
    });

    return arrangement;
};

// Import after mocks
import { MetronomeSound } from "../../src/core/MetronomeSound.js";
import {
    SbDmEntityType, ScoreBookDataModel, type ISbDmArrangement, type ISbDmInstrument, type ISbDmNoteEvent,
    type ISbDmTimeParams, type ISbDmTrack, type ISbDmTrackPiece, type RealTime
} from "../../src/core/ScoreBookDataModel.js";
import { getNewId } from "../../src/core/utils.js";
import { ArrangementPlayer, PlayerPlayState } from "../../src/player/ArrangementPlayer.js";
import type { TimeCoordinator } from "../../src/player/TimeCoordinator.js";
import type { TrackPlayer } from "../../src/player/TrackPlayer.js";
import { requisitions } from "../../src/supplement/Requisitions.js";

/**
 * @returns A minimal audio context, so a player can start scheduling without Web Audio.
 */
const makeAudioContext = (): BaseAudioContext => {
    return {
        currentTime: 0,
        destination: {},
        createBufferSource: () => {
            return { start: vi.fn(), connect: vi.fn(), addEventListener: vi.fn() };
        },
        createGain: () => {
            return { gain: { value: 1, setTargetAtTime: vi.fn() }, connect: vi.fn() };
        },
    } as unknown as BaseAudioContext;
};

describe("ArrangementPlayer", { concurrent: false }, () => {
    it("creates track players", () => {
        const arrangement = makeArrangement(2);
        const dm = new TestScoreBookDataModel(arrangement);
        const player = new ArrangementPlayer(dm);
        expect(player.trackPlayers.size).toBe(2);
    });

    it("updates track player set when arrangement tracks change", () => {
        const arrangement = makeArrangement(1);
        const dm = new TestScoreBookDataModel(arrangement);
        const player = new ArrangementPlayer(dm);
        expect(player.trackPlayers.size).toBe(1);

        // Add a new track and publish arrangement
        const currentInstrument = arrangement.tracks[0].instrument;
        const newTrack: ISbDmTrack = {
            type: SbDmEntityType.Track,
            id: 99,
            name: "New Track",
            volume: 1,
            effectiveVolume: 1,
            arrangement,
            instrument: currentInstrument,
            measures: arrangement.tracks[0].measures,
            getNoteAt: () => {
                return undefined;
            },
            get notes() {
                return (function* () {
                    yield* [];
                })();
            },
            clear: vi.fn(),
        };
        arrangement.tracks.push(newTrack);
        void requisitions.execute("arrangementMutated", undefined);

        expect(player.trackPlayers.size).toBe(2);
    });

    it("aggregates events within the requested interval", () => {
        const arrangement = makeArrangement(1);
        const dm = new TestScoreBookDataModel(arrangement);
        const player = new ArrangementPlayer(dm);

        // Query a small direct interval.
        // @ts-expect-error Accessing internal for test purposes
        const events = player.getEvents({ start: 0, end: 0.2 });
        expect(events.length).toBeGreaterThan(0);
        // Ensure sorted order
        for (let i = 1; i < events.length; i++) {
            expect(events[i - 1].realTime).toBeLessThanOrEqual(events[i].realTime);
        }
    });

    it("onStop forwards to track players", () => {
        const arrangement = makeArrangement(2);
        const dm = new TestScoreBookDataModel(arrangement);
        const player = new ArrangementPlayer(dm);

        player.onStop();

        const tps = Array.from(player.trackPlayers.values()) as Array<TrackPlayer & { stopped: boolean; }>;
        tps.forEach((tp) => {
            expect(tp.stopped).toBe(true);
        });
    });

    it("clamps loop progress at interval end during non-loop playback", () => {
        const arrangement = makeArrangement(1);
        arrangement.loop = false;
        const dm = new TestScoreBookDataModel(arrangement);
        const player = new ArrangementPlayer(dm);

        // @ts-expect-error Accessing internal for test purposes
        player.endOffset = 1;

        // Without clamping, this would wrap to 0.02 for a loop length of 1.
        const progress = player.convertToLoopProgress(1.02);
        expect(progress).toBeGreaterThan(0.99);
        expect(progress).toBeLessThan(1);
    });

    it.each([0, 3])("loops the focused bar at %s without playing the following bar", async (start) => {
        vi.useFakeTimers();
        vi.setSystemTime(0);
        const arrangement = makeArrangement(1);
        arrangement.loop = true;
        arrangement.timeParams.length = 5;
        const player = new ArrangementPlayer(new TestScoreBookDataModel(arrangement));
        const startTimes: number[] = [];
        const fadeOut = vi.fn();
        const scheduler = player as unknown as {
            audioContext: BaseAudioContext;
            getEvents: (interval: IInterval) => PlaybackEvent[];
        };
        scheduler.audioContext = {
            get currentTime() {
                return 10 + (Date.now() / 1000);
            },
            destination: {},
            createBufferSource: () => {
                return {
                    start: (time: number) => {
                        startTimes.push(time);
                    },
                    connect: vi.fn(),
                    addEventListener: vi.fn(),
                };
            },
            createGain: () => {
                return { gain: { value: 1, setTargetAtTime: fadeOut }, connect: vi.fn() };
            },
        } as unknown as BaseAudioContext;
        const note = arrangement.tracks[0].measures[0].noteEvents[0];

        // A focused bar opens the performance, so its events sound within the first second.
        const events: PlaybackEvent[] = [
            { kind: "audio", realTime: 0, event: note, audioBuffer: {} as AudioBuffer, dynamicsFactor: 1 },
            { kind: "audio", realTime: 0.95, event: note, audioBuffer: {} as AudioBuffer, dynamicsFactor: 1 },
            { kind: "audio", realTime: 1, event: note, audioBuffer: {} as AudioBuffer, dynamicsFactor: 1 },
        ];
        const getEvents = vi.spyOn(scheduler, "getEvents").mockImplementation((interval) => {
            return events.filter(({ realTime }) => {
                return realTime >= interval.start && realTime < interval.end;
            });
        });

        try {
            await requisitions.execute("playFocusChanged", [start + 1]);
            await player.play();
            await vi.advanceTimersByTimeAsync(875);

            expect(startTimes).toEqual([10, 10.95, 11]);
            expect(fadeOut).not.toHaveBeenCalled();
            expect(player.currentTime).toBeCloseTo(0.875);
            expect(player.state).toBe(PlayerPlayState.Playing);

            await vi.advanceTimersByTimeAsync(125);

            expect(player.currentTime).toBeCloseTo(0);
            expect(fadeOut).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(1000);

            expect(startTimes).toEqual([10, 10.95, 11, 11.95, 12]);
            expect(player.currentTime).toBeCloseTo(0);
            expect(fadeOut).not.toHaveBeenCalled();
            for (const [interval] of getEvents.mock.calls) {
                expect(interval.start).toBeGreaterThanOrEqual(0);
                expect(interval.end).toBeLessThanOrEqual(1);
            }

            player.stop();
            await requisitions.execute("playFocusChanged", undefined);
            getEvents.mockClear();
            await player.play();

            expect(player.currentTime).toBe(0);
            expect(getEvents).toHaveBeenCalledWith({ start: 0, end: 0.25 });

            await vi.advanceTimersByTimeAsync(1125);

            expect(player.currentTime).toBeCloseTo(1.125);
            expect(getEvents.mock.calls.some(([interval]) => {
                return interval.end > 1;
            })).toBe(true);
        } finally {
            player.stop();
            player.dispose();
            vi.useRealTimers();
        }
    });

    it("performs the span the focused bars cover", async () => {
        vi.useFakeTimers();
        const arrangement = makeArrangement(1);
        arrangement.timeParams.length = 5;
        const player = new ArrangementPlayer(new TestScoreBookDataModel(arrangement));
        const scheduler = player as unknown as { audioContext: BaseAudioContext; };
        scheduler.audioContext = makeAudioContext();

        try {
            // Marking the first and the last bar plays the bars between them.
            await requisitions.execute("playFocusChanged", [2, 4]);
            await player.play();
            expect(player.playOrder).toEqual([2, 3, 4]);

            // Stopping drops the focus, so the next performance runs the whole score again.
            player.stop();
            expect(player.playOrder).toEqual([1, 2, 3, 4, 5]);
        } finally {
            player.stop();
            player.dispose();
            await requisitions.execute("playFocusChanged", undefined);
            vi.useRealTimers();
        }
    });

    it("performs the whole score when the focused bars are gone", async () => {
        vi.useFakeTimers();
        const arrangement = makeArrangement(1);
        arrangement.timeParams.length = 5;
        const player = new ArrangementPlayer(new TestScoreBookDataModel(arrangement));
        const scheduler = player as unknown as { audioContext: BaseAudioContext; };
        scheduler.audioContext = makeAudioContext();

        try {
            await requisitions.execute("playFocusChanged", [9]);
            await player.play();

            expect(player.playOrder).toEqual([1, 2, 3, 4, 5]);
        } finally {
            player.stop();
            player.dispose();
            await requisitions.execute("playFocusChanged", undefined);
            vi.useRealTimers();
        }
    });

    it("waits for the audio clock to reach the end before stopping non-loop playback", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(0);
        const player = new ArrangementPlayer(new TestScoreBookDataModel(makeArrangement(1)));
        const scheduler = player as unknown as {
            audioContext: BaseAudioContext;
            getEvents: (interval: IInterval) => PlaybackEvent[];
        };
        scheduler.audioContext = {
            get currentTime() {
                return 10 + (Date.now() / 1000);
            },
        } as unknown as BaseAudioContext;
        vi.spyOn(scheduler, "getEvents").mockReturnValue([]);

        try {
            await player.play();
            await vi.advanceTimersByTimeAsync(875);

            expect(player.state).toBe(PlayerPlayState.Playing);
            expect(player.currentTime).toBeCloseTo(0.875);

            await vi.advanceTimersByTimeAsync(125);

            expect(player.state).toBe(PlayerPlayState.Stopped);
        } finally {
            player.stop();
            player.dispose();
            vi.useRealTimers();
        }
    });

    it("resumes from the stopped position on the next play", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(0);
        const player = new ArrangementPlayer(new TestScoreBookDataModel(makeArrangement(1)));
        const scheduler = player as unknown as {
            audioContext: BaseAudioContext;
            getEvents: (interval: IInterval) => PlaybackEvent[];
        };
        scheduler.audioContext = {
            get currentTime() {
                return 10 + (Date.now() / 1000);
            },
            destination: {},
            createBufferSource: () => {
                return {
                    start: vi.fn(),
                    connect: vi.fn(),
                    disconnect: vi.fn(),
                    stop: vi.fn(),
                    addEventListener: vi.fn(),
                };
            },
            createGain: () => {
                return {
                    gain: { value: 1, setTargetAtTime: vi.fn() },
                    connect: vi.fn(),
                    disconnect: vi.fn(),
                };
            },
        } as unknown as BaseAudioContext;
        const getEvents = vi.spyOn(scheduler, "getEvents").mockReturnValue([]);

        try {
            await player.play();
            await vi.advanceTimersByTimeAsync(500);
            expect(player.currentTime).toBeCloseTo(0.5);

            player.stop();
            expect(player.state).toBe(PlayerPlayState.Stopped);
            getEvents.mockClear();

            await player.play();
            expect(player.currentTime).toBeCloseTo(0.5);
            expect(getEvents).toHaveBeenCalledWith({ start: 0.5, end: 0.75 });

            await vi.advanceTimersByTimeAsync(250);
            expect(player.currentTime).toBeCloseTo(0.75);
        } finally {
            player.stop();
            player.dispose();
            vi.useRealTimers();
        }
    });

    it("plays a count-in only when starting from the beginning", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(0);
        const arrangement = makeArrangement(1);
        arrangement.countIn = true;
        const player = new ArrangementPlayer(new TestScoreBookDataModel(arrangement));
        const scheduler = player as unknown as {
            audioContext: BaseAudioContext;
            getEvents: (interval: IInterval) => PlaybackEvent[];
            countIn: () => Promise<void>;
        };
        scheduler.audioContext = {
            get currentTime() {
                return 10 + (Date.now() / 1000);
            },
            destination: {},
            createBufferSource: () => {
                return {
                    start: vi.fn(),
                    connect: vi.fn(),
                    disconnect: vi.fn(),
                    stop: vi.fn(),
                    addEventListener: vi.fn(),
                };
            },
            createGain: () => {
                return {
                    gain: { value: 1, setTargetAtTime: vi.fn() },
                    connect: vi.fn(),
                    disconnect: vi.fn(),
                };
            },
        } as unknown as BaseAudioContext;
        vi.spyOn(scheduler, "getEvents").mockReturnValue([]);
        const countInSpy = vi.spyOn(scheduler, "countIn").mockResolvedValue();

        try {
            await player.play();
            expect(countInSpy).toHaveBeenCalledTimes(1);

            await vi.advanceTimersByTimeAsync(500);
            player.stop();
            countInSpy.mockClear();

            await player.play();
            expect(countInSpy).not.toHaveBeenCalled();
            expect(player.currentTime).toBeCloseTo(0.5);

            player.stop();
            player.rewind();
            countInSpy.mockClear();
            await player.play();
            expect(countInSpy).toHaveBeenCalledTimes(1);
        } finally {
            player.stop();
            player.dispose();
            vi.useRealTimers();
        }
    });

    it("announces a rewind while playback is stopped", () => {
        const player = new ArrangementPlayer(new TestScoreBookDataModel(makeArrangement(1)));
        const listener = vi.fn(() => {
            return Promise.resolve(true);
        });
        requisitions.register("playbackRewound", listener);

        try {
            player.rewind();
            expect(listener).toHaveBeenCalledTimes(1);
        } finally {
            requisitions.unregister("playbackRewound", listener);
            player.dispose();
        }
    });

    it("rewinds a stopped player to the start", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(0);
        const player = new ArrangementPlayer(new TestScoreBookDataModel(makeArrangement(1)));
        const scheduler = player as unknown as {
            audioContext: BaseAudioContext;
            getEvents: (interval: IInterval) => PlaybackEvent[];
        };
        scheduler.audioContext = {
            get currentTime() {
                return 10 + (Date.now() / 1000);
            },
            destination: {},
            createBufferSource: () => {
                return {
                    start: vi.fn(),
                    connect: vi.fn(),
                    disconnect: vi.fn(),
                    stop: vi.fn(),
                    addEventListener: vi.fn(),
                };
            },
            createGain: () => {
                return {
                    gain: { value: 1, setTargetAtTime: vi.fn() },
                    connect: vi.fn(),
                    disconnect: vi.fn(),
                };
            },
        } as unknown as BaseAudioContext;
        vi.spyOn(scheduler, "getEvents").mockReturnValue([]);

        try {
            await player.play();
            await vi.advanceTimersByTimeAsync(500);
            player.stop();

            player.rewind();
            await player.play();

            expect(player.currentTime).toBe(0);
        } finally {
            player.stop();
            player.dispose();
            vi.useRealTimers();
        }
    });

    it("rewinds running playback to the start", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(0);
        const player = new ArrangementPlayer(new TestScoreBookDataModel(makeArrangement(1)));
        const scheduler = player as unknown as {
            audioContext: BaseAudioContext;
            getEvents: (interval: IInterval) => PlaybackEvent[];
        };
        scheduler.audioContext = {
            get currentTime() {
                return 10 + (Date.now() / 1000);
            },
            destination: {},
            createBufferSource: () => {
                return {
                    start: vi.fn(),
                    connect: vi.fn(),
                    disconnect: vi.fn(),
                    stop: vi.fn(),
                    addEventListener: vi.fn(),
                };
            },
            createGain: () => {
                return {
                    gain: { value: 1, setTargetAtTime: vi.fn() },
                    connect: vi.fn(),
                    disconnect: vi.fn(),
                };
            },
        } as unknown as BaseAudioContext;
        vi.spyOn(scheduler, "getEvents").mockReturnValue([]);

        try {
            await player.play();
            await vi.advanceTimersByTimeAsync(500);
            expect(player.currentTime).toBeCloseTo(0.5);

            player.rewind();

            expect(player.state).toBe(PlayerPlayState.Playing);
            expect(player.currentTime).toBe(0);

            await vi.advanceTimersByTimeAsync(250);
            expect(player.currentTime).toBeCloseTo(0.25);
        } finally {
            player.stop();
            player.dispose();
            vi.useRealTimers();
        }
    });

    it("starts from the beginning after reaching the end", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(0);
        const player = new ArrangementPlayer(new TestScoreBookDataModel(makeArrangement(1)));
        const scheduler = player as unknown as {
            audioContext: BaseAudioContext;
            getEvents: (interval: IInterval) => PlaybackEvent[];
        };
        scheduler.audioContext = {
            get currentTime() {
                return 10 + (Date.now() / 1000);
            },
            destination: {},
        } as unknown as BaseAudioContext;
        vi.spyOn(scheduler, "getEvents").mockReturnValue([]);

        try {
            await player.play();
            await vi.advanceTimersByTimeAsync(1000);
            expect(player.state).toBe(PlayerPlayState.Stopped);

            await player.play();
            expect(player.currentTime).toBe(0);
        } finally {
            player.stop();
            player.dispose();
            vi.useRealTimers();
        }
    });

    it("resolves the order the repeat bar lines state and re-reads it when a track changes", () => {
        const arrangement = makeArrangement(1);
        arrangement.repeatBars = new Map([[1, { start: true, end: true }]]);
        const dm = new TestScoreBookDataModel(arrangement);
        const player = new ArrangementPlayer(dm);

        // The only bar carries both marks, so it is played twice and the performance is two bars long.
        expect(player.playOrder).toEqual([1, 1]);
        expect(player.scoreMetrics.performedBars).toBe(2);

        // A track edit carries the repeat marks with it, so the player re-reads the order it announces.
        arrangement.repeatBars = new Map();
        void requisitions.execute("trackChanged", 1);

        expect(player.playOrder).toEqual([1]);
        expect(player.scoreMetrics.performedBars).toBe(1);
    });

    it("scales metronome clicks with the metronome volume", () => {
        const arrangement = makeArrangement(1);
        arrangement.mainVolume = 80;
        arrangement.metronomeVolume = 50;
        const player = new ArrangementPlayer(new TestScoreBookDataModel(arrangement));
        const rampTargets: number[] = [];
        const scheduler = player as unknown as {
            audioContext: BaseAudioContext;
            scheduleMetronomeEvent: (event: IMetronomeEvent) => void;
        };
        scheduler.audioContext = {
            destination: {},
            createOscillator: () => {
                return {
                    type: "",
                    frequency: {
                        value: 0,
                        setValueAtTime: vi.fn(),
                        exponentialRampToValueAtTime: vi.fn(),
                    },
                    connect: vi.fn(),
                    disconnect: vi.fn(),
                    start: vi.fn(),
                    stop: vi.fn(),
                    addEventListener: vi.fn(),
                };
            },
            createGain: () => {
                return {
                    gain: {
                        setValueAtTime: vi.fn(),
                        linearRampToValueAtTime: (value: number) => {
                            rampTargets.push(value);
                        },
                        exponentialRampToValueAtTime: vi.fn(),
                    },
                    connect: vi.fn(),
                    disconnect: vi.fn(),
                };
            },
        } as unknown as BaseAudioContext;

        try {
            scheduler.scheduleMetronomeEvent({ kind: "metronome", realTime: 0, beatInBar: 0, isAccent: true });
            scheduler.scheduleMetronomeEvent({ kind: "metronome", realTime: 0.5, beatInBar: 1, isAccent: false });

            expect(rampTargets[0]).toBeCloseTo(0.4, 5);
            expect(rampTargets[1]).toBeCloseTo(0.28, 5);
        } finally {
            player.dispose();
        }
    });

    afterAll(() => {
        // Leave the real modules behind: the next file of this worker shares this module graph.
        vi.doUnmock("../../src/player/TimeCoordinator.js");
        vi.doUnmock("../../src/player/TrackPlayer.js");
        vi.resetModules();
    });
});
