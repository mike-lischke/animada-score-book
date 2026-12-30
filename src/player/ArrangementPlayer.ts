/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { requisitions } from "../supplement/Requisitions.js";
import type { ISbDmNoteEvent, ISbDmTrack, RealTime, ScoreBookDataModel } from "../core/ScoreBookDataModel.js";
import { getSharedAudioContext } from "../core/audio-context.js";
import { waitFor } from "../core/utils.js";
import { AnimationEngine } from "../ui/AnimationEngine.js";
import { AudioBufferPlayer } from "./AudioBufferPlayer.js";
import { Metronome } from "./Metronome.js";
import { PlaybackOrder } from "./PlaybackOrder.js";
import { TimeCoordinator, type IScoreMetrics } from "./TimeCoordinator.js";
import { TrackPlayer } from "./TrackPlayer.js";
import {
    type Event, type IAudioEvent, type IInterval, type IMetronomeEvent,
} from "./types.js";

/** What the player is doing: counting a bar in, playing, or idle. */
export enum PlayerPlayState {
    Counting,
    Playing,
    Stopped,
}

/** A run of bars playback performs, both ends included. */
interface IBarSpan {
    from: number;
    to: number;
}

/** One audio event that was handed to the audio context, with the time it starts. */
interface IScheduledAudioEvent {
    audioEvent: IAudioEvent;
    audioBufferPlayer: AudioBufferPlayer;
    startTime: RealTime;
}

/** One metronome click that was handed to the audio context, with the time it starts. */
interface IScheduledMetronomeEvent {
    oscillator: OscillatorNode;
    gain: GainNode;
    startTime: RealTime;
}

/**
 * Coordinates playback for an `IArrangementView` by aggregating events from all `TrackPlayer`s and
 * publishing UI-relevant updates.
 *
 * Lifecycle:
 * - Construct with an arrangement to subscribe to changes.
 * - Connect to an `EventEngine` as an event source.
 * - Call `dispose()` when replacing the arrangement to clean up subscriptions.
 */
export class ArrangementPlayer {
    public readonly trackPlayers = new Map<ISbDmTrack, TrackPlayer>();

    public readonly animationEngine: AnimationEngine;

    private metronome: Metronome;
    private readonly timeCoordinator: TimeCoordinator;

    private disposed = false;

    private audioContext: BaseAudioContext = getSharedAudioContext();

    private nextIterationId?: ReturnType<typeof setTimeout>;

    /**
     * We use the AudioContext (which always runs) to move forward in time.
     * The offset gives us a starting point in the AudioContext time which corresponds to 0 in our score time.
     */
    private offset = 0;

    private playbackOffset = 0;

    /** The time point in score time, for which we already have scheduled events. */
    private timeCovered = 0;

    /**
     * The end of the last interval we played (score time).
     * Once `timeCovered` reaches this point, we are done with the interval.
     */
    private endOffset = 0;

    /** The part of the song we want to play (in score time). If not set, the entire song is played. */
    private currentInterval?: IInterval;

    /** The score position at which the next playback starts. Updated when playback stops. */
    private resumeTime: RealTime = 0;

    /** The span the focused bars cover, or undefined to play the whole score. */
    private focusedSpan?: IBarSpan;

    /** The span the running playback performs, captured when it started. */
    private activeSpan?: IBarSpan;

    private scheduledAudioEvents: IScheduledAudioEvent[] = [];
    private scheduledMetronomeEvents: IScheduledMetronomeEvent[] = [];

    /** The bars in the order they are played, as 1-based bar numbers. */
    #playOrder: number[] = [];

    #state: PlayerPlayState = PlayerPlayState.Stopped;

    /**
     * Creates a player for the given arrangement and sets up all necessary subscriptions.
     *
     * @param dataModel The data model containing the arrangement to play.
     */
    public constructor(private dataModel: ScoreBookDataModel) {
        this.timeCoordinator = new TimeCoordinator(this.dataModel.arrangement!.timeParams, this);
        this.refreshPerformance();

        this.updateTrackPlayers();
        requisitions.register("arrangementMutated", this.handleArrangementMutated);
        requisitions.register("arrangementReverted", this.handleArrangementMutated);

        this.refreshTimeBase();
        requisitions.register("timeParamsChanged", this.handleTimeParamsChanged);
        requisitions.register("trackChanged", this.handleTrackChanged);
        requisitions.register("playFocusChanged", this.handlePlayFocusChanged);

        this.animationEngine = new AnimationEngine(this);
        this.metronome = new Metronome(this.timeCoordinator);
    }

    /**
     * The score metrics of the arrangement: the numbers the views and the animation work with.
     *
     * @returns The metrics of the current time parameters.
     */
    public get scoreMetrics(): IScoreMetrics {
        return this.timeCoordinator.metrics;
    }

    /**
     * The bars in the order they are played, as 1-based bar numbers. A repeat makes a bar appear once per pass over
     * its section, so the order is longer than the arrangement whenever a repeat is marked.
     *
     * @returns The bar numbers of the performance, in the order they sound.
     */
    public get playOrder(): readonly number[] {
        return this.#playOrder;
    }

    /**
     * Converts a real-time position to loop-relative progress.
     *
     * @param realTime A time position in seconds within the overall arrangement space.
     * @returns A value in [0, 1] indicating progress through the current loop.
     */
    public convertToLoopProgress(realTime: RealTime): number {
        if (this.disposed) {
            return 0;
        }

        // During non-loop playback we intentionally delay stop() a little so trailing audio can finish.
        // Clamp visual progress to just before the playback end to avoid a brief wrap into the next bar.
        if (!this.dataModel.arrangement!.loop && this.endOffset > 0) {
            const visualEndTime = Math.max(0, this.endOffset - 0.0001);
            realTime = Math.min(realTime, visualEndTime);
        }

        return this.timeCoordinator.convertToLoopProgress(realTime);
    }

    /**
     * Stops playback-related state and notifies subscribers.
     * Informs all track players via `onStop()`.
     */
    public onStop = (): void => {
        void requisitions.execute("playerStateChanged", this.#state);
        for (const player of this.trackPlayers.values()) {
            player.onStop();
        }

        this.metronome.onStop();
    };

    /**
     * Disposes internal subscriptions and references to avoid leaks when replacing the arrangement.
     * Safe to call before constructing a new `ArrangementPlayer` for a different arrangement.
     */
    public dispose(): void {
        if (this.disposed) {
            return;
        }

        this.disposed = true;

        // Stop any ongoing play state.
        this.onStop();

        // The engine keeps a subscription of its own, which must not outlive the player.
        this.animationEngine.dispose();

        // Unsubscribe from arrangement changes and the event engine.
        requisitions.unregister("arrangementMutated", this.handleArrangementMutated);
        requisitions.unregister("arrangementReverted", this.handleArrangementMutated);
        requisitions.unregister("timeParamsChanged", this.handleTimeParamsChanged);
        requisitions.unregister("trackChanged", this.handleTrackChanged);
        requisitions.unregister("playFocusChanged", this.handlePlayFocusChanged);

        this.metronome.dispose();
        this.trackPlayers.clear();
    }

    /**
     * Plays the entire score or the specified interval in real time. A focus the user set restricts the
     * performance to the span its bars cover.
     *
     * @param interval An optional interval to play instead of the entire score.
     *
     * @returns Resolves once playback has started.
     */
    public async play(interval?: IInterval): Promise<void> {
        if (this.disposed) {
            return;
        }

        await this.ensureContextIsRunning();

        // If already playing something, stop it first to clear schedules.
        if (this.#state !== PlayerPlayState.Stopped) {
            this.stop();
        }

        this.activeSpan = interval === undefined ? this.focusedSpan : undefined;
        this.refreshPerformance();
        this.refreshTimeBase();

        this.currentInterval = interval;
        const startPosition = interval?.start ?? this.validResumeTime();
        this.resumeTime = startPosition;

        this.#state = PlayerPlayState.Counting;
        if (this.dataModel.arrangement!.countIn && startPosition === 0) {
            void requisitions.execute("playerStateChanged", this.#state);
            this.offset = this.audioContext.currentTime;
            await this.countIn();
        }

        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        if (this.#state !== PlayerPlayState.Counting) { // May have been stopped during count-in.
            return;
        }

        this.#state = PlayerPlayState.Playing;

        // If an interval is given, pretend we started earlier by setting the offset back in time.
        // We never access time before the current audio time.
        this.offset = this.audioContext.currentTime - startPosition;
        this.playbackOffset = this.offset;
        this.endOffset = interval?.end ?? this.timeCoordinator.metrics.realTimeLength;

        // Pretend we have covered all events before the start position.
        this.timeCovered = startPosition;

        void requisitions.execute("playerStateChanged", this.#state);
        void this.iteration();
    }

    /** Stops current playback and remembers the position, so the next start continues there. */
    public stop(): void {
        this.stopPlayback(true);
    }

    /** Moves playback to the start, continuing playback when it is running. */
    public rewind(): void {
        if (this.disposed) {
            return;
        }

        if (this.#state === PlayerPlayState.Stopped) {
            this.resumeTime = 0;

            return;
        }

        if (this.#state === PlayerPlayState.Counting) {
            this.stopPlayback(false);

            return;
        }

        const audioNow = this.audioContext.currentTime;
        this.cancelScheduledEventsAfter(audioNow);
        this.clearScheduledEvents();
        this.timeCoordinator.reset();
        this.currentInterval = undefined;
        this.endOffset = this.timeCoordinator.metrics.realTimeLength;
        this.offset = audioNow;
        this.playbackOffset = audioNow;
        this.timeCovered = 0;
        this.resumeTime = 0;

        if (this.nextIterationId) {
            clearTimeout(this.nextIterationId);
            this.nextIterationId = undefined;
        }

        void this.iteration();
    }

    public get currentTime(): number {
        if (this.#state === PlayerPlayState.Playing) {
            const realTime = this.audioContext.currentTime - this.playbackOffset;
            const start = this.currentInterval?.start ?? 0;
            const duration = this.endOffset - start;
            if (this.dataModel.arrangement!.loop && duration > 0 && realTime >= this.endOffset) {
                return start + ((realTime - start) % duration);
            }

            return realTime;
        }

        return -1;
    }

    public get state(): PlayerPlayState {
        return this.#state;
    }

    public renderToBlob = async (): Promise<Blob> => {
        this.stop();
        this.currentInterval = undefined;
        const songDuration = this.timeCoordinator.metrics.realTimeLength;
        const countInDuration = this.dataModel.arrangement!.countIn
            ? this.timeCoordinator.metrics.secondsPerBar
            : 0;

        // Load MP3 export dependencies only when the user requests an export.
        const { MP3Export } = await import("../supplement/MP3Export.js");

        const scheduleSong = (ctx: BaseAudioContext): void => {
            this.audioContext = ctx;
            this.clearScheduledEvents();

            if (countInDuration > 0) {
                // Schedule count-in sounds at the very start of the recording.
                this.offset = 0;
                this.scheduleCountInAudioEvents();
            }

            // Shift all song events forward by the count-in duration.
            this.offset = countInDuration;

            // Offline rendering must pre-schedule all audio events before startRendering() begins.
            this.scheduleAudioEventsForOfflineRender(songDuration);
        };

        const mp3Exporter = new MP3Export();
        try {
            // Add 1 second tail to allow the last notes to finish playing (important for resonant instruments).
            return await mp3Exporter.exportSongToMp3(songDuration + countInDuration + 1, scheduleSong);
        } finally {
            this.audioContext = getSharedAudioContext();
            this.clearScheduledEvents();
        }
    };

    /**
     * Stops playback and either keeps the current position for the next start or resets it to the beginning.
     *
     * @param keepPosition Whether the next start continues at the current position.
     */
    private stopPlayback(keepPosition: boolean): void {
        if (this.disposed) {
            return;
        }

        if (this.#state === PlayerPlayState.Playing) {
            this.resumeTime = keepPosition ? Math.max(0, this.currentTime) : 0;
        } else if (!keepPosition) {
            this.resumeTime = 0;
        }

        this.timeCoordinator.reset();
        this.offset = 0;
        this.playbackOffset = 0;

        if (this.nextIterationId) {
            clearTimeout(this.nextIterationId);
            this.nextIterationId = undefined;
        }

        if (this.#state !== PlayerPlayState.Stopped) { // Playing or counting.
            this.clearScheduledEvents();
            this.#state = PlayerPlayState.Stopped;

            this.activeSpan = undefined;
            this.refreshPerformance();
            this.refreshTimeBase();

            this.onStop();
        }
    }

    /**
     * @returns The last stopped position, or 0 when it lies outside the current performance.
     */
    private validResumeTime(): RealTime {
        const endOffset = this.timeCoordinator.metrics.realTimeLength;

        return this.resumeTime > 0 && this.resumeTime < endOffset ? this.resumeTime : 0;
    }

    /**
     * The loop is a setTimeout loop.
     * It gets and schedules events in an upcoming time interval.
     * We make sure never to request any time we've requested before.
     *
     * @returns A promise that resolves when the current play iteration finishes.
     */
    private async iteration(): Promise<void> {
        if (this.#state !== PlayerPlayState.Playing) {
            return;
        }

        const start = this.currentInterval?.start ?? 0;
        const duration = this.endOffset - start;
        if (duration <= 0 || (!this.dataModel.arrangement!.loop && this.currentTime >= this.endOffset)) {
            this.stopPlayback(false);

            return;
        }

        const horizon = this.audioContext.currentTime + 0.25;
        while (this.timeCovered < horizon - this.offset) {
            if (this.timeCovered >= this.endOffset) {
                if (!this.dataModel.arrangement!.loop) {
                    break;
                }

                this.offset += duration;
                this.timeCovered = start;
            }

            const intervalEnd = Math.min(horizon - this.offset, this.endOffset);
            this.scheduleEvents({ start: this.timeCovered, end: intervalEnd });
            this.timeCovered = intervalEnd;
        }

        return new Promise((resolve) => {
            this.nextIterationId = setTimeout(() => {
                void this.iteration().then(resolve);
            }, 125); // Schedule the next iteration after 125ms.
        });
    }

    /**
     * @returns all events within the given interval, including audio and callback events.
     *
     * @param interval The real-time interval [start, end) to query.
     */
    private getEvents(interval: IInterval): Event[] {
        if (this.disposed) {
            return [];
        }

        const events: Event[] = [];
        this.trackPlayers.forEach((trackPlayer) => {
            trackPlayer.getEvents(interval).forEach((event) => {
                events.push(event);
            });
        });

        if (this.dataModel.arrangement!.useMetronome) {
            this.metronome.getEvents(interval).forEach((event) => {
                events.push(event);
            });
        }

        return events;
    };

    /**
     * Keeps the performance and the track players in step with a finished edit or a restored snapshot.
     *
     * @returns Always true (the change is always handled).
     */
    private handleArrangementMutated = (): Promise<boolean> => {
        this.refreshPerformance();
        this.updateTrackPlayers();

        return Promise.resolve(true);
    };

    /**
     * Keeps the performance in step with the arrangement: the repeat marks a track edit may carry decide how many
     * bars are played, so the order and the length are re-read.
     *
     * @returns Always true (the change is always handled).
     */
    private handleTrackChanged = (): Promise<boolean> => {
        this.refreshPerformance();

        return Promise.resolve(true);
    };

    /**
     * Adopts the bars the user focused for playback. Playback performs the span the focused bars cover, so focusing
     * the first and the last bar plays the bars between them. The focus applies from the next start on, because a
     * change must not alter a performance that is already running.
     *
     * @param bars The focused bars, or undefined to play the whole score.
     *
     * @returns Always true (the change is always handled).
     */
    private handlePlayFocusChanged = (bars?: readonly number[]): Promise<boolean> => {
        this.focusedSpan = bars === undefined || bars.length === 0
            ? undefined
            : { from: Math.min(...bars), to: Math.max(...bars) };

        return Promise.resolve(true);
    };

    /**
     * Reads the order the repeat bar lines state and states its length to the time coordinator.
     */
    private refreshPerformance = (): void => {
        const arrangement = this.dataModel.arrangement;
        if (arrangement === undefined) {
            return;
        }

        this.#playOrder = PlaybackOrder.performedBars(arrangement.repeatBars ?? new Map(),
            arrangement.timeParams.length);
        const activeSpan = this.activeSpan;
        if (activeSpan !== undefined) {
            const focused = this.#playOrder.filter((bar) => {
                return bar >= activeSpan.from && bar <= activeSpan.to;
            });

            // A focus that names no played bar — its bars were deleted — performs the whole score again.
            if (focused.length > 0) {
                this.#playOrder = focused;
            }
        }

        this.timeCoordinator.setPerformedBars(this.#playOrder.length);
        this.timeCoordinator.recomputeMetrics();
        void requisitions.execute("playbackOrderChanged", { arrangementId: arrangement.id, bars: this.#playOrder });
    };

    /**
     * Synchronizes `trackPlayers` with the arrangement's tracks (add/remove),
     * maintains subscription to audible updates, and publishes structural changes.
     */
    private updateTrackPlayers = (): void => {
        let somethingChanged = false;

        for (const trackPlayer of this.trackPlayers.values()) {
            if (!this.dataModel.arrangement!.tracks.some((track) => {
                return track === trackPlayer.track;
            })) {
                trackPlayer.dispose();
                this.trackPlayers.delete(trackPlayer.track);
                somethingChanged = true;
            }
        }

        for (const track of this.dataModel.arrangement!.tracks) {
            if (!this.trackPlayers.get(track)) {
                const trackPlayer = new TrackPlayer(track, this.timeCoordinator, this.#playOrder);
                this.trackPlayers.set(track, trackPlayer);
                somethingChanged = true;
            }
        }

        if (somethingChanged) {
            void requisitions.execute("playerStateChanged", this.#state);
        }
    };

    /**
     * Handles time parameter changes by recomputing callback events. While playing, the current score position is
     * carried over to the new timing, so a tempo change continues straight on with the new speed instead of jumping.
     *
     * @returns Always true (the change is always handled).
     */
    private handleTimeParamsChanged = (): Promise<boolean> => {
        const oldMetrics = this.timeCoordinator.metrics;
        const isPlaying = this.#state === PlayerPlayState.Playing;
        const oldPlaybackOffset = this.playbackOffset;
        const oldInterval = this.currentInterval;
        const oldEndOffset = this.endOffset;
        const oldLoop = this.dataModel.arrangement!.loop;

        this.refreshPerformance();
        this.refreshTimeBase();

        const newMetrics = this.timeCoordinator.metrics;
        const scale = oldMetrics.secondsPerBar > 0 ? newMetrics.secondsPerBar / oldMetrics.secondsPerBar : 1;

        if (isPlaying) {
            // Rebuilding the event caches takes time, during which the old timing keeps playing. Read the audio
            // clock only after that work, so the carried-over position matches the events that actually started.
            const audioNow = this.audioContext.currentTime;
            const oldStart = oldInterval?.start ?? 0;
            const oldDuration = oldEndOffset - oldStart;
            let oldPosition = audioNow - oldPlaybackOffset;
            if (oldLoop && oldDuration > 0 && oldPosition >= oldEndOffset) {
                oldPosition = oldStart + ((oldPosition - oldStart) % oldDuration);
            }

            if (oldInterval !== undefined) {
                this.currentInterval = {
                    start: oldInterval.start * scale,
                    end: oldInterval.end * scale,
                };
                this.endOffset = this.currentInterval.end;
            } else {
                this.currentInterval = undefined;
                this.endOffset = newMetrics.realTimeLength;
            }

            const start = this.currentInterval?.start ?? 0;
            const duration = this.endOffset - start;
            let position = oldPosition * scale;
            if (duration > 0 && position >= this.endOffset) {
                position = oldLoop ? start + ((position - start) % duration) : this.endOffset;
            }

            // Future events were scheduled for the old timing; cancel them and schedule them again from the
            // carried-over position. Events that already started keep playing while their sample rings out.
            this.cancelScheduledEventsAfter(audioNow);
            this.offset = audioNow - position;
            this.playbackOffset = this.offset;
            this.timeCovered = position + 1e-6;

            // Resume scheduling right away, so the next events start from the new position instead of waiting for
            // the next iteration timer and landing in the past.
            if (this.nextIterationId) {
                clearTimeout(this.nextIterationId);
                this.nextIterationId = undefined;
            }

            void this.iteration();
        } else if (this.resumeTime > 0) {
            this.resumeTime *= scale;
        }

        return Promise.resolve(true);
    };

    /** Recomputes the cached metrics after a change of the time parameters, also while playback runs. */
    private refreshTimeBase = (): void => {
        // Recompute cached metrics when time parameters change (e.g. tempo) during playback.
        this.timeCoordinator.recomputeMetrics();

        // If playing the full score (no interval restriction), update endOffset to match the new tempo.
        if (this.#state === PlayerPlayState.Playing && !this.currentInterval) {
            this.endOffset = this.timeCoordinator.metrics.realTimeLength;
        }
    };

    private async ensureContextIsRunning(): Promise<void> {
        if (this.audioContext instanceof AudioContext) {
            if (this.audioContext.state !== "running") {
                await this.audioContext.resume();
            }

            if (this.audioContext.state !== "running") {
                throw new Error("Couldn't start the AudioContext");
            }
        }
    }

    private scheduleEvents(interval: IInterval): void {
        this.getEvents(interval).forEach((event) => {
            switch (event.kind) {
                case "audio": {
                    this.scheduleAudioEvent(event);
                    break;
                }

                case "metronome": {
                    this.scheduleMetronomeEvent(event);
                    break;
                }

                default:
            }
        });
    };

    /**
     * When rendering to a Blob, we can directly schedule all events in one go.
     *
     * @param songDuration The duration of the song in seconds, used to determine how long to schedule events for.
     */
    private scheduleAudioEventsForOfflineRender(songDuration: number): void {
        let intervalStart = 0;

        // Use the same look-ahead chunk size as live playback, but schedule synchronously.
        // We could schedule all events in one go, but this is more memory efficient for long songs and doesn't
        // add overhead in an offline context. Offline rendering is like 10x faster than real-time, so
        // the scheduling overhead is negligible even with many events.
        while (intervalStart < songDuration) {
            const intervalEnd = Math.min(intervalStart + 0.25, songDuration);
            const interval: IInterval = { start: intervalStart, end: intervalEnd };

            this.getEvents(interval).forEach((event) => {
                switch (event.kind) {
                    case "audio": {
                        this.scheduleAudioEvent(event);
                        break;
                    }

                    case "metronome": {
                        this.scheduleMetronomeEvent(event);
                        break;
                    }

                    default:
                }
            });

            intervalStart = intervalEnd;
        }
    }

    private scheduleAudioEvent(audioEvent: IAudioEvent): void {
        const volume = (this.dataModel.arrangement!.mainVolume / 100) * audioEvent.event.track.effectiveVolume
            * audioEvent.dynamicsFactor;
        const startTime = audioEvent.realTime + this.offset;
        const audioBufferPlayer = new AudioBufferPlayer(audioEvent.audioBuffer, this.audioContext,
            startTime, volume);
        const audioEventReference: IScheduledAudioEvent = { audioEvent, audioBufferPlayer, startTime };
        this.scheduledAudioEvents.push(audioEventReference);

        // Event listener will fire on context.suspend() as well as audio buffer finishing.
        // The 'stop' button wants to clear audio that's in mid-play.
        audioBufferPlayer.onEnded(() => {
            this.stopAudioAndUnschedule(audioEventReference);
        });
    }

    private stopAudioAndUnschedule(audioEventReference: IScheduledAudioEvent): void {
        audioEventReference.audioBufferPlayer.stop();
        const scheduleIndex = this.scheduledAudioEvents.indexOf(audioEventReference);
        if (scheduleIndex !== -1) {
            this.scheduledAudioEvents.splice(scheduleIndex, 1);
        }
    }

    /**
     * Cancels the events that have not started yet, while events already sounding keep playing.
     *
     * @param time The audio context time at which the events after it are cancelled.
     */
    private cancelScheduledEventsAfter(time: RealTime): void {
        for (let index = this.scheduledAudioEvents.length - 1; index >= 0; index--) {
            const reference = this.scheduledAudioEvents[index];
            if (reference.startTime > time) {
                reference.audioBufferPlayer.cancel();
                this.scheduledAudioEvents.splice(index, 1);
            }
        }

        for (let index = this.scheduledMetronomeEvents.length - 1; index >= 0; index--) {
            const reference = this.scheduledMetronomeEvents[index];
            if (reference.startTime > time) {
                reference.oscillator.disconnect();
                reference.gain.disconnect();
                this.scheduledMetronomeEvents.splice(index, 1);
            }
        }
    }

    private scheduleMetronomeEvent(event: IMetronomeEvent) {
        const ctx = this.audioContext;
        const time = event.realTime + this.offset;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        // Strong beat on 1: higher & louder, weak beats: lower & softer
        const accentFreq = 2000;
        const weakFreq = 1200;

        const accentGain = this.dataModel.arrangement!.mainVolume / 100;
        const weakGain = accentGain * 0.7;

        osc.type = "square";
        osc.frequency.value = event.isAccent ? accentFreq : weakFreq;

        // short, punchy envelope
        gain.gain.setValueAtTime(0.0001, time);
        gain.gain.linearRampToValueAtTime(
            event.isAccent ? accentGain : weakGain,
            time + 0.001,
        );
        gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.03);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(time);
        osc.stop(time + 0.04);

        const reference: IScheduledMetronomeEvent = { oscillator: osc, gain, startTime: time };
        this.scheduledMetronomeEvents.push(reference);
        osc.addEventListener("ended", () => {
            const index = this.scheduledMetronomeEvents.indexOf(reference);
            if (index !== -1) {
                this.scheduledMetronomeEvents.splice(index, 1);
            }
        });
    }

    private clearScheduledEvents(): void {
        this.scheduledAudioEvents.forEach(({ audioBufferPlayer }) => {
            audioBufferPlayer.stop();
        });

        this.scheduledAudioEvents.splice(0);

        this.scheduledMetronomeEvents.forEach(({ oscillator, gain }) => {
            oscillator.disconnect();
            gain.disconnect();
        });

        this.scheduledMetronomeEvents.splice(0);
    }

    private getMsFromNow(time: number): number {
        return (this.offset + time - this.audioContext.currentTime) * 1000;
    }

    private hasStarted(audioEventReference: IScheduledAudioEvent): boolean {
        return audioEventReference.startTime <= this.audioContext.currentTime;
    }

    private scheduleCountInAudioEvents(): void {
        const metrics = this.timeCoordinator.metrics;
        const numberSounds = this.dataModel.numberSounds!;
        const tempEvent = { track: { effectiveVolume: 1 } } as unknown as ISbDmNoteEvent;

        let realTime = 0;
        for (const key of ["1", "2", "3", "4"]) {
            const noteStyle = numberSounds.noteStyles[key];
            this.scheduleAudioEvent({
                kind: "audio",
                realTime,
                audioBuffer: noteStyle.audioBuffer!,
                event: tempEvent,
                dynamicsFactor: 1,
            });
            realTime += metrics.secondsPerBar / 4;
        }
    }

    private async countIn(): Promise<void> {
        const metrics = this.timeCoordinator.metrics;

        // Count in happens in two steps: first we have 2 counts in one bar and then 4 counts in the next bar.
        // Which gives us the "1-2, 1-2-3-4" pattern (for 2/4 and 4/4) before the music starts.
        this.scheduleCountInAudioEvents();

        // Wait for the count-in to finish before resolving. Add 10 ms to ensure the last count-in sound has time to
        // play before we start the main playback loop, which also schedules sounds at the very beginning of
        // the arrangement.
        await waitFor((metrics.secondsPerBar * 1000) + 10, () => {
            return this.#state !== PlayerPlayState.Counting;
        });
    }
}
