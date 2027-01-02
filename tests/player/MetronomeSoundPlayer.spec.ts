/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { describe, expect, it, vi } from "vitest";

import { MetronomeSound } from "../../src/core/MetronomeSound.js";
import { MetronomeSoundPlayer } from "../../src/player/MetronomeSoundPlayer.js";

interface IRecordedOscillator {
    type: OscillatorType;
    frequency: {
        value: number;
        setValueAtTime: ReturnType<typeof vi.fn>;
        exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    addEventListener: ReturnType<typeof vi.fn>;
}

interface IRecordedGain {
    gain: {
        value: number;
        setValueAtTime: ReturnType<typeof vi.fn>;
        linearRampToValueAtTime: ReturnType<typeof vi.fn>;
        exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
}

interface IRecordedBuffer {
    length: number;
    sampleRate: number;
    numberOfChannels: number;
    getChannelData: (channel: number) => Float32Array;
}

interface IRecordedSource {
    buffer: IRecordedBuffer | null;
    start: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    addEventListener: ReturnType<typeof vi.fn>;
}

const createAudioContext = (): {
    context: BaseAudioContext;
    oscillators: IRecordedOscillator[];
    gains: IRecordedGain[];
    sources: IRecordedSource[];
} => {
    const oscillators: IRecordedOscillator[] = [];
    const gains: IRecordedGain[] = [];
    const sources: IRecordedSource[] = [];

    const context = {
        destination: {} as AudioNode,
        sampleRate: 48000,
        createBuffer: (numberOfChannels: number, length: number, sampleRate: number) => {
            const samples = new Float32Array(length);

            return {
                length,
                sampleRate,
                numberOfChannels,
                getChannelData: () => {
                    return samples;
                },
            };
        },
        createBufferSource: () => {
            const source: IRecordedSource = {
                buffer: null,
                start: vi.fn(),
                connect: vi.fn(),
                disconnect: vi.fn(),
                addEventListener: vi.fn(),
            };
            sources.push(source);

            return source;
        },
        createGain: () => {
            const gain: IRecordedGain = {
                gain: {
                    value: 0,
                    setValueAtTime: vi.fn(),
                    linearRampToValueAtTime: vi.fn(),
                    exponentialRampToValueAtTime: vi.fn(),
                },
                connect: vi.fn(),
                disconnect: vi.fn(),
            };
            gains.push(gain);

            return gain;
        },
        createOscillator: () => {
            const oscillator: IRecordedOscillator = {
                type: "sine",
                frequency: {
                    value: 0,
                    setValueAtTime: vi.fn(),
                    exponentialRampToValueAtTime: vi.fn(),
                },
                start: vi.fn(),
                stop: vi.fn(),
                connect: vi.fn(),
                disconnect: vi.fn(),
                addEventListener: vi.fn(),
            };
            oscillators.push(oscillator);

            return oscillator;
        },
    };

    return { context: context as unknown as BaseAudioContext, oscillators, gains, sources };
};

describe("MetronomeSoundPlayer", { concurrent: false }, () => {
    it("synthesizes the beep with the accent and weak pitches", () => {
        const { context, oscillators, gains } = createAudioContext();

        MetronomeSoundPlayer.schedule(context, context.destination, 3, MetronomeSound.Beep, true, 1);
        MetronomeSoundPlayer.schedule(context, context.destination, 4, MetronomeSound.Beep, false, 0.7);

        expect(oscillators[0].type).toBe("square");
        expect(oscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(2000, 3);
        expect(oscillators[1].frequency.setValueAtTime).toHaveBeenCalledWith(1200, 4);
        expect(oscillators[0].frequency.exponentialRampToValueAtTime).not.toHaveBeenCalled();
        expect(gains[0].gain.linearRampToValueAtTime).toHaveBeenCalledWith(1, 3.001);
        expect(gains[1].gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.7, 4.001);
        expect(oscillators[0].stop).toHaveBeenCalledWith(3.04);
    });

    it("synthesizes the click as a short clave-like noise and resonance burst", () => {
        const { context, oscillators, gains, sources } = createAudioContext();

        MetronomeSoundPlayer.schedule(context, context.destination, 2, MetronomeSound.Click, true, 0.8);

        expect(oscillators).toHaveLength(0);
        expect(sources).toHaveLength(1);
        expect(sources[0].buffer).not.toBeNull();
        expect(sources[0].buffer!.length).toBe(1920);
        expect(sources[0].buffer!.getChannelData(0).some((sample) => {
            return Math.abs(sample) > 0.05;
        })).toBe(true);
        expect(sources[0].start).toHaveBeenCalledWith(2);
        expect(gains[0].gain.value).toBe(0.8);
    });

    it("synthesizes the muted sound as a low tone with a downward pitch sweep", () => {
        const { context, oscillators, gains } = createAudioContext();

        MetronomeSoundPlayer.schedule(context, context.destination, 2, MetronomeSound.Muted, true, 0.7);
        MetronomeSoundPlayer.schedule(context, context.destination, 4, MetronomeSound.Muted, false, 0.49);

        expect(oscillators[0].type).toBe("triangle");
        expect(oscillators[0].frequency.setValueAtTime).toHaveBeenCalledWith(120, 2);
        expect(oscillators[0].frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(expect.closeTo(84), 2.18);
        expect(oscillators[1].frequency.setValueAtTime).toHaveBeenCalledWith(90, 4);
        expect(oscillators[1].frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(expect.closeTo(63), 4.18);
        expect(gains[0].gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.7, 2.003);
        expect(gains[0].gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(0.0001, 2.18);
        expect(oscillators[0].stop).toHaveBeenCalledWith(2.22);
    });

    it("leaves out the click when its gain is zero", () => {
        const { context, oscillators } = createAudioContext();

        const click = MetronomeSoundPlayer.schedule(context, context.destination, 1,
            MetronomeSound.Beep, true, 0);

        expect(click).toBeUndefined();
        expect(oscillators).toHaveLength(0);
    });
});
