/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { getSharedAudioContext } from "../core/audio-context.js";
import { MetronomeSound } from "../core/MetronomeSound.js";

interface IMetronomeVoice {
    waveform: OscillatorType;
    accentFrequency: number;
    weakFrequency: number;
    endFrequencyRatio: number;
    attack: number;
    decay: number;
    duration: number;
}

/** Parameters of the synthesized claves-like click. */
interface IClaveVoice {
    accentFrequency: number;
    weakFrequency: number;
    duration: number;
    attack: number;
    bodyDecay: number;
    overtoneDecay: number;
    transientDecay: number;
    bodyLevel: number;
    overtoneLevel: number;
    noiseLevel: number;
}

/** One scheduled metronome click, with the nodes needed to cancel it. */
export interface IScheduledMetronomeClick {
    source: AudioScheduledSourceNode;
    gain: GainNode;
}

/** Synthesizes metronome clicks from oscillator voices and a generated claves-like click. */
export class MetronomeSoundPlayer {
    private static readonly voices: Partial<Record<MetronomeSound, IMetronomeVoice>> = {
        [MetronomeSound.Beep]: {
            waveform: "square",
            accentFrequency: 2000,
            weakFrequency: 1200,
            endFrequencyRatio: 1,
            attack: 0.001,
            decay: 0.03,
            duration: 0.04,
        },
        [MetronomeSound.Muted]: {
            waveform: "triangle",
            accentFrequency: 120,
            weakFrequency: 90,
            endFrequencyRatio: 0.7,
            attack: 0.003,
            decay: 0.18,
            duration: 0.22,
        },
    };

    private static readonly claveVoice: IClaveVoice = {
        accentFrequency: 2600,
        weakFrequency: 2100,
        duration: 0.04,
        attack: 0.0003,
        bodyDecay: 0.012,
        overtoneDecay: 0.006,
        transientDecay: 0.0015,
        bodyLevel: 0.6,
        overtoneLevel: 0.25,
        noiseLevel: 0.45,
    };

    /**
     * @param context The audio context to create the click in.
     * @param destination The node the click connects to.
     * @param time The absolute audio-context time at which the click starts.
     * @param sound The sound to play.
     * @param isAccent Whether this is the accented first beat of a bar.
     * @param gain The linear output gain of the click.
     *
     * @returns The scheduled click, or undefined when silence was requested.
     */
    public static schedule(context: BaseAudioContext, destination: AudioNode, time: number,
        sound: MetronomeSound, isAccent: boolean, gain: number): IScheduledMetronomeClick | undefined {
        if (gain <= 0) {
            return undefined;
        }

        if (sound === MetronomeSound.Click) {
            return MetronomeSoundPlayer.scheduleClave(context, destination, time, isAccent, gain);
        }

        const voice = MetronomeSoundPlayer.voices[sound];
        if (!voice) {
            return undefined;
        }

        return MetronomeSoundPlayer.scheduleOscillator(context, destination, time, voice, isAccent, gain);
    }

    /**
     * Plays a single accented click at once, for example to preview a sound in the settings.
     *
     * @param sound The sound to preview.
     * @param gain The linear output gain of the click.
     */
    public static async preview(sound: MetronomeSound, gain: number): Promise<void> {
        try {
            const context = getSharedAudioContext();
            if (context.state === "suspended") {
                await context.resume();
            }

            const click = MetronomeSoundPlayer.schedule(context, context.destination,
                context.currentTime + 0.02, sound, true, gain);
            if (click) {
                click.source.addEventListener("ended", () => {
                    click.source.disconnect();
                    click.gain.disconnect();
                });
            }
        } catch {
            // A preview that cannot start must not interrupt the settings dialog.
        }
    }

    private static scheduleOscillator(context: BaseAudioContext, destination: AudioNode, time: number,
        voice: IMetronomeVoice, isAccent: boolean, gain: number): IScheduledMetronomeClick {
        const osc = context.createOscillator();
        const gainNode = context.createGain();
        const frequency = isAccent ? voice.accentFrequency : voice.weakFrequency;

        osc.type = voice.waveform;
        osc.frequency.setValueAtTime(frequency, time);
        if (voice.endFrequencyRatio !== 1) {
            osc.frequency.exponentialRampToValueAtTime(frequency * voice.endFrequencyRatio, time + voice.decay);
        }

        gainNode.gain.setValueAtTime(0.0001, time);
        gainNode.gain.linearRampToValueAtTime(gain, time + voice.attack);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, time + voice.decay);

        osc.connect(gainNode);
        gainNode.connect(destination);
        osc.start(time);
        osc.stop(time + voice.duration);

        return { source: osc, gain: gainNode };
    }

    private static scheduleClave(context: BaseAudioContext, destination: AudioNode, time: number,
        isAccent: boolean, gain: number): IScheduledMetronomeClick {
        const voice = MetronomeSoundPlayer.claveVoice;
        const frequency = isAccent ? voice.accentFrequency : voice.weakFrequency;
        const sampleRate = context.sampleRate;
        const sampleCount = Math.max(1, Math.round(sampleRate * voice.duration));
        const buffer = context.createBuffer(1, sampleCount, sampleRate);
        const samples = buffer.getChannelData(0);

        for (let i = 0; i < sampleCount; i++) {
            const t = i / sampleRate;
            const attack = 1 - Math.exp(-t / voice.attack);
            const body = Math.sin(2 * Math.PI * frequency * t) * Math.exp(-t / voice.bodyDecay)
                * voice.bodyLevel;
            const overtone = Math.sin(2 * Math.PI * frequency * 2.1 * t) * Math.exp(-t / voice.overtoneDecay)
                * voice.overtoneLevel;
            const noise = Math.sin((i + 1) * 12.9898) * 43758.5453;
            const normalizedNoise = (noise - Math.floor(noise)) * 2;
            const transient = (normalizedNoise - 1) * Math.exp(-t / voice.transientDecay) * voice.noiseLevel;

            samples[i] = Math.max(-1, Math.min(1, (body + overtone + transient) * attack));
        }

        const source = context.createBufferSource();
        source.buffer = buffer;
        const gainNode = context.createGain();
        gainNode.gain.value = gain;
        source.connect(gainNode);
        gainNode.connect(destination);
        source.start(time);

        return { source, gain: gainNode };
    }
}
