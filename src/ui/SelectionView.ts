/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { staffSpacePx } from "../core/MeasureLayout.js";
import { compareFractions, reduceFraction } from "../core/serialisation/numeric-functions.js";
import { StepGrid } from "../core/StepGrid.js";
import type { IFraction, IMeasureEvent, IRect } from "../core/types/general.js";
import { EditEntryMode } from "../core/types/general.js";
import { requisitions } from "../supplement/Requisitions.js";
import {
    ScoreElementKind, ScoreElementRegistry, type IScoreElementLocation,
} from "./ScoreElementRegistry.js";
import type { SelectionManager } from "./SelectionManager.js";
import {
    addressesNoteCells, SelectionGranularity, SelectionMode, SelectionSerializer,
    type ISelectionEntry, type ISelectionTarget, type ISerialisedSelectionEntry,
} from "./SelectionSerializer.js";

const selectionRectClass = "selection-rect";
const selectionOverlayClass = "selection-overlay";
const selectionCursorClass = "selection-cursor";
const noteSelectedClass = "note-selected";
const staffNoteRunClass = "staff-note-viewer-run";

/** How far an overlay of track rows reaches past the row's right edge, so the barline closing the piece sits inside. */
const barlineOverlayReach = 3;

/**
 * Height of the box the selection cursor spans in staff mode, as a multiple of the staff space: the room a
 * note needs for its stem and its head. The cursor marks the note's slot, not the ink the head is drawn
 * with, so it looks the same for every note and every head shape.
 */
const staffNoteBoxHeight = staffSpacePx * 6;

/** Where an arrow key moves the cursor: the address to select, its measure, and the element it came from. */
interface IArrowMove {
    /** 1-based measure the cursor moves into. */
    bar: number;

    /** The note address to select. */
    noteTarget: ISelectionTarget;

    /** Position inside the measure the cursor moves to, as a fraction of the measure. */
    position?: IFraction;

    /** The rendered element of the target, when the move was resolved from one. */
    element?: HTMLElement;
}
const formElementNames = new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA"]);

/** The start of a measure as a bar fraction. */
const measureStart: IFraction = { numerator: 0, denominator: 1 };

/** A selection entry together with the coordinates and grid cells derived from the model objects. */
interface ILocatedEntry {
    entry: ISelectionEntry;
    coordinates: ISerialisedSelectionEntry;

    /** The first grid cell the entry covers. */
    firstCell: number;

    /** The last grid cell the entry covers. */
    lastCell: number;

    /** True when the entry addresses a subdivision slot rather than a plain cell. */
    slot: boolean;
}

/**
 * Pure view layer for selection — handles pointer events, draws the selection rectangle,
 * and renders selection decoration as absolutely-positioned overlays.
 *
 * Communicates with the SelectionManager exclusively through requisitions:
 * - Publishes {@link ISelectionRectChange} when the rect changes during a drag.
 * - Listens to {@link ISelectionDelta} to update overlay elements.
 */
export class SelectionView {
    private rectElement?: HTMLDivElement;
    private captureElement?: HTMLElement;
    private horizontalScrollHost?: HTMLElement;
    private verticalScrollHost?: HTMLElement;

    private dragPending = false;
    private isDragging = false;
    private selectionGestureActive = false;
    private startX = 0;
    private startY = 0;
    private startScrollLeft = 0;
    private startScrollTop = 0;
    private startVerticalScrollTop = 0;
    private lastPointerX = 0;
    private lastPointerY = 0;
    private autoScrollTimer?: ReturnType<typeof setInterval>;
    private autoScrollDX = 0;
    private autoScrollDY = 0;
    private requestedEditMode: boolean;
    private zenMode: boolean;
    private entryMode: EditEntryMode;
    private selectionRefreshFrame?: number;

    /**
     * Ratio of viewport pixels to CSS pixels inside #trackViewerContainer.
     * Viewport-pixel deltas from getBoundingClientRect() are divided by this
     * factor to obtain CSS-pixel values for overlay positioning. CSS-pixel
     * constants (offsetY, heightOffset, etc.) are never divided.
     */
    private zoomFactor = 1;

    /**
     * Creates a new selection view.
     *
     * @param manager The selection manager this view belongs to.
     * @param eventContainer The element that receives the selection pointer events.
     * @param scoreElementRegistry The registry of rendered score elements, if available.
     * @param editMode The edit mode as remembered by the manager. The view cannot subscribe early
     *                 enough to receive the requisition that announced the current state.
     * @param entryMode The entry mode as remembered by the manager, for the same reason.
     * @param zenMode Whether editing is suspended by Zen mode.
     */
    public constructor(private manager: SelectionManager, private eventContainer: HTMLElement,
        private readonly scoreElementRegistry?: ScoreElementRegistry, editMode = false,
        entryMode = EditEntryMode.Overwrite, zenMode = false) {
        this.requestedEditMode = editMode;
        this.zenMode = zenMode;
        this.entryMode = entryMode;

        requisitions.register("selectionChanged", this.handleSelectionChanged);
        requisitions.register("selectionCursorChanged", this.handleSelectionChanged);
        requisitions.register("editModeChanged", this.handleEditModeChanged);
        requisitions.register("zenModeChanged", this.handleZenModeChanged);
        requisitions.register("editEntryModeChanged", this.handleEntryModeChanged);
        requisitions.register("trackViewModeToggled", this.scheduleOverlayRefresh);
        requisitions.register("trackChanged", this.scheduleOverlayRefresh);
        requisitions.register("arrangementMutated", this.scheduleOverlayRefresh);
        requisitions.register("arrangementReverted", this.scheduleOverlayRefresh);
        requisitions.register("measureLayoutChanged", this.scheduleOverlayRefresh);
        requisitions.register("staffWindowChanged", this.handleStaffWindowChanged);
        eventContainer.addEventListener("pointerdown", this.handlePointerDown);
        document.addEventListener("keydown", this.handleKeyDown);
        document.addEventListener("keyup", this.handleKeyUp);
    }

    private get editMode(): boolean {
        return this.requestedEditMode && !this.zenMode;
    }

    public dispose(): void {
        this.cancelDrag();
        this.eventContainer.removeEventListener("pointerdown", this.handlePointerDown);
        document.removeEventListener("keydown", this.handleKeyDown);
        requisitions.unregister("selectionChanged", this.handleSelectionChanged);
        requisitions.unregister("selectionCursorChanged", this.handleSelectionChanged);
        requisitions.unregister("editModeChanged", this.handleEditModeChanged);
        requisitions.unregister("zenModeChanged", this.handleZenModeChanged);
        requisitions.unregister("editEntryModeChanged", this.handleEntryModeChanged);
        requisitions.unregister("trackViewModeToggled", this.scheduleOverlayRefresh);
        requisitions.unregister("trackChanged", this.scheduleOverlayRefresh);
        requisitions.unregister("arrangementMutated", this.scheduleOverlayRefresh);
        requisitions.unregister("arrangementReverted", this.scheduleOverlayRefresh);
        requisitions.unregister("measureLayoutChanged", this.scheduleOverlayRefresh);
        requisitions.unregister("staffWindowChanged", this.handleStaffWindowChanged);

        if (this.selectionRefreshFrame !== undefined) {
            cancelAnimationFrame(this.selectionRefreshFrame);
        }
    }

    /**
     * Sets the scroll host elements whose scroll positions are tracked during drag selection
     * so the selection rectangle stays anchored to the content. Also enables edge auto-scroll.
     *
     * @param horizontal The horizontally-scrollable container (typically `#trackViewerHost`).
     * @param vertical The vertically-scrollable container (typically the arrangement viewer parent).
     */
    public setScrollHosts(horizontal: HTMLElement, vertical: HTMLElement): void {
        this.horizontalScrollHost = horizontal;
        this.verticalScrollHost = vertical;
    }

    private handlePointerDown = (event: PointerEvent): void => {
        if ((this.zenMode && event.button !== 0) || event.defaultPrevented || this.isFormElement(event.target)) {
            return;
        }

        // Take keyboard focus on the score content so subsequent arrow-key navigation is not
        // swallowed by a previously focused form control (slider, toggle, button).
        this.eventContainer.querySelector<HTMLElement>("#trackViewerContentHost")
            ?.focus({ preventScroll: true });

        // Clear any lingering text selection so the score's custom selection is the only one.
        window.getSelection()?.removeAllRanges();

        this.captureElement = event.target instanceof HTMLElement ? event.target : document.body;
        this.captureElement.setPointerCapture(event.pointerId);

        this.captureElement.addEventListener("pointermove", this.handlePointerMove);
        this.captureElement.addEventListener("pointerup", this.handlePointerUp);
        this.captureElement.addEventListener("lostpointercapture", this.handlePointerUp);

        this.dragPending = true;
        this.startX = event.clientX;
        this.startY = event.clientY;
        this.lastPointerX = event.clientX;
        this.lastPointerY = event.clientY;

        if (this.zenMode) {
            this.startScrollLeft = this.horizontalScrollHost?.scrollLeft ?? 0;
            this.startVerticalScrollTop = this.verticalScrollHost?.scrollTop ?? 0;
            event.preventDefault();

            return;
        }

        const half = 2;
        const clickRect = new DOMRect(event.clientX - half, event.clientY - half, (half * 2) + 1, (half * 2) + 1);
        this.manager.previewNote(clickRect);

        if (!this.showsCursorOnly) {
            const selectionMode = this.selectionModeFromEvent(event);
            this.selectionGestureActive = true;
            void requisitions.execute("selectionGestureChanged", true);
            this.manager.beginSelection(selectionMode, clickRect);
        }

        if (this.horizontalScrollHost) {
            this.startScrollLeft = this.horizontalScrollHost.scrollLeft;
            this.startScrollTop = this.horizontalScrollHost.scrollTop;
            this.horizontalScrollHost.addEventListener("scroll", this.handleScroll, { passive: true });
        }

        if (this.verticalScrollHost && this.verticalScrollHost !== this.horizontalScrollHost) {
            this.startVerticalScrollTop = this.verticalScrollHost.scrollTop;
            this.verticalScrollHost.addEventListener("scroll", this.handleScroll, { passive: true });
        }

        // Insert mode has no selection to draw, so the pointer only places the cursor when it is released.
        if (!this.showsCursorOnly) {
            this.createRectElement(event.clientX, event.clientY);
        }

        event.preventDefault();
    };

    private handlePointerMove = (event: PointerEvent): void => {
        if (this.zenMode && this.dragPending) {
            const horizontal = this.horizontalScrollHost;
            if (horizontal) {
                const scale = ScoreElementRegistry.zoomScaleOf(horizontal);
                horizontal.scrollLeft = this.startScrollLeft + ((this.startX - event.clientX) / scale);
            }

            if (this.verticalScrollHost) {
                this.verticalScrollHost.scrollTop = this.startVerticalScrollTop + this.startY - event.clientY;
            }

            event.preventDefault();

            return;
        }

        if ((!this.dragPending && !this.isDragging) || !this.rectElement) {
            return;
        }

        this.lastPointerX = event.clientX;
        this.lastPointerY = event.clientY;

        this.updateRectElement(event.clientX, event.clientY);
        this.updateAutoScroll(event.clientX, event.clientY);

        const rect = this.rectElement.getBoundingClientRect();
        if (rect.width > 2 || rect.height > 2) {
            if (this.dragPending) {
                this.isDragging = true;
                this.dragPending = false;
            }

            void requisitions.execute("selectionRectChanged", { rect });
        }
    };

    private handlePointerUp = (event: PointerEvent): void => {
        if (this.zenMode) {
            this.cancelDrag();

            return;
        }

        if (!this.isDragging && this.dragPending) {
            // The user pressed and released without significant movement — treat as a click.
            // The selection mode is already live on the manager via handleKeyDown/handleKeyUp.
            // Use a small rect (5×5) instead of a single point so the hit-test is as forgiving
            // as a minimal drag (which requires width > 2 || height > 2 before firing).
            const half = 2;
            const clickRect = new DOMRect(this.startX - half, this.startY - half, (half * 2) + 1, (half * 2) + 1);
            this.manager.endSelection(clickRect, this.showsCursorOnly);
        }

        if (this.isDragging) {
            //event.preventDefault();
        }

        this.cancelDrag();
    };

    /**
     * Adjusts the selection start point when any scroll host scrolls during a drag,
     * keeping the anchor pinned to the content rather than the viewport.
     *
     * @param event The scroll event from one of the registered scroll hosts.
     */
    private handleScroll = (event: Event): void => {
        if (!this.rectElement) {
            return;
        }

        const target = event.target;
        let deltaX = 0;
        let deltaY = 0;
        let handled = false;

        const hHost = this.horizontalScrollHost;
        if (hHost && target === hHost) {
            const scale = ScoreElementRegistry.zoomScaleOf(hHost);
            deltaX = (hHost.scrollLeft - this.startScrollLeft) * scale;
            deltaY = (hHost.scrollTop - this.startScrollTop) * scale;
            this.startScrollLeft = hHost.scrollLeft;
            this.startScrollTop = hHost.scrollTop;
            handled = true;
        }

        const vHost = this.verticalScrollHost;
        if (vHost && target === vHost) {
            const scale = ScoreElementRegistry.zoomScaleOf(vHost);
            const verticalDelta = (vHost.scrollTop - this.startVerticalScrollTop) * scale;
            deltaY += verticalDelta;
            this.startVerticalScrollTop = vHost.scrollTop;
            handled = true;
        }

        if (!handled) {
            return;
        }

        this.startX -= deltaX;
        this.startY -= deltaY;

        this.updateRectElement(this.lastPointerX, this.lastPointerY);

        if (this.isDragging) {
            const rect = this.rectElement.getBoundingClientRect();
            void requisitions.execute("selectionRectChanged", { rect });
        }
    };

    private selectionModeFromEvent(event: KeyboardEvent | MouseEvent): SelectionMode {
        if (event.shiftKey) {
            return SelectionMode.Add;
        } else {
            return SelectionMode.New;
        }
    }

    private handleKeyDown = (event: KeyboardEvent): void => {
        if (this.zenMode) {
            return;
        }

        if (this.handleArrowKey(event)) {
            return;
        }

        if (event.key === "Escape" && this.isDragging) {
            this.cancelDrag();
        } else {
            // Insert mode never accumulates a selection, so modifier keys select nothing.
            this.manager.selectionMode = this.showsCursorOnly
                ? SelectionMode.New
                : this.selectionModeFromEvent(event);
        }
    };

    private handleKeyUp = (): void => {
        // Revert to New mode when modifier keys are released.
        if (!this.isDragging && !this.dragPending) {
            this.manager.selectionMode = SelectionMode.New;
        }
    };

    private handleArrowKey(event: KeyboardEvent): boolean {
        if (this.isDragging || this.isFormElement(event.target)
            || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
            return false;
        }

        const entries = this.manager.currentCursor === undefined
            ? [...this.manager.currentSelection.values()] : [this.manager.currentCursor];
        if (entries.length !== 1) {
            return false;
        }

        const entry = entries[0];
        if (entry.target.granularity !== SelectionGranularity.Note
            && !(entry.target.granularity === SelectionGranularity.TrackPiece && entry.target.measure.simile)) {
            return false;
        }

        const contentHost = this.eventContainer.querySelector<HTMLElement>("#trackViewerContentHost");
        if (!contentHost) {
            return false;
        }

        const move = this.arrowKeyTarget(entry, event.key);
        if (move === undefined) {
            return false;
        }

        this.manager.replaceSelection([{
            granularity: move.noteTarget.granularity,
            target: move.noteTarget,
        }]);

        // Bring the newly selected element into view. The staff view renders only a window of measures and decides
        // the horizontal scroll itself, from the measure the cursor moved into: scrolling the element into view
        // horizontally would leave the previous measure filling the viewport when the element is a measure's first
        // note. So the request comes first and the element scroll only fixes up what a position cannot describe,
        // which is the vertical axis across tracks.
        const trackId = SelectionSerializer.trackOf({
            granularity: move.noteTarget.granularity,
            target: move.noteTarget,
        }).id;
        void requisitions.execute("measureVisibilityRequested", { bar: move.bar, trackId, position: move.position });
        move.element?.scrollIntoView({ block: "nearest", inline: "nearest" });

        event.preventDefault();

        return true;
    }

    /**
     * Resolves the note an arrow key moves the cursor to. A measure the staff view did not render has no element, so
     * the move is resolved from the model in that case — the target measure may lie anywhere in the score.
     *
     * @param entry The single selected note.
     * @param key The arrow key that was pressed.
     *
     * @returns The address to select and the measure it lies in, or undefined when the cursor cannot move.
     */
    private arrowKeyTarget(entry: ISelectionEntry, key: string): IArrowMove | undefined {
        const noteElement = this.findNoteElements(entry).at(0);
        if (noteElement === undefined) {
            return this.arrowMoveFromModel(entry, key);
        }

        const isStaffMode = this.isStaffView();
        const target = isStaffMode
            ? this.findStaffArrowTarget(noteElement, key)
            : this.findArrowTarget(noteElement, key);

        if (target === undefined) {
            return isStaffMode ? this.arrowMoveFromModel(entry, key) : undefined;
        }

        const location = this.scoreElementRegistry?.getLocation(target);
        if (location?.step === undefined) {
            return undefined;
        }

        const noteTarget = this.noteTargetOf(target, location);
        if (noteTarget === undefined) {
            return undefined;
        }

        return { bar: location.bar, noteTarget, position: location.start, element: target };
    }

    /**
     * Resolves an arrow-key move from the model. The steps mirror what the cursor does over rendered runs: a
     * horizontal key moves on by one event of the measure, and only a measure's last (or first) event steps into
     * the neighbouring measure. The measure a staff address belongs to is the only horizontal information it
     * carries (ADR-0005), so a step beyond the measure has to be resolved from the model's measure order. Vertical
     * moves need the rows of the measure, which only the rendering knows.
     *
     * @param entry The single selected note.
     * @param key The arrow key that was pressed.
     *
     * @returns The address to select and the measure it lies in, or undefined when there is no such note.
     */
    private arrowMoveFromModel(entry: ISelectionEntry, key: string): IArrowMove | undefined {
        if (!this.isStaffView()) {
            return undefined;
        }

        const direction = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0;
        const { target } = entry;
        if (direction === 0 || (target.granularity !== SelectionGranularity.Note
            && target.granularity !== SelectionGranularity.TrackPiece)) {
            return undefined;
        }

        const { measure } = target;
        let targetMeasure = measure;
        let event: IMeasureEvent | undefined;

        // The measure's events tile it without gaps, so the neighbouring event is the next note or rest of the
        // same measure — the step the cursor takes over rendered runs as well. The cursor's own event is found by
        // the address itself, which is a position in the measure (ADR-0005), not by object identity alone: an undo
        // may well have replaced the events the selection still addresses.
        const start = target.granularity === SelectionGranularity.Note
            ? target.start ?? target.event.start : measureStart;
        const index = measure.events.findIndex((candidate) => {
            return compareFractions(candidate.start, start) === 0;
        });
        const stepIndex = index + direction;
        if (index !== -1 && stepIndex >= 0 && stepIndex < measure.events.length) {
            event = measure.events[stepIndex];
        } else {
            const bar = measure.number + direction;
            if (bar < 1 || bar > measure.track.measures.length) {
                return undefined;
            }

            targetMeasure = measure.track.measures[bar - 1];
            event = direction > 0 ? targetMeasure.events.at(0) : targetMeasure.events.at(-1);
        }

        if (event === undefined) {
            return undefined;
        }

        if (targetMeasure.simile) {
            return {
                bar: targetMeasure.number,
                noteTarget: {
                    granularity: SelectionGranularity.TrackPiece,
                    measure: targetMeasure,
                    track: targetMeasure.track,
                },
                position: measureStart,
            };
        }

        return {
            bar: targetMeasure.number,
            noteTarget: {
                granularity: SelectionGranularity.Note,
                measure: targetMeasure,
                event,
                start: event.start,
            },
            position: event.start,
        };
    }

    /** @returns True when the viewer currently renders the staff view. */
    private isStaffView(): boolean {
        return this.eventContainer.querySelector(".staff-measure-viewer") !== null;
    }

    /** @returns True while the entry mode in effect is insert. The grid view always overwrites. */
    private get insertDrawsCursor(): boolean {
        return this.editMode && this.entryMode === EditEntryMode.Insert;
    }

    /**
     * @returns True while the staff view runs in insert mode. The cursor is then the only decoration and
     *          nothing can be selected; in the grid view overwrite is always in effect.
     */
    private get showsCursorOnly(): boolean {
        return this.insertDrawsCursor && this.isStaffView();
    }

    private findStaffArrowTarget(noteElement: HTMLElement, key: string): HTMLElement | undefined {
        const row = noteElement.closest<HTMLElement>(".staff-measure-track-row");
        if (!row) {
            return undefined;
        }

        const navigableRuns = (rowElement: HTMLElement): HTMLElement[] => {
            return [...rowElement.querySelectorAll<HTMLElement>(".staff-note-viewer-run")]
                .filter((run) => {
                    return run.classList.contains("staff-note-viewer-simile") || run.querySelector(
                        ".staff-note-head, .staff-note-viewer-rest-symbol",
                    ) !== null;
                });
        };

        if (key === "ArrowLeft" || key === "ArrowRight") {
            const contentHost = this.eventContainer.querySelector<HTMLElement>("#trackViewerContentHost");
            const scoreElementRegistry = this.scoreElementRegistry;
            const rowLocation = scoreElementRegistry?.getLocation(row);
            if (!contentHost || !scoreElementRegistry || !rowLocation) {
                return undefined;
            }

            const rows = scoreElementRegistry.findElements(ScoreElementKind.TrackRow, undefined, rowLocation.trackId)
                .filter((candidate) => {
                    return contentHost.contains(candidate) && candidate.classList.contains("staff-measure-track-row");
                }).sort((left, right) => {
                    const leftBar = this.scoreElementRegistry?.getLocation(left)?.bar ?? 0;
                    const rightBar = this.scoreElementRegistry?.getLocation(right)?.bar ?? 0;

                    return leftBar - rightBar;
                });

            const rowIndex = rows.indexOf(row);
            const rowRuns = navigableRuns(row);
            const runIndex = rowRuns.indexOf(noteElement);
            const direction = key === "ArrowLeft" ? -1 : 1;

            if (runIndex + direction >= 0 && runIndex + direction < rowRuns.length) {
                return rowRuns[runIndex + direction];
            }

            const adjacentRowIndex = rowIndex + direction;
            if (adjacentRowIndex < 0 || adjacentRowIndex >= rows.length) {
                return undefined;
            }

            const adjacentRuns = navigableRuns(rows[adjacentRowIndex]);
            if (adjacentRuns.length === 0) {
                return undefined;
            }

            return direction < 0 ? adjacentRuns[adjacentRuns.length - 1] : adjacentRuns[0];
        }

        const contentHost = this.eventContainer.querySelector<HTMLElement>("#trackViewerContentHost");
        const scoreElementRegistry = this.scoreElementRegistry;
        const rowLocation = scoreElementRegistry?.getLocation(row);
        if (!contentHost || !scoreElementRegistry || !rowLocation) {
            return undefined;
        }

        const rows = scoreElementRegistry.findElements(ScoreElementKind.TrackRow, rowLocation.bar)
            .filter((candidate) => {
                return contentHost.contains(candidate) && candidate.classList.contains("staff-measure-track-row");
            });
        const rowIndex = rows.indexOf(row);
        const direction = key === "ArrowUp" ? -1 : 1;
        const adjacentRowIndex = rowIndex + direction;
        if (adjacentRowIndex < 0 || adjacentRowIndex >= rows.length) {
            return undefined;
        }

        const adjacentRuns = navigableRuns(rows[adjacentRowIndex]);
        if (adjacentRuns.length === 0) {
            return undefined;
        }

        // Match the glyph whose actual horizontal position is closest to the source glyph, not
        // the run whose slot starts closest. Note glyphs sit at their onset + half a step while
        // rest glyphs are centred in their slot, so the run's left edge is a poor proxy.
        const cursorX = this.staffRunGlyphCenterX(noteElement);

        return adjacentRuns.reduce((closest, run) => {
            const closestDistance = Math.abs(this.staffRunGlyphCenterX(closest) - cursorX);
            const runDistance = Math.abs(this.staffRunGlyphCenterX(run) - cursorX);

            return runDistance < closestDistance ? run : closest;
        });
    }

    private findArrowTarget(noteElement: HTMLElement, key: string): HTMLElement | undefined {
        const row = noteElement.closest<HTMLElement>(".grid-measure-row");
        if (!row) {
            return undefined;
        }

        const cells = (): HTMLElement[] => {
            return [...row.querySelectorAll<HTMLElement>(".note-viewer, .grid-simile-overlay")];
        };

        if (key === "ArrowLeft" || key === "ArrowRight") {
            const contentHost = this.eventContainer.querySelector<HTMLElement>("#trackViewerContentHost");
            const scoreElementRegistry = this.scoreElementRegistry;
            const rowLocation = scoreElementRegistry?.getLocation(row);
            if (!contentHost || !scoreElementRegistry || !rowLocation) {
                return undefined;
            }

            const rows = scoreElementRegistry.findElements(ScoreElementKind.TrackRow, undefined, rowLocation.trackId)
                .filter((candidate) => {
                    return contentHost.contains(candidate) && candidate.classList.contains("grid-measure-row");
                }).sort((left, right) => {
                    const leftBar = this.scoreElementRegistry?.getLocation(left)?.bar ?? 0;
                    const rightBar = this.scoreElementRegistry?.getLocation(right)?.bar ?? 0;

                    return leftBar - rightBar;
                });
            const rowIndex = rows.indexOf(row);
            const rowCells = cells();
            const cellIndex = rowCells.indexOf(noteElement);
            const direction = key === "ArrowLeft" ? -1 : 1;

            if (cellIndex + direction >= 0 && cellIndex + direction < rowCells.length) {
                return rowCells[cellIndex + direction];
            }

            const adjacentRowIndex = rowIndex + direction;
            if (adjacentRowIndex < 0 || adjacentRowIndex >= rows.length) {
                return undefined;
            }

            const adjacentRow = rows[adjacentRowIndex];

            const adjacentCells = [...adjacentRow.querySelectorAll<HTMLElement>(
                ".note-viewer, .grid-simile-overlay",
            )];
            if (adjacentCells.length === 0) {
                return undefined;
            }

            if (direction < 0) {
                return adjacentCells[adjacentCells.length - 1];
            }

            return adjacentCells[0];
        }

        const contentHost = this.eventContainer.querySelector<HTMLElement>("#trackViewerContentHost");
        const scoreElementRegistry = this.scoreElementRegistry;
        const rowLocation = scoreElementRegistry?.getLocation(row);
        if (!contentHost || !scoreElementRegistry || !rowLocation) {
            return undefined;
        }

        const rows = scoreElementRegistry.findElements(ScoreElementKind.TrackRow, rowLocation.bar)
            .filter((candidate) => {
                return contentHost.contains(candidate) && candidate.classList.contains("grid-measure-row");
            });
        const rowIndex = rows.indexOf(row);
        const direction = key === "ArrowUp" ? -1 : 1;
        const adjacentRowIndex = rowIndex + direction;
        if (adjacentRowIndex < 0 || adjacentRowIndex >= rows.length) {
            return undefined;
        }

        const adjacentRow = rows[adjacentRowIndex];

        const adjacentCells = [...adjacentRow.querySelectorAll<HTMLElement>(".note-viewer, .grid-simile-overlay")];

        if (adjacentCells.length === 0) {
            return undefined;
        }

        const cursorX = noteElement.getBoundingClientRect().left;
        const cellAtCursor = adjacentCells.find((cell) => {
            const cellRect = cell.getBoundingClientRect();

            return cursorX >= cellRect.left && cursorX < cellRect.right;
        });
        if (cellAtCursor) {
            return cellAtCursor;
        }

        return adjacentCells.reduce((closest, cell) => {
            const closestDistance = Math.abs(closest.getBoundingClientRect().left - cursorX);
            const cellDistance = Math.abs(cell.getBoundingClientRect().left - cursorX);

            return cellDistance < closestDistance ? cell : closest;
        });
    }

    private cancelDrag(): void {
        const wasSelectionGesture = this.selectionGestureActive;
        this.selectionGestureActive = false;
        this.isDragging = false;
        this.dragPending = false;
        this.stopAutoScroll();
        this.removeRectElement();

        if (this.horizontalScrollHost) {
            this.horizontalScrollHost.removeEventListener("scroll", this.handleScroll);
            this.startScrollLeft = 0;
            this.startScrollTop = 0;
        }

        if (this.verticalScrollHost && this.verticalScrollHost !== this.horizontalScrollHost) {
            this.verticalScrollHost.removeEventListener("scroll", this.handleScroll);
            this.startVerticalScrollTop = 0;
        }

        if (this.captureElement) {
            this.captureElement.removeEventListener("pointermove", this.handlePointerMove);
            this.captureElement.removeEventListener("pointerup", this.handlePointerUp);
            this.captureElement.removeEventListener("lostpointercapture", this.handlePointerUp);
            this.captureElement = undefined;
        }

        if (wasSelectionGesture) {
            this.manager.finishSelection();
            void requisitions.execute("selectionGestureChanged", false);
        }
    }

    /**
     * Starts, updates or stops auto-scroll based on the pointer's distance from the scroll host edges.
     * The further the pointer is outside the host, the faster the scroll speed.
     *
     * @param clientX The current pointer X position in viewport coordinates.
     * @param clientY The current pointer Y position in viewport coordinates.
     */
    private updateAutoScroll(clientX: number, clientY: number): void {
        if (!this.horizontalScrollHost && !this.verticalScrollHost) {
            return;
        }

        const edgeThreshold = 10;
        let scrollDX = 0;
        let scrollDY = 0;

        // Horizontal auto-scroll on the horizontal host.
        if (this.horizontalScrollHost) {
            const hostRect = this.horizontalScrollHost.getBoundingClientRect();
            const distLeft = clientX - hostRect.left;
            const distRight = hostRect.right - clientX;

            if (distLeft < edgeThreshold) {
                scrollDX = -Math.max(1, Math.ceil((edgeThreshold - distLeft) / 2));
            } else if (distRight < edgeThreshold) {
                scrollDX = Math.max(1, Math.ceil((edgeThreshold - distRight) / 2));
            }
        }

        // Vertical auto-scroll on the vertical host.
        const verticalHost = this.verticalScrollHost ?? this.horizontalScrollHost;
        if (verticalHost) {
            const hostRect = verticalHost.getBoundingClientRect();
            const distTop = clientY - hostRect.top;
            const distBottom = hostRect.bottom - clientY;

            if (distTop < edgeThreshold) {
                scrollDY = -Math.max(1, Math.ceil((edgeThreshold - distTop) / 2));
            } else if (distBottom < edgeThreshold) {
                scrollDY = Math.max(1, Math.ceil((edgeThreshold - distBottom) / 2));
            }
        }

        this.autoScrollDX = scrollDX;
        this.autoScrollDY = scrollDY;

        if (scrollDX !== 0 || scrollDY !== 0) {
            this.autoScrollTimer ??= setInterval(() => {
                const horizontal = this.horizontalScrollHost;
                if (this.autoScrollDX !== 0 && horizontal) {
                    horizontal.scrollBy(this.autoScrollDX / ScoreElementRegistry.zoomScaleOf(horizontal), 0);
                }

                if (this.autoScrollDY !== 0) {
                    const vertical = this.verticalScrollHost ?? this.horizontalScrollHost;
                    if (vertical) {
                        vertical.scrollBy(0, this.autoScrollDY / ScoreElementRegistry.zoomScaleOf(vertical));
                    }
                }
            }, 16);
        } else {
            this.stopAutoScroll();
        }
    }

    private stopAutoScroll(): void {
        if (this.autoScrollTimer) {
            clearInterval(this.autoScrollTimer);
            this.autoScrollTimer = undefined;
            this.autoScrollDX = 0;
            this.autoScrollDY = 0;
        }
    }

    private createRectElement(x: number, y: number): void {
        this.removeRectElement();

        const rect = document.createElement("div");
        rect.className = selectionRectClass;
        rect.style.left = `${x}px`;
        rect.style.top = `${y}px`;
        rect.style.width = "0px";
        rect.style.height = "0px";

        document.body.appendChild(rect);
        this.rectElement = rect;
    }

    private updateRectElement(currentX: number, currentY: number): void {
        if (!this.rectElement) {
            return;
        }

        const left = Math.min(this.startX, currentX);
        const top = Math.min(this.startY, currentY);
        const width = Math.abs(currentX - this.startX);
        const height = Math.abs(currentY - this.startY);

        this.rectElement.style.left = `${left}px`;
        this.rectElement.style.top = `${top}px`;
        this.rectElement.style.width = `${width}px`;
        this.rectElement.style.height = `${height}px`;
    }

    private removeRectElement(): void {
        if (this.rectElement) {
            this.rectElement.remove();
            this.rectElement = undefined;
        }
    }

    private handleSelectionChanged = (): Promise<boolean> => {
        this.updateTrackViewerOverlays();

        return Promise.resolve(true);
    };

    /**
     * The staff view renders a window of measures, so measures arrive and leave while scrolling. Their
     * decoration is redone in the same task in which they were mounted, which is what keeps the overlay from
     * trailing behind the measures.
     *
     * @returns A promise that resolves when the decoration was redrawn.
     */
    private handleStaffWindowChanged = (): Promise<boolean> => {
        this.updateTrackViewerOverlays();

        return Promise.resolve(true);
    };

    /**
     * Redraws the decoration after rendered notes moved: a track change, a finished edit, a restored snapshot,
     * or a measure layout change. The redraw waits a frame, so it reads the laid-out geometry.
     *
     * @returns A promise that resolves when the redraw was scheduled.
     */
    private scheduleOverlayRefresh = (): Promise<boolean> => {
        if (this.selectionRefreshFrame !== undefined) {
            cancelAnimationFrame(this.selectionRefreshFrame);
        }

        this.selectionRefreshFrame = requestAnimationFrame(() => {
            this.selectionRefreshFrame = undefined;
            this.updateTrackViewerOverlays();
        });

        return Promise.resolve(true);
    };

    private handleEditModeChanged = (enabled: boolean): Promise<boolean> => {
        this.requestedEditMode = enabled;
        this.refreshEditState();

        return Promise.resolve(true);
    };

    private handleZenModeChanged = (enabled: boolean): Promise<boolean> => {
        this.zenMode = enabled;
        this.cancelDrag();
        this.refreshEditState();

        return Promise.resolve(true);
    };

    private refreshEditState(): void {
        this.updateTrackViewerOverlays();
    }

    private handleEntryModeChanged = (mode: EditEntryMode): Promise<boolean> => {
        this.entryMode = mode;
        this.updateTrackViewerOverlays();

        return Promise.resolve(true);
    };

    /**
     * Renders selection decoration as absolutely-positioned overlay divs inside
     * {@link trackViewerDecorationOverlay}. Adjacent selection rects are merged:
     * contiguous notes within the same bar×track form one overlay; track-pieces
     * merge vertically (consecutive tracks) and horizontally (consecutive bars);
     * whole-track selections merge across consecutive tracks; whole-measure
     * selections merge across consecutive bars.
     */
    private updateTrackViewerOverlays(): void {
        const overlayContainer = this.eventContainer.querySelector<HTMLElement>(
            "#trackViewerDecorationOverlay",
        );
        if (!overlayContainer) {
            return;
        }

        // Remove all existing selection overlays.
        overlayContainer.querySelectorAll(`.${selectionOverlayClass}`).forEach((el) => {
            el.remove();
        });
        const cursor = this.getSelectionCursor(overlayContainer);
        cursor.style.display = "none";

        // Clear any legacy note CSS highlights.
        const contentHost = this.eventContainer.querySelector<HTMLElement>("#trackViewerContentHost");
        if (contentHost) {
            contentHost.querySelectorAll(`.selected, .${noteSelectedClass}`).forEach((el) => {
                el.classList.remove("selected", noteSelectedClass);
            });
        }

        if (this.zenMode || (this.manager.currentSelection.size === 0 && this.manager.currentCursor === undefined)) {
            return;
        }

        if (!contentHost) {
            return;
        }

        const containerRect = overlayContainer.getBoundingClientRect();

        // Measure the actual zoom factor from the DOM: offsetWidth gives CSS pixels,
        // getBoundingClientRect().width gives viewport pixels (post-zoom). The ratio is
        // the effective zoom factor, which is more reliable than parsing style.zoom.
        const cssW = contentHost.offsetWidth;
        const viewportW = contentHost.getBoundingClientRect().width;
        this.zoomFactor = cssW > 0 ? viewportW / cssW : 1;

        const cursorEntry = this.manager.currentCursor;
        if (cursorEntry !== undefined) {
            const rect = this.findNoteCursorRect(cursorEntry, this.isStaffView());
            if (rect !== undefined) {
                this.positionSelectionCursor(cursor, containerRect, rect, this.isStaffView() ? -4 : 0);
            }
        }

        // Separate entries by granularity.
        const trackEntries: ISelectionEntry[] = [];
        const measureEntries: ISelectionEntry[] = [];
        const trackPieceEntries: ISelectionEntry[] = [];
        const noteEntries: ISelectionEntry[] = [];

        for (const entry of this.manager.currentSelection.values()) {
            switch (entry.granularity) {
                case SelectionGranularity.Track: {
                    trackEntries.push(entry);

                    break;
                }

                case SelectionGranularity.Measure: {
                    measureEntries.push(entry);

                    break;
                }

                case SelectionGranularity.TrackPiece: {
                    trackPieceEntries.push(entry);

                    break;
                }

                default: {
                    noteEntries.push(entry);
                }
            }
        }

        // Notes / note-groups: merged overlays for contiguous steps within the same bar×track.
        this.renderNoteOverlays(contentHost, overlayContainer, containerRect, noteEntries);

        // Track-pieces: merge vertically (consecutive tracks within a bar) and
        // horizontally (same track across consecutive bars).
        this.renderTrackPieceOverlays(contentHost, overlayContainer, containerRect, trackPieceEntries);

        // Whole-track: merge consecutive track IDs into one tall overlay per group.
        this.renderTrackOverlays(contentHost, overlayContainer, containerRect, trackEntries);

        // Whole-measure: merge consecutive bar numbers into one wide overlay per group.
        this.renderMeasureOverlays(contentHost, overlayContainer, containerRect, measureEntries);
    }

    /**
     * Renders selection decoration for note and note-group entries.
     *
     * - Single notes in staff mode get the {@link noteSelectedClass} CSS class
     *   so that note heads and stems are coloured directly.
     * - Note groups (beamed groups etc.) always use background overlays so they
     *   are visually distinct from individually selected notes.
     * - In grid mode all entries use background overlays.
     *
     * @param contentHost The host element containing the track rows.
     * @param overlayContainer The container to append overlays to.
     * @param containerRect The overlay container's bounding rect.
     * @param entries The note/note-group selection entries to render.
     */
    private renderNoteOverlays(contentHost: HTMLElement, overlayContainer: HTMLElement,
        containerRect: DOMRect, entries: ISelectionEntry[]): void {
        if (entries.length === 0) {
            return;
        }

        const cursor = this.getSelectionCursor(overlayContainer);

        // Separate single-note from note-group entries.
        const singleNotes: ISelectionEntry[] = [];
        const noteGroups: ISelectionEntry[] = [];

        for (const entry of entries) {
            if (entry.granularity === SelectionGranularity.NoteGroup) {
                noteGroups.push(entry);
            } else {
                singleNotes.push(entry);
            }
        }

        let firstElements: HTMLElement[] = [];
        for (const entry of [...singleNotes, ...noteGroups]) {
            firstElements = this.findNoteElements(entry);
            if (firstElements.length > 0) {
                break;
            }
        }

        const isStaffMode = firstElements.length > 0
            && firstElements[0].classList.contains(staffNoteRunClass);

        // Position the cursor directly before a single selected note in both view modes.
        if (singleNotes.length === 1 && this.manager.currentSelection.size === 1
            && this.manager.currentCursor === undefined) {
            const rect = this.findNoteCursorRect(singleNotes[0], isStaffMode);
            if (rect) {
                this.positionSelectionCursor(cursor, containerRect, rect, isStaffMode ? -4 : 0);
            }
        }

        // Insert mode decorates nothing but the cursor: the addressed element marks where the next entry
        // lands, it is not selected.
        if (this.showsCursorOnly) {
            return;
        }

        // Single notes in staff mode: apply CSS class for head/stem colouring.
        if (isStaffMode && singleNotes.length > 0) {
            for (const entry of singleNotes) {
                const elements = this.findNoteElements(entry);
                for (const el of elements) {
                    el.classList.add(noteSelectedClass);
                }
            }
        }

        // Note groups and grid-mode single notes: use background overlays.
        if (isStaffMode) {
            // Staff-mode note groups: query the row directly and create one
            // merged overlay per group from all run elements in the step range,
            // shifted up so the overlay sits near the tuplet bracket, not at note level.
            //
            // Runs have flex:1-1-0 so they stretch — we use the runs for gap-free
            // coverage between adjacent steps but narrow the left/right edges to the
            // inner note-content elements so the overlay hugs the actual note symbols.
            const contentSelector = [
                ".staff-note-head",
                ".staff-note-viewer-rest-symbol",
            ].join(", ");

            for (const entry of noteGroups) {
                const runs = this.elementsOf(entry, ScoreElementKind.StaffRun);

                if (runs.length === 0) {
                    continue;
                }

                // Shared row geometry includes the ink and marks of every note, so the group overlay uses the row's
                // full height.
                const row = runs[0].closest<HTMLElement>(".staff-measure-track-row");
                if (row === null) {
                    continue;
                }

                const rowRect = row.getBoundingClientRect();

                // Compute the union rect of all runs (gap-free horizontal coverage).
                let minLeft = Infinity;
                let maxRight = -Infinity;

                for (const run of runs) {
                    const runRect = run.getBoundingClientRect();

                    if (runRect.left < minLeft) {
                        minLeft = runRect.left;
                    }

                    if (runRect.right > maxRight) {
                        maxRight = runRect.right;
                    }
                }

                // Narrow left edge to the first run's inner content, with a staff space of padding but
                // never beyond the run's own bounding box.
                const firstContent = runs[0].querySelector<HTMLElement>(contentSelector);
                if (firstContent) {
                    const firstRect = firstContent.getBoundingClientRect();
                    minLeft = Math.max(minLeft, firstRect.left - (staffSpacePx * this.zoomFactor));
                }

                // Narrow right edge to the last run's inner content.
                const lastContent = runs[runs.length - 1].querySelector<HTMLElement>(contentSelector);
                if (lastContent) {
                    const lastRect = lastContent.getBoundingClientRect();
                    maxRight = lastRect.right + (2 * this.zoomFactor);
                }

                // Convert viewport-pixel deltas to CSS pixels, which the overlay container is laid out in.
                const z = this.zoomFactor;

                // The band marks the group a little wider than its content, so a group whose notes reach its
                // edges still reads as marked.
                const bandWidth = 5;

                this.createOverlay(overlayContainer, {
                    x: (minLeft - containerRect.left) / z,
                    y: (rowRect.top - containerRect.top) / z,
                    width: ((maxRight - minLeft) / z) + bandWidth,
                    height: rowRect.height / z,
                });
            }

            return;
        }

        // Grid mode: group by track, then sort by bar and cell so adjacent bars can merge.
        const located: ILocatedEntry[] = [];
        for (const entry of entries) {
            const { target } = entry;
            if (!addressesNoteCells(target)) {
                continue;
            }

            const coordinates = SelectionSerializer.coordinatesOf(entry);
            const start = coordinates.start ?? measureStart;
            const firstCell = SelectionSerializer.cellOf(start, target.measure);
            const coveredCells = SelectionSerializer.cellOf(coordinates.end ?? start, target.measure);

            located.push({
                entry,
                coordinates,
                firstCell,
                lastCell: Math.max(firstCell, coveredCells - 1),
                slot: SelectionSerializer.addressesSubdivisionSlot(target),
            });
        }

        const byTrack = new Map<number, ILocatedEntry[]>();
        for (const item of located) {
            let list = byTrack.get(item.coordinates.trackId);
            if (!list) {
                list = [];
                byTrack.set(item.coordinates.trackId, list);
            }

            list.push(item);
        }

        const noteOverlayGroups: Array<{ elements: HTMLElement[]; bars: Set<number>; }> = [];

        for (const [, groupEntries] of byTrack) {
            groupEntries.sort((left, right) => {
                return left.coordinates.bar - right.coordinates.bar || left.firstCell - right.firstCell;
            });

            let groupElements: HTMLElement[] = [];
            let lastEndCell: number | undefined;
            let lastBar: number | undefined;
            let groupBars = new Set<number>();
            let groupSubdivision: HTMLElement | undefined;

            for (const item of groupEntries) {
                const { coordinates } = item;
                const elements = this.gridNoteElements(item);
                if (elements.length === 0) {
                    continue;
                }

                const subdivision = item.slot
                    ? elements[0].closest<HTMLElement>(".subdivision") ?? undefined
                    : undefined;
                const isSameSubdivision = subdivision !== undefined && subdivision === groupSubdivision;
                const isContiguous = lastEndCell !== undefined && item.firstCell === lastEndCell + 1;
                const isAdjacentBar = lastBar !== undefined && coordinates.bar === lastBar + 1;
                const isAdjacentSubdivision = (groupSubdivision !== undefined || subdivision !== undefined)
                    && this.areSelectionBlocksAdjacent(groupElements, elements);

                if (groupElements.length > 0 && !isSameSubdivision && !isContiguous
                    && !isAdjacentBar && !isAdjacentSubdivision) {
                    noteOverlayGroups.push({ elements: groupElements, bars: groupBars });
                    groupElements = [];
                    groupBars = new Set<number>();
                }

                groupElements.push(...elements);
                lastEndCell = item.lastCell;
                lastBar = coordinates.bar;
                groupBars.add(coordinates.bar);
                groupSubdivision = subdivision;
            }

            if (groupElements.length > 0) {
                noteOverlayGroups.push({ elements: groupElements, bars: groupBars });
            }
        }

        // Merge groups that cover the same horizontal selection range in adjacent tracks.
        // This keeps partial track-piece selections as one rectangular overlay.
        noteOverlayGroups.sort((first, second) => {
            const firstRect = first.elements[0].getBoundingClientRect();
            const secondRect = second.elements[0].getBoundingClientRect();

            return firstRect.top - secondRect.top || firstRect.left - secondRect.left;
        });

        const mergedGroups: Array<{ elements: HTMLElement[]; bars: Set<number>; }> = [];
        for (const group of noteOverlayGroups) {
            const previous = mergedGroups.at(-1);
            const sharesBar = [...group.bars].some((bar) => {
                return previous?.bars.has(bar) ?? false;
            });

            if (previous && sharesBar
                && this.areSelectionGroupsVerticallyAdjacent(previous.elements, group.elements)) {
                previous.elements.push(...group.elements);
                for (const bar of group.bars) {
                    previous.bars.add(bar);
                }
            } else {
                mergedGroups.push({ elements: [...group.elements], bars: new Set(group.bars) });
            }
        }

        for (const group of mergedGroups) {
            this.createMergedOverlay(overlayContainer, containerRect, group.elements);
        }
    }

    private areSelectionGroupsVerticallyAdjacent(first: HTMLElement[], second: HTMLElement[]): boolean {
        if (first.length === 0 || second.length === 0) {
            return false;
        }

        let firstLeft = Infinity;
        let firstRight = -Infinity;
        let secondLeft = Infinity;
        let secondRight = -Infinity;
        const firstRows = new Set<HTMLElement>();
        const secondRows = new Set<HTMLElement>();

        for (const element of first) {
            const raw = element.getBoundingClientRect();
            firstLeft = Math.min(firstLeft, raw.left);
            firstRight = Math.max(firstRight, raw.right);
            const row = element.closest<HTMLElement>(".grid-measure-row");
            if (row) {
                firstRows.add(row);
            }
        }

        for (const element of second) {
            const raw = element.getBoundingClientRect();
            secondLeft = Math.min(secondLeft, raw.left);
            secondRight = Math.max(secondRight, raw.right);
            const row = element.closest<HTMLElement>(".grid-measure-row");
            if (row) {
                secondRows.add(row);
            }
        }

        const horizontalOverlap = secondRight >= firstLeft && secondLeft <= firstRight;
        if (!horizontalOverlap) {
            return false;
        }

        for (const firstRow of firstRows) {
            const firstLocation = this.scoreElementRegistry?.getLocation(firstRow);
            if (!firstLocation) {
                continue;
            }

            const rows = this.scoreElementRegistry?.findElements(ScoreElementKind.TrackRow, firstLocation.bar)
                .filter((candidate) => {
                    return candidate.classList.contains("grid-measure-row");
                }) ?? [];

            const firstIndex = rows.indexOf(firstRow);
            for (const secondRow of secondRows) {
                const secondLocation = this.scoreElementRegistry?.getLocation(secondRow);
                if (secondLocation?.bar === firstLocation.bar && Math.abs(firstIndex - rows.indexOf(secondRow)) === 1) {
                    return true;
                }
            }
        }

        return false;
    }

    private areSelectionBlocksAdjacent(groupElements: HTMLElement[], nextElements: HTMLElement[]): boolean {
        if (groupElements.length === 0 || nextElements.length === 0) {
            return false;
        }

        const groupRight = Math.max(...groupElements.map((element) => {
            return this.getSelectionBlockRect(element).right;
        }));
        const nextLeft = Math.min(...nextElements.map((element) => {
            return this.getSelectionBlockRect(element).left;
        }));

        return nextLeft <= groupRight + 2;
    }

    private getSelectionBlockRect(element: HTMLElement): DOMRect {
        const row = element.closest<HTMLElement>(".grid-measure-row");
        const ancestors: HTMLElement[] = [];
        let current = element.parentElement;

        while (current && current !== row) {
            if (current.classList.contains("subdivision")) {
                ancestors.push(current);
            }

            current = current.parentElement;
        }

        const outerSubdivision = ancestors.at(-1);

        return outerSubdivision?.getBoundingClientRect() ?? element.getBoundingClientRect();
    }

    /**
     * Builds the selection target of a rendered cell or run, which the arrow-key cursor addresses.
     *
     * @param element The rendered element the cursor sits on.
     * @param location The element's registered location.
     *
     * @returns The note target, or undefined when the element renders no event of a known measure.
     */
    private noteTargetOf(element: HTMLElement, location: IScoreElementLocation): ISelectionTarget | undefined {
        const event = this.scoreElementRegistry?.getTarget(element);
        const measure = location.measure;

        if (measure?.simile) {
            return { granularity: SelectionGranularity.TrackPiece, measure, track: measure.track };
        }

        return event === undefined || !("duration" in event) || measure === undefined
            ? undefined
            : { granularity: SelectionGranularity.Note, measure, event, start: location.start };
    }

    /**
     * Resolves the rendered grid cells a grid selection entry covers. An entry can span several
     * cells when a selection rectangle crosses a single longer event, so every cell of its range is
     * drawn, not just the cell carrying the entry's start.
     *
     * @param item The located grid entry to resolve.
     *
     * @returns The rendered cells covering the entry, or an empty array when none are found.
     */
    private gridNoteElements(item: ILocatedEntry): HTMLElement[] {
        if (item.slot || this.scoreElementRegistry === undefined
            || !addressesNoteCells(item.entry.target)) {
            return this.findNoteElements(item.entry);
        }

        const { target } = item.entry;
        const measure = target.measure;
        const stepsPerBar = StepGrid.stepsPerBarOfMeter(measure.meter);
        const elements: HTMLElement[] = [];
        for (let step = item.firstCell; step <= item.lastCell; step++) {
            const start = reduceFraction(step, stepsPerBar);
            const element = this.scoreElementRegistry.findPositionElement(measure.number, measure.track.id,
                ScoreElementKind.GridCell, undefined, start);
            if (element !== undefined) {
                elements.push(element);
            }
        }

        return elements.length > 0 ? elements : this.findNoteElements(item.entry);
    }

    /**
     * Finds the DOM element(s) for a note or note-group selection entry.
     * For note groups that span a step range all elements in the range are returned
     * so the overlay covers the full width of the group.
     *
     * @param entry The selection entry identifying the note or group.
     *
     * @returns The matching elements, or an empty array if none found.
     */
    private findNoteElements(entry: ISelectionEntry): HTMLElement[] {
        const { target } = entry;
        if (target.granularity === SelectionGranularity.TrackPiece && target.measure.simile) {
            return this.elementsOf(entry).filter((element) => {
                return element.classList.contains("staff-note-viewer-simile")
                    || element.classList.contains("grid-simile-overlay");
            });
        }

        return this.elementsOf(entry);
    }

    /**
     * Builds the selection target of a rendered cell or run, which the arrow-key cursor addresses.
     *
    /**
     * Resolves the rendered elements a selection entry refers to.
     *
     * @param entry The selection entry to resolve.
     * @param kind Optional rendered kind to restrict the result to.
     *
     * @returns The matching elements, or an empty array if none are rendered.
     */
    private elementsOf(entry: ISelectionEntry, kind?: ScoreElementKind): HTMLElement[] {
        const registry = this.scoreElementRegistry;
        if (!registry) {
            return [];
        }

        return registry.findTargetElements(entry.target, kind);
    }

    /**
     * Computes the rectangle that should anchor the selection cursor for a single note.
     * In grid mode this is the note cell. In staff mode the horizontal position comes from the
     * note/rest symbol while the vertical position comes from the note's slot, so the cursor stays
     * put when notes on different staff lines are selected.
     *
     * @param entry The selection entry identifying the note or group.
     * @param isStaffMode Whether the arrangement is rendered in staff mode.
     *
     * @returns The cursor anchor rectangle, or undefined if none found.
     */
    private findNoteCursorRect(entry: ISelectionEntry,
        isStaffMode: boolean): DOMRect | undefined {
        const elements = this.findNoteElements(entry);
        if (elements.length === 0) {
            return undefined;
        }

        const noteElement = elements[0];
        if (!isStaffMode) {
            return noteElement.getBoundingClientRect();
        }

        const symbol = this.glyphElement(noteElement);
        if (!symbol) {
            return noteElement.getBoundingClientRect();
        }

        const runRect = noteElement.getBoundingClientRect();
        const symbolRect = symbol.getBoundingClientRect();

        // The stem of a note needs room above its line and its head room below it, so the cursor spans that
        // box instead of the head's ink. Its line is the middle of the run, which the viewer draws its line
        // on, so the cursor stays put when notes on different staff lines are selected.
        const lineY = runRect.top + (runRect.height / 2);
        const baseTranslateY = 8;
        const top = lineY - baseTranslateY - (staffNoteBoxHeight / 2);

        return new DOMRect(symbolRect.left, top, symbolRect.width, staffNoteBoxHeight);
    }

    /**
     * @param run The staff note or rest run element.
     *
     * @returns The element that is drawn at the glyph's place: a note's head, whose box is its ink, or a
     * rest's symbol.
     */
    private glyphElement(run: HTMLElement): HTMLElement | null {
        return run.querySelector<HTMLElement>(
            ".staff-note-head, .staff-note-viewer-rest-symbol, .staff-note-viewer-simile > *",
        );
    }

    /**
     * Returns the horizontal centre of a staff run's glyph. Notes sit at their onset + half a step
     * while rests are centred in their slot, so the run's own left edge is not a reliable anchor.
     *
     * @param run The staff note or rest run element.
     *
     * @returns The glyph centre in viewport pixels.
     */
    private staffRunGlyphCenterX(run: HTMLElement): number {
        const symbol = this.glyphElement(run);
        const rect = (symbol ?? run).getBoundingClientRect();

        return rect.left + (rect.width / 2);
    }

    /**
     * Renders merged overlays for track-piece selections. Within each bar consecutive
     * track rows are merged vertically; the resulting per-bar groups are then merged
     * horizontally when the same track set appears in consecutive bars.
     *
     * @param contentHost The host element containing the track rows.
     * @param overlayContainer The container to append overlays to.
     * @param containerRect The overlay container's bounding rect.
     * @param entries The track-piece selection entries to render.
     */
    private renderTrackPieceOverlays(contentHost: HTMLElement, overlayContainer: HTMLElement,
        containerRect: DOMRect, entries: ISelectionEntry[]): void {
        if (entries.length === 0) {
            return;
        }

        // 1. Group entries by bar.
        const byBar = new Map<number, Set<number>>();
        for (const entry of entries) {
            const coordinates = SelectionSerializer.coordinatesOf(entry);

            let trackIds = byBar.get(coordinates.bar);
            if (!trackIds) {
                trackIds = new Set();
                byBar.set(coordinates.bar, trackIds);
            }

            trackIds.add(coordinates.trackId);
        }

        // 2. Within each bar, merge consecutive tracks into per-bar groups.
        //    Each group is: { bar, firstTrack, lastTrack, elements }.
        interface IBarGroup {
            bar: number;
            firstTrack: number;
            lastTrack: number;
            elements: HTMLElement[];
        }

        const barGroups: IBarGroup[] = [];

        for (const [bar, selectedTrackIds] of byBar) {
            const rows = this.scoreElementRegistry?.findElements(ScoreElementKind.TrackRow, bar) ?? [];
            const rowData: Array<{ trackId: number; el: HTMLElement; }> = [];

            for (const row of rows) {
                const location = this.scoreElementRegistry?.getLocation(row);
                if (!contentHost.contains(row) || !location) {
                    continue;
                }

                rowData.push({ trackId: location.trackId, el: row });
            }

            // Group consecutive selected tracks within this bar.
            let group: HTMLElement[] = [];
            let groupTrackIds: number[] = [];

            for (const { trackId, el } of rowData) {
                if (selectedTrackIds.has(trackId)) {
                    group.push(el);
                    groupTrackIds.push(trackId);
                } else if (group.length > 0) {
                    barGroups.push({
                        bar,
                        firstTrack: groupTrackIds[0],
                        lastTrack: groupTrackIds[groupTrackIds.length - 1],
                        elements: group,
                    });
                    group = [];
                    groupTrackIds = [];
                }
            }

            if (group.length > 0) {
                barGroups.push({
                    bar,
                    firstTrack: groupTrackIds[0],
                    lastTrack: groupTrackIds[groupTrackIds.length - 1],
                    elements: group,
                });
            }
        }

        if (barGroups.length === 0) {
            return;
        }

        // 3. Merge across consecutive bars: groups that share the same [firstTrack, lastTrack]
        //    in consecutive bars are merged horizontally.
        barGroups.sort((a, b) => {
            return a.bar - b.bar || a.firstTrack - b.firstTrack;
        });

        const merged: IBarGroup[] = [];
        let current = barGroups[0];

        for (let i = 1; i < barGroups.length; i++) {
            const next = barGroups[i];
            if (next.bar === current.bar + 1
                && next.firstTrack === current.firstTrack
                && next.lastTrack === current.lastTrack) {
                // Extend: collect elements from the next bar too.
                current.elements.push(...next.elements);
            } else {
                merged.push(current);
                current = next;
            }
        }

        merged.push(current);

        // 4. Create overlays. Track pieces stay within the row and the margin below it (no upward offset),
        //    so they don't overlap the accent zone of the track above. The bottom edge runs through that
        //    margin, matching whole-track overlays.
        for (const group of merged) {
            this.createMergedOverlay(overlayContainer, containerRect, group.elements, 0, 0, barlineOverlayReach);
        }
    }

    /**
     * Renders merged overlays for whole-track selections. Tracks that are visually
     * consecutive in DOM order are merged into one tall overlay per contiguous block,
     * regardless of gaps in track IDs.
     *
     * @param contentHost The host element containing the track rows.
     * @param overlayContainer The container to append overlays to.
     * @param containerRect The overlay container's bounding rect.
     * @param entries The whole-track selection entries to render.
     */
    private renderTrackOverlays(contentHost: HTMLElement, overlayContainer: HTMLElement,
        containerRect: DOMRect, entries: ISelectionEntry[]): void {
        if (entries.length === 0) {
            return;
        }

        const selectedTrackIds = new Set(entries.map((entry) => {
            return SelectionSerializer.trackOf(entry).id;
        }));

        // Iterate through registered rows of bar 1 in DOM order. Consecutive rows whose
        // track ID is selected form a group; unselected rows break the group.
        const firstBarRows = this.scoreElementRegistry?.findElements(ScoreElementKind.TrackRow, 1) ?? [];
        const groups: number[][] = [];
        let group: number[] = [];

        for (const row of firstBarRows) {
            const location = this.scoreElementRegistry?.getLocation(row);
            if (!contentHost.contains(row) || !location) {
                continue;
            }

            if (selectedTrackIds.has(location.trackId)) {
                group.push(location.trackId);
            } else if (group.length > 0) {
                groups.push(group);
                group = [];
            }
        }

        if (group.length > 0) {
            groups.push(group);
        }

        for (const trackIds of groups) {
            const elements: HTMLElement[] = [];
            for (const trackId of trackIds) {
                elements.push(...(this.scoreElementRegistry?.findElements(
                    ScoreElementKind.TrackRow, undefined, trackId,
                ).filter((element) => {
                    return contentHost.contains(element);
                }) ?? []));
            }

            if (elements.length > 0) {
                this.createMergedOverlay(overlayContainer, containerRect, elements, 0, 0, barlineOverlayReach);
            }
        }
    }

    /**
     * Renders merged overlays for whole-measure selections. Bars that are visually
     * consecutive in DOM order are merged into one wide overlay per contiguous block,
     * regardless of gaps in bar numbers.
     *
     * @param contentHost The host element containing the track rows.
     * @param overlayContainer The container to append overlays to.
     * @param containerRect The overlay container's bounding rect.
     * @param entries The whole-measure selection entries to render.
     */
    private renderMeasureOverlays(contentHost: HTMLElement, overlayContainer: HTMLElement,
        containerRect: DOMRect, entries: ISelectionEntry[]): void {
        if (entries.length === 0) {
            return;
        }

        const selectedBars = new Set(entries.map((entry) => {
            return SelectionSerializer.coordinatesOf(entry).bar;
        }));

        // Iterate through registered bar containers in DOM order.
        const barElements = this.scoreElementRegistry?.findElements(ScoreElementKind.BarContainer)
            .filter((element) => {
                return contentHost.contains(element);
            }) ?? [];
        const groups: number[][] = [];
        let group: number[] = [];

        for (const el of barElements) {
            const location = this.scoreElementRegistry?.getLocation(el);
            if (!location) {
                continue;
            }

            const { bar } = location;

            if (selectedBars.has(bar)) {
                group.push(bar);
            } else if (group.length > 0) {
                groups.push(group);
                group = [];
            }
        }

        if (group.length > 0) {
            groups.push(group);
        }

        for (const barNumbers of groups) {
            const elements: HTMLElement[] = [];
            for (const bar of barNumbers) {
                elements.push(...(this.scoreElementRegistry?.findElements(ScoreElementKind.BarContainer, bar)
                    .filter((element) => {
                        return contentHost.contains(element);
                    }) ?? []));
            }

            if (elements.length > 0) {
                const rect = this.computeElementsRect(elements, containerRect);

                // A measure overlay covers exactly the track pieces it decorates: the first row's top edge to
                // the last row's bottom edge (its margin included) and the first row's left edge to the last
                // row's right edge. The left edge sits behind the column's padding, so the overlay keeps clear
                // of the time signature. The grid view has no staff rows and keeps the column's bounds.
                const rows = this.measureRowsOf(contentHost, barNumbers);
                if (rows.length > 0) {
                    const rowsRect = this.computeElementsRect(rows, containerRect);
                    rect.x = rowsRect.x;
                    rect.y = rowsRect.y;
                    rect.width = rowsRect.width;
                    rect.height = rowsRect.height;
                } else {
                    rect.x += 4;
                    rect.width -= 8;
                }

                this.createOverlay(overlayContainer, rect);
            }
        }
    }

    /**
     * Collects the rendered track rows of the given bars, in the staff view only.
     *
     * @param contentHost The host element containing the track rows.
     * @param barNumbers The measures whose rows to collect.
     *
     * @returns The rows in DOM order, or an empty array in the grid view.
     */
    private measureRowsOf(contentHost: HTMLElement, barNumbers: number[]): HTMLElement[] {
        if (!this.isStaffView()) {
            return [];
        }

        const rows: HTMLElement[] = [];
        for (const bar of barNumbers) {
            rows.push(...(this.scoreElementRegistry?.findElements(ScoreElementKind.TrackRow, bar)
                .filter((element) => {
                    return contentHost.contains(element);
                }) ?? []));
        }

        return rows;
    }

    private createMergedOverlay(overlayContainer: HTMLElement, containerRect: DOMRect,
        elements: HTMLElement[], offsetY = 0, heightOffset = 0, rightExtension = 0): void {
        let minLeft = Infinity;
        let minTop = Infinity;
        let maxRight = -Infinity;
        let maxBottom = -Infinity;

        // Horizontal bounds use raw element rects to avoid margin-induced over-extension. Vertical bounds use
        // margin-expanded rects, because the margin below a track piece belongs to that piece.
        for (const el of elements) {
            const r = this.computeElementRect(el, containerRect);
            const absTop = r.y + containerRect.top;
            const absBottom = absTop + r.height;

            if (absTop < minTop) {
                minTop = absTop;
            }

            if (absBottom > maxBottom) {
                maxBottom = absBottom;
            }

            const rawRect = el.getBoundingClientRect();
            if (rawRect.left < minLeft) {
                minLeft = rawRect.left;
            }

            if (rawRect.right > maxRight) {
                maxRight = rawRect.right;
            }
        }

        // Convert viewport-pixel deltas to CSS pixels. offsetY/heightOffset/rightExtension are
        // already CSS pixels and must not be divided.
        const z = this.zoomFactor;

        this.createOverlay(overlayContainer, {
            x: (minLeft - containerRect.left) / z,
            y: ((minTop - containerRect.top) / z) + offsetY,
            width: ((maxRight - minLeft) / z) + rightExtension,
            height: ((maxBottom - minTop) / z) + heightOffset,
        });
    }

    /**
     * Computes an element's bounding rect relative to a container, expanded to include margins
     * so that adjacent selection overlays touch without gaps.
     *
     * @param el The element to measure.
     * @param containerRect The container's bounding rect.
     *
     * @returns The expanded rect relative to the container.
     */
    private computeElementRect(el: HTMLElement, containerRect: DOMRect): IRect {
        const elRect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        const marginTop = parseFloat(style.marginTop) || 0;
        const marginRight = parseFloat(style.marginRight) || 0;
        const marginBottom = parseFloat(style.marginBottom) || 0;
        const marginLeft = parseFloat(style.marginLeft) || 0;

        // All values in viewport pixels for consistent min/max computation.
        // Callers convert to CSS pixels before passing to createOverlay.
        return {
            x: elRect.left - (marginLeft * this.zoomFactor) - containerRect.left,
            y: elRect.top - (marginTop * this.zoomFactor) - containerRect.top,
            width: elRect.width + ((marginLeft + marginRight) * this.zoomFactor),
            height: elRect.height + ((marginTop + marginBottom) * this.zoomFactor),
        };
    }

    private computeElementsRect(elements: HTMLElement[], containerRect: DOMRect): IRect {
        let minLeft = Infinity;
        let minTop = Infinity;
        let maxRight = -Infinity;
        let maxBottom = -Infinity;

        for (const el of elements) {
            const r = this.computeElementRect(el, containerRect);
            const absTop = r.y + containerRect.top;
            const absBottom = absTop + r.height;

            if (absTop < minTop) {
                minTop = absTop;
            }

            if (absBottom > maxBottom) {
                maxBottom = absBottom;
            }

            const rawRect = el.getBoundingClientRect();
            if (rawRect.left < minLeft) {
                minLeft = rawRect.left;
            }

            if (rawRect.right > maxRight) {
                maxRight = rawRect.right;
            }
        }

        const z = this.zoomFactor;

        return {
            x: (minLeft - containerRect.left) / z,
            y: (minTop - containerRect.top) / z,
            width: (maxRight - minLeft) / z,
            height: (maxBottom - minTop) / z,
        };
    }

    private createOverlay(container: HTMLElement, rect: IRect): void {
        const overlay = document.createElement("div");
        overlay.className = selectionOverlayClass;
        overlay.style.position = "absolute";
        overlay.style.left = `${rect.x - 2}px`;
        overlay.style.top = `${rect.y}px`;
        overlay.style.width = `${rect.width + 4}px`;
        overlay.style.height = `${rect.height}px`;

        container.appendChild(overlay);
    }

    private getSelectionCursor(container: HTMLElement): HTMLElement {
        const existingCursor = container.querySelector<HTMLElement>(`.${selectionCursorClass}`);
        if (existingCursor) {
            return existingCursor;
        }

        const cursor = document.createElement("div");
        cursor.className = selectionCursorClass;
        cursor.style.position = "absolute";
        container.appendChild(cursor);

        return cursor;
    }

    private positionSelectionCursor(cursor: HTMLElement, containerRect: DOMRect,
        elementRect: DOMRect, offsetX = 0): void {
        cursor.style.display = "block";
        cursor.style.left = `${((elementRect.left - containerRect.left) / this.zoomFactor) + offsetX}px`;
        cursor.style.top = `${((elementRect.top - containerRect.top) / this.zoomFactor) - 4}px`;
        cursor.style.height = `${(elementRect.height / this.zoomFactor) + 8}px`;
    }

    private isFormElement(target: EventTarget | null): boolean {
        return target instanceof HTMLElement && formElementNames.has(target.tagName);
    }
}
