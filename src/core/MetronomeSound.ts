/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { clampValue } from "./utils.js";

/** The sound a metronome click uses. */
export enum MetronomeSound {
    Beep = "beep",
    Click = "click",
    Muted = "muted",
}

/** Defaults and parsing rules for the metronome settings. */
export class MetronomeOptions {
    public static readonly defaultSound = MetronomeSound.Click;

    /** The default metronome volume in percent. */
    public static readonly defaultVolume = 70;

    public static readonly sounds: readonly MetronomeSound[] = [
        MetronomeSound.Beep,
        MetronomeSound.Click,
        MetronomeSound.Muted,
    ];

    private static readonly soundLookup = new Map<string, MetronomeSound>([
        [MetronomeSound.Beep, MetronomeSound.Beep],
        [MetronomeSound.Click, MetronomeSound.Click],
        [MetronomeSound.Muted, MetronomeSound.Muted],
    ]);

    /**
     * @param value A metronome sound as a caller stored it.
     *
     * @returns The sound when the value names one, undefined otherwise.
     */
    public static soundOf(value: unknown): MetronomeSound | undefined {
        if (typeof value !== "string") {
            return undefined;
        }

        return MetronomeOptions.soundLookup.get(value);
    }

    /**
     * @param value A metronome volume as a caller stored it.
     *
     * @returns The volume in whole percent, clamped to 0–100, or the default when the value is not a number.
     */
    public static volumeOf(value: unknown): number {
        if (typeof value !== "number" || !Number.isFinite(value)) {
            return MetronomeOptions.defaultVolume;
        }

        return clampValue(Math.round(value), 0, 100);
    }
}
