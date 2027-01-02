/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { IUISettings } from "../core/AppStorage.js";
import type { INoteValue } from "../core/rest-notation.js";
import type { IFraction, EditEntryMode, TrackViewMode } from "../core/types/general.js";
import type { Articulation } from "../core/articulation.js";
import type { ISbDmScore, ISbDmTrack, ScoreBookChangeReason } from "../core/ScoreBookDataModel.js";
import type { PlayerPlayState } from "../player/ArrangementPlayer.js";
import type { ISelectionDelta, ISelectionEntry, ISelectionRectChange } from "../ui/SelectionSerializer.js";
import type { INotice } from "../i18n/Messages.js";
import type { PortableId } from "./PortableIds.js";

export type SimpleCallback = () => Promise<boolean>;

/** Payload for a toolbar requesting the creation of a subdivision. */
export interface ISubdivisionCreationRequest {
    /** Number of equal slots the subdivision should contain. */
    actual: number;

    /** Number of grid steps the subdivision should replace. */
    normal: number;
}

/** The placing tool the staff view is in: none, placing a crescendo or a decrescendo hairpin, or placing an `f`. */
export enum RangeArticulationTool {
    None,
    Crescendo,
    Decrescendo,
    Forte,
}

/** Payload for a request to bring a measure into view. */
export interface IMeasureVisibilityRequest {
    /** 1-based measure number to show. */
    bar: number;

    /** The track the cursor is in, when the request addresses a cursor position. */
    trackId?: number;

    /** Position inside the measure that has to be visible, as a fraction of the measure. */
    position?: IFraction;

    /**
     * Whether the position is placed in the middle of the viewport instead of anchoring the measure at its edge.
     * A cursor that an edit moved asks for this: it should land where the eye looks, not at the viewport's edge.
     */
    centre?: boolean;
}

/** The visible viewport of the score, normalized to its scrollable content. */
export interface IScoreViewport {
    /** Left edge of the visible range, 0..1 over the scrollable range. */
    position: number;

    /** Width of the visible range, 0..1 of the total content width. */
    width: number;

    /** 1-based first visible measure. */
    startBar: number;

    /** 1-based last visible measure. */
    endBar: number;
}

/** The notification center's current summary, used to render its entry point. */
export interface INotificationState {
    /** Number of notifications the user has not seen yet. */
    newCount: number;

    /** Total number of notifications in the history. */
    totalCount: number;

    /** When true, only errors and the history list are shown. */
    silent: boolean;

    /** Whether the history list is open. */
    showHistory: boolean;
}

export interface IPlaybackOrderChange {
    arrangementId: number;
    bars: readonly number[];
}

/** A generic type to extract the (single) callback parameter type from the callback map. */
export type IRequisitionCallbackValues<K extends keyof IRequestTypeMap> = Parameters<IRequestTypeMap[K]>[0];

/** A map of request types to their corresponding callback signatures. A callback must only have a single parameter. */
export interface IRequestTypeMap {
    "settingsChanged": (settings: IUISettings) => Promise<boolean>;
    "trackViewModeToggled": (mode: TrackViewMode) => Promise<boolean>;

    /** Refresh staff decorations after a new measure window arrives or rendered rows move. */
    "staffWindowChanged": SimpleCallback;

    /** The bars the user focused for playback; without a focus the whole score is played. */
    "playFocusChanged": (bars?: readonly number[]) => Promise<boolean>;
    "playbackOrderChanged": (order: IPlaybackOrderChange) => Promise<boolean>;
    "animationStateChanged": (state: PlayerPlayState) => Promise<boolean>;
    "playerStateChanged": (state: PlayerPlayState) => Promise<boolean>;

    /** Playback jumped back to the start, so the view follows the play head even while stopped. */
    "playbackRewound": SimpleCallback;

    "instrumentLoaded": (instrumentId: PortableId) => Promise<boolean>;
    "trackChanged": (trackId: number) => Promise<boolean>;

    /** Refresh view-only decorations after a measure width changed; the edit itself is not finished yet. */
    "measureLayoutChanged": SimpleCallback;
    "timeParamsChanged": SimpleCallback;
    "scoreBookLoaded": (reason: ScoreBookChangeReason) => Promise<boolean>;
    "scoreEntryUpdated": (entry: ISbDmScore) => Promise<boolean>;
    "permChanged": (entry: ISbDmScore) => Promise<boolean>;

    /** The tag catalogue changed: a tag was created, renamed, recoloured or deleted. */
    "tagsChanged": SimpleCallback;

    /** The tag assignments of one score changed, so its tag row has to follow. */
    "scoreTagsChanged": (scoreId: PortableId) => Promise<boolean>;

    /** The set lists the current user may select changed, or one of them was renamed, shared or reordered. */
    "setListsChanged": SimpleCallback;

    "undoStackChanged": SimpleCallback;

    "selectionChanged": (delta: ISelectionDelta) => Promise<boolean>;
    "selectionCursorChanged": (entry: ISelectionEntry) => Promise<boolean>;

    /** Whether a rectangle-selection drag is currently active. */
    "selectionGestureChanged": (active: boolean) => Promise<boolean>;

    "selectionDeleteRequested": SimpleCallback;
    "selectionEditPopupCloseRequested": SimpleCallback;

    /** Brings the given measure into the viewport, even when it is not rendered at the moment. */
    "measureVisibilityRequested": (request: IMeasureVisibilityRequest) => Promise<boolean>;

    /** Reports the score viewport that is visible now, so a navigator can follow it. */
    "scoreViewportChanged": (viewport: IScoreViewport) => Promise<boolean>;

    /** Requests scrolling the score viewport to the given position, 0..1 over the scrollable range. */
    "scoreViewportMoveRequested": (position: number) => Promise<boolean>;

    "selectionRectChanged": (data: ISelectionRectChange) => Promise<boolean>;
    "errorLogChanged": SimpleCallback;

    "showInfo": (notice: INotice) => Promise<boolean>;
    "showWarning": (notice: INotice) => Promise<boolean>;
    "showError": (notice: INotice) => Promise<boolean>;
    "notificationStateChanged": (state: INotificationState) => Promise<boolean>;

    "backendDisconnected": SimpleCallback;

    "authChanged": SimpleCallback;

    "notesClicked": (noteIds: number[]) => Promise<boolean>;

    "editModeChanged": (enabled: boolean) => Promise<boolean>;

    "zenModeChanged": (enabled: boolean) => Promise<boolean>;

    /** The effective entry mode, published by its button and applied by the app; insert is staff-only. */
    "editEntryModeChanged": (mode: EditEntryMode) => Promise<boolean>;

    "insertTrackRequested": (track: ISbDmTrack) => Promise<boolean>;

    /** Fired by the articulation bar to enter a note of the given style at the current cursor position. */
    "noteEntryRequested": (noteStyleId: string) => Promise<boolean>;

    /** Fired by the note style bar to enter a rest at the current cursor position. */
    "restEntryRequested": SimpleCallback;

    /** Fired by the subdivision toolbar to create a subdivision at the cursor or selection. */
    "subdivisionCreationRequested": (request: ISubdivisionCreationRequest) => Promise<boolean>;

    /** Active range-articulation tool; toolbar selects it, staff view clears it after placement or cancellation. */
    "rangeArticulationToolChanged": (tool: RangeArticulationTool) => Promise<boolean>;

    /** Fired by the note length toolbar to change the length, including its dot, of subsequently entered notes. */
    "noteLengthChanged": (value: INoteValue) => Promise<boolean>;

    /** Fired by the articulation toolbar to change the articulation of subsequently entered notes. */
    "articulationChanged": (articulation: Articulation) => Promise<boolean>;

    /** Posted once per finished arrangement edit: undo recording, autosave, toolbars, and viewers refresh on it. */
    "arrangementMutated": SimpleCallback;

    /** Posted after undo/redo to revalidate the selection and restore its state from the restored arrangement. */
    "arrangementReverted": (selectionState?: string) => Promise<boolean>;
}

type CallbackType = IRequestTypeMap[keyof IRequestTypeMap];

/** A central hub for managing requisitions/events/notifications. */
class Requisitions {
    /** A list of callbacks associated with a specific request. */
    private registry = new Map<keyof IRequestTypeMap, CallbackType[]>();

    /**
     * Registers a callback with a given request type for later execution.
     *
     * @param requestType The request type for which to call the given callback. Must not be empty.
     * @param callback The callback to trigger when request with the given id is to be executed.
     */
    public register = <K extends keyof IRequestTypeMap>(requestType: K, callback: IRequestTypeMap[K]): void => {
        if (!this.registry.has(requestType)) {
            this.registry.set(requestType, [callback]);
        } else {
            const list = this.registry.get(requestType)!;

            // Add only if not already there.
            const index = list.findIndex((entry) => {
                return entry === callback;
            });

            if (index === -1) {
                // Push to the head to make later registrations get notifications sooner than earlier registrations.
                // Usually, the later a handler is registered, the more specialized it is.
                list.unshift(callback);
            }
        }
    };

    /**
     * Removes one or more callbacks from the request registry.
     *
     * - With no request type and no callback the entire registry is cleared.
     * - If no callback is given, all callbacks for the given request type are removed.
     * - Otherwise all occurrences of the callback for the given request type are removed.
     *
     * @param requestType If specified then remove only callbacks for that specific type.
     * @param callback If specified remove all registered entries with the specific callback (filtered by requestType).
     */
    public unregister = <K extends keyof IRequestTypeMap>(requestType?: K, callback?: IRequestTypeMap[K]): void => {
        if (!requestType) {
            this.registry.clear();

            return;
        }

        const list = this.registry.get(requestType);
        if (list) {
            if (callback === undefined) {
                this.registry.delete(requestType);

                return;
            }

            const newList = list.filter((candidate) => {
                return candidate !== callback;
            });

            if (newList.length > 0) {
                this.registry.set(requestType, newList);
            } else {
                this.registry.delete(requestType);
            }
        }
    };

    /**
     * Returns the number of registrations for a given requisition. Useful mostly for tests.
     *
     * @param requestType The type for which to return the count.
     *
     * @returns The number registered callbacks.
     */
    public registrations = <K extends keyof IRequestTypeMap>(requestType: K): number => {
        const list = this.registry.get(requestType);

        return list?.length ?? 0;
    };

    /**
     * Execute a list of registered callbacks for a request.
     *
     * @param requestType The request type for which to execute the registered callbacks.
     * @param parameter The value required for the callbacks.
     *
     * @returns A promise which is resolved when all callbacks are resolved.
     */
    public execute = async <K extends keyof IRequestTypeMap>(requestType: K,
        parameter: IRequisitionCallbackValues<K>): Promise<boolean> => {
        const list = this.registry.get(requestType);
        if (list) {
            const promises: Array<Promise<boolean>> = [];
            list.forEach((callback) => {
                // See here why we have to cast:
                // https://stackoverflow.com/questions/55933800/typescript-unexpected-intersection.
                // And we need to cast to `never` because simple types intersect to `never`.
                promises.push(callback(parameter as never));
            });

            const results = await Promise.allSettled(promises);
            let handled = false;

            results.forEach((value) => {
                if (value.status === "rejected") {
                    console.error(`Requisition callback for request type ${requestType} failed with error:`,
                        value.reason);

                    return;
                }

                handled ||= value.value;
            });

            // Return a true value for the promise if at least one callback handled the request
            // (by returning true).
            return Promise.resolve(handled);
        }

        return Promise.resolve(false);
    };
}

export const requisitions = new Requisitions();
