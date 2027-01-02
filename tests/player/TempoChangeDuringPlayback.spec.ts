/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { describe, expect, it, vi } from "vitest";

// A run that does not isolate its files shares one module graph between them, so the graph starts clean here.
vi.hoisted(() => {
    vi.resetModules();
});

import { MetronomeSound } from "../../src/core/MetronomeSound.js";
import type { ISbDmInstrument } from "../../src/core/ScoreBookDataModel.js";
import { ScoreBookDataModel } from "../../src/core/ScoreBookDataModel.js";
import type { IAudioData, Mutable } from "../../src/core/types/general.js";
import { ArrangementPlayer, PlayerPlayState } from "../../src/player/ArrangementPlayer.js";
import { requisitions } from "../../src/supplement/Requisitions.js";
import { createInstrument } from "../unit-test-helpers.js";

interface ITrackedSource {
    startTime: number;
    stopCalled: boolean;
    disconnected: boolean;
}

interface ITrackedOscillator {
    startTime: number;
    disconnected: boolean;
}

const createTrackingAudioContext = (getNow: () => number): {
    context: BaseAudioContext;
    sources: ITrackedSource[];
    oscillators: ITrackedOscillator[];
} => {
    const sources: ITrackedSource[] = [];
    const oscillators: ITrackedOscillator[] = [];
    const context = {
        get currentTime() {
            return getNow();
        },
        destination: {} as AudioNode,
        createBufferSource: () => {
            const tracked: ITrackedSource = { startTime: -1, stopCalled: false, disconnected: false };
            sources.push(tracked);

            return {
                buffer: null,
                connect: vi.fn(),
                disconnect: vi.fn(() => {
                    tracked.disconnected = true;
                }),
                start: vi.fn((time: number) => {
                    tracked.startTime = time;
                }),
                stop: vi.fn(() => {
                    tracked.stopCalled = true;
                }),
                addEventListener: vi.fn(),
            };
        },
        createOscillator: () => {
            const tracked: ITrackedOscillator = { startTime: -1, disconnected: false };
            oscillators.push(tracked);

            return {
                type: "square",
                frequency: {
                    value: 0,
                    setValueAtTime: vi.fn(),
                    exponentialRampToValueAtTime: vi.fn(),
                },
                connect: vi.fn(),
                disconnect: vi.fn(() => {
                    tracked.disconnected = true;
                }),
                start: vi.fn((time: number) => {
                    tracked.startTime = time;
                }),
                stop: vi.fn(),
                addEventListener: vi.fn(),
            };
        },
        createGain: () => {
            return {
                gain: {
                    value: 0,
                    setTargetAtTime: vi.fn(),
                    setValueAtTime: vi.fn(),
                    linearRampToValueAtTime: vi.fn(),
                    exponentialRampToValueAtTime: vi.fn(),
                },
                connect: vi.fn(),
                disconnect: vi.fn(),
            };
        },
    };

    return { context: context as unknown as BaseAudioContext, sources, oscillators };
};

const createDataModel = (instrument = createInstrument("0", 0)): ScoreBookDataModel => {
    const dataModel = new ScoreBookDataModel();
    dataModel.startNewArrangement([instrument], {
        tempo: 120,
        timeSignature: "4/4",
        pulse: "2/8",
        length: 4,
    });

    return dataModel;
};

const createPlayer = (dataModel: ScoreBookDataModel, getNow: () => number): {
    player: ArrangementPlayer;
    sources: ITrackedSource[];
    oscillators: ITrackedOscillator[];
} => {
    const { context, sources, oscillators } = createTrackingAudioContext(getNow);
    const player = new ArrangementPlayer(dataModel);
    (player as unknown as { audioContext: BaseAudioContext }).audioContext = context;

    return { player, sources, oscillators };
};

const createInstrumentWithNoteStyle = (): ISbDmInstrument => {
    const instrument = createInstrument("0", 0);
    (instrument as Mutable<ISbDmInstrument>).noteStyles["1"] = {
        id: "1",
        audioBuffer: {} as AudioBuffer,
    } as IAudioData;

    return instrument;
};

describe("Tempo changes during playback", { concurrent: false }, () => {
    it("keeps the score position when the tempo changes during playback", async () => {
        const dataModel = createDataModel();
        let audioNow = 10;
        const { player } = createPlayer(dataModel, () => {
            return audioNow;
        });

        try {
            await player.play();
            expect(player.state).toBe(PlayerPlayState.Playing);

            audioNow = 13;
            const progressBefore = player.convertToLoopProgress(player.currentTime);

            dataModel.arrangement!.timeParams.tempo = 240;

            expect(player.currentTime).toBeCloseTo(1.5, 5);
            expect(player.convertToLoopProgress(player.currentTime)).toBeCloseTo(progressBefore, 5);

            audioNow = 14;
            expect(player.currentTime).toBeCloseTo(2.5, 5);
        } finally {
            player.stop();
            player.dispose();
        }
    });

    it("keeps the loop progress when the tempo changes while looping", async () => {
        const dataModel = createDataModel();
        dataModel.arrangement!.loop = true;
        let audioNow = 10;
        const { player } = createPlayer(dataModel, () => {
            return audioNow;
        });

        try {
            await player.play();
            audioNow = 13;
            const progressBefore = player.convertToLoopProgress(player.currentTime);

            dataModel.arrangement!.timeParams.tempo = 240;

            expect(player.convertToLoopProgress(player.currentTime)).toBeCloseTo(progressBefore, 5);
        } finally {
            player.stop();
            player.dispose();
        }
    });

    it("cancels future events and schedules their replacements right away", async () => {
        const dataModel = createDataModel(createInstrumentWithNoteStyle());
        const track = dataModel.arrangement!.tracks[0];
        dataModel.setNoteAt(track.id, 1, { numerator: 0, denominator: 1 }, { numerator: 1, denominator: 16 }, "1");
        dataModel.setNoteAt(track.id, 1, { numerator: 1, denominator: 16 }, { numerator: 1, denominator: 16 }, "1");

        let audioNow = 10;
        const { player, sources } = createPlayer(dataModel, () => {
            return audioNow;
        });

        try {
            await player.play();
            expect(sources.map((source) => {
                return source.startTime;
            })).toEqual([10, 10.125]);

            audioNow = 10.05;
            dataModel.arrangement!.timeParams.tempo = 240;

            expect(sources).toHaveLength(3);
            expect(sources[1].stopCalled).toBe(true);
            expect(sources[1].disconnected).toBe(true);
            expect(sources[2].startTime).toBeCloseTo(10.0875, 5);
            expect(sources[2].startTime).toBeGreaterThanOrEqual(audioNow);
        } finally {
            player.stop();
            player.dispose();
        }
    });

    it("keeps events that start while the event caches are rebuilt", async () => {
        const dataModel = createDataModel(createInstrumentWithNoteStyle());
        const track = dataModel.arrangement!.tracks[0];
        dataModel.setNoteAt(track.id, 1, { numerator: 0, denominator: 1 }, { numerator: 1, denominator: 16 }, "1");
        dataModel.setNoteAt(track.id, 1, { numerator: 1, denominator: 16 }, { numerator: 1, denominator: 16 }, "1");

        let audioNow = 10;
        const { player, sources } = createPlayer(dataModel, () => {
            return audioNow;
        });
        const onPlaybackOrderChanged = (): Promise<boolean> => {
            audioNow += 0.02;

            return Promise.resolve(false);
        };

        try {
            await player.play();
            requisitions.register("playbackOrderChanged", onPlaybackOrderChanged);

            audioNow = 10.12;
            dataModel.arrangement!.timeParams.tempo = 240;

            expect(sources).toHaveLength(2);
            expect(sources[1].startTime).toBe(10.125);
            expect(sources[1].stopCalled).toBe(false);
        } finally {
            requisitions.unregister("playbackOrderChanged", onPlaybackOrderChanged);
            player.stop();
            player.dispose();
        }
    });

    it("keeps the musical position when the tempo changes while stopped", async () => {
        const dataModel = createDataModel();
        let audioNow = 10;
        const { player } = createPlayer(dataModel, () => {
            return audioNow;
        });

        try {
            await player.play();
            audioNow = 13;
            player.stop();

            dataModel.arrangement!.timeParams.tempo = 240;

            audioNow = 20;
            await player.play();
            expect(player.currentTime).toBeCloseTo(1.5, 5);
        } finally {
            player.stop();
            player.dispose();
        }
    });

    it("does not restart a metronome click at the carried-over position", async () => {
        const dataModel = createDataModel();
        dataModel.arrangement!.useMetronome = true;
        dataModel.arrangement!.metronomeSound = MetronomeSound.Beep;
        const audioNow = 10;
        const { player, oscillators } = createPlayer(dataModel, () => {
            return audioNow;
        });

        try {
            await player.play();
            expect(oscillators.map((oscillator) => {
                return oscillator.startTime;
            })).toEqual([10]);

            dataModel.arrangement!.timeParams.tempo = 60;

            expect(oscillators).toHaveLength(1);
            expect(oscillators[0].disconnected).toBe(false);
        } finally {
            player.stop();
            player.dispose();
        }
    });
});
