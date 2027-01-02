/*
* Copyright (c) Mike Lischke. All rights reserved.
* Licensed under the MIT License. See License.txt in the project root for license information.
*/

import { createRef, type ComponentChild, type JSX } from "preact";

import { AppStorage, type IUISettings } from "../../../core/AppStorage.js";
import {
    MeasureLayout, MeasureScrollPlacement, barActionStripWidth, staffPrefixWidth, type IMeasureRange,
} from "../../../core/MeasureLayout.js";
import { StaffRowGeometry, type IStaffRowGeometry } from "../../../core/StaffRowGeometry.js";
import {
    ScoreBookChangeReason, type ISbDmArrangement, type RealTime, type ScoreBookDataModel,
} from "../../../core/ScoreBookDataModel.js";
import {
    RepeatMark, TrackViewMode, type EditEntryMode, type IFraction, type IPoint,
} from "../../../core/types/general.js";
import { Messages } from "../../../i18n/Messages.js";
import { clampValue } from "../../../core/utils.js";
import { PlayerPlayState, type ArrangementPlayer } from "../../../player/ArrangementPlayer.js";
import { requisitions, type IMeasureVisibilityRequest } from "../../../supplement/Requisitions.js";
import type { SelectionManager } from "../../../ui/SelectionManager.js";
import { GridMeasureEditor } from "../../../ui/GridMeasureEditor.js";
import { StaffMeasureEditor } from "../../../ui/StaffMeasureEditor.js";
import type { IMeasureEditorInput } from "../../../ui/MeasureEditor.js";
import { ScoreElementKind, ScoreElementRegistry } from "../../../ui/ScoreElementRegistry.js";
import { RangeArticulationView } from "../../../ui/RangeArticulationView.js";
import { TrackViewerInputController } from "../../../ui/TrackViewerInputController.js";
import { GridMeasureViewer } from "../Bar/Grid/GridMeasureViewer.js";
import { StaffMeasureViewer } from "../Bar/Staff/StaffMeasureViewer.js";
import { StaffPrefixViewer } from "../Bar/Staff/StaffPrefixViewer.js";
import { Container } from "../framework/Container.js";
import { Button } from "../framework/Button.js";
import { DialogResponseClosure } from "../framework/Dialog.js";
import { ChildAlignment, Orientation } from "../framework/ui-types.js";
import { UIComponent, type ICommonUIProperties } from "../framework/UIComponent.js";
import { InsertBarsDialog } from "../composites/InsertBarsDialog.js";
import { BarActionKind, type IBarActionStripProps } from "./BarActionStrip.js";
import { ArrangementActionBar } from "./ArrangementActionBar.js";
import { SelectionEditPopup } from "./SelectionEditPopup.js";
import { TrackControls } from "./TrackControls.js";
import { TrackEditSidebar } from "./TrackEditSidebar.js";

/** Tolerance in px when telling a scroll the auto-follow wrote from a scroll the user caused. */
const autoScrollTolerance = 1;

/** Measures rendered on either side of the viewport in staff mode, so rendering stays ahead of the scrolling. */
const staffWindowOverscan = 1;

/** Distance in px a requested position keeps from the viewport edge, so a note head is not cut off. */
const staffVisibilityMargin = 24;

/** The range of measures that is visible in the score viewport. */
interface IVisibleBarRange {
    startBar: number;
    endBar: number;
}

/** The measure column the play head is in, in layout px at 100% zoom. */
interface IPlayheadColumn {
    /** Left edge of the column. */
    start: number;

    /** Width of the column. */
    width: number;

    /** Fraction of the column the play head has reached. */
    progress: number;

    /** Total width of the rendered content. */
    contentWidth: number;
}

export interface IArrangementViewerProps extends ICommonUIProperties {
    arrangementPlayer: ArrangementPlayer;
    dataModel: ScoreBookDataModel;
    selectionManager: SelectionManager;
    inEditMode: boolean;
    zenMode?: boolean;
    zenIdentity?: ComponentChild;

    /** How note entry makes room. The app reports overwrite while the grid view is active. */
    entryMode: EditEntryMode;
}

interface IArrangementViewerState {
    /** Determined from DOM, includes border and margin (@100% zoom). */
    noteWidth: number;

    trackPlayerCount: number;
    autoFollowIsOn: boolean;
    viewerZoom: number;
    trackViewMode: TrackViewMode;
    mixerExpanded: boolean;

    /** The bars the user focused for playback; without one the whole score is played. */
    focusedBars: ReadonlySet<number>;

    /** Measures rendered in staff mode. The grid view renders every measure of the arrangement. */
    staffWindow: IMeasureRange;
}

export class ArrangementViewer extends UIComponent<IArrangementViewerProps, IArrangementViewerState> {
    private arrangementViewerRef = createRef<HTMLDivElement | null>();
    private viewerRef = createRef<HTMLDivElement | null>();
    private playBeamRef = createRef<HTMLDivElement | null>();
    private trackViewerContainerRef = createRef<HTMLDivElement | null>();
    private trackControlsRef = createRef<HTMLDivElement | null>();
    private editSidebarRef = createRef<HTMLDivElement | null>();
    private viewerContentHostRef = createRef<HTMLDivElement | null>();
    private insertBarsDialogRef = createRef<InsertBarsDialog | null>();
    private actionBarRef = createRef<ArrangementActionBar | null>();
    private trackViewerInputController?: TrackViewerInputController;
    private gridEditor?: GridMeasureEditor;
    private staffEditor?: StaffMeasureEditor;
    private rangeArticulationView?: RangeArticulationView;
    private readonly scoreElementRegistry = new ScoreElementRegistry();

    //private animationEngine?: AnimationEngine;
    private resizeObserver: ResizeObserver;

    private lastY = 0;
    private lastX = 0;
    private stopAutoFollowTimeoutId?: ReturnType<typeof setTimeout>;
    private scrollAnimationFrameId = 0;

    /** Offset the auto-follow scrolled to last, to tell its own scrolling from the user's. */
    private autoScrollLeft = -1;

    /**
     * Work that the change which scheduled it could not do yet, because the measures it needs are not in the document
     * at that moment: a scroll the content was too narrow for, the position a loaded score is shown at. The jobs run
     * at the end of the next update, when those measures are mounted.
     */
    private readonly deferredJobs: Array<() => void> = [];

    /** Column widths and offsets of the measures in layout px at 100% zoom, as used by the staff window. */
    private staffColumns: number[] = [];
    private staffOffsets: number[] = [];
    private staffDisplayWidths = new Map<number, number>();
    private staffGeometryDirty = true;

    /** The arrangement the cached row geometry was measured for. Another one drops the cache. */
    private staffGeometryArrangement?: ISbDmArrangement;

    /**
     * Row geometry of the staff tracks, keyed by track id, so the height of a row is measured once and stays
     * the same while the score scrolls. Entries are dropped when a track's content changes.
     */
    private staffRowGeometries = new Map<number, IStaffRowGeometry>();
    private musicFont = AppStorage.loadUISettings()?.musicFont;

    /** Real time the play head was last placed at, so it can be placed again while playback is paused. */
    private lastRealTime: RealTime = 0;

    /** The frame the panels' offset is stated in, scheduled by a resize. Zero while none is pending. */
    private contentShiftFrame = 0;

    // The value set for the left-transition in CSS. We want to use the same value in JS to determine how long the
    // auto-follow transition should be.
    private autoFollowTransitionDurationMs: number;

    public constructor(props: IArrangementViewerProps) {
        super(props);

        const settings = AppStorage.loadUISettings() ?? {};
        const viewerZoom = settings.viewSettings?.arrangementViewSettings?.zoomLevel ?? 100;
        this.state = {
            viewerZoom,
            noteWidth: 0,
            trackPlayerCount: props.arrangementPlayer.trackPlayers.size,
            autoFollowIsOn: true,
            trackViewMode: settings.viewSettings?.arrangementViewSettings?.displayMode ?? TrackViewMode.Grid,
            mixerExpanded: false,
            focusedBars: new Set(),
            staffWindow: { first: 1, last: 0 },
        };

        this.resizeObserver = new ResizeObserver(this.handleResize);
        this.autoFollowTransitionDurationMs = 0;
    }

    public override componentDidMount(): void {
        const { arrangementPlayer, dataModel, selectionManager, inEditMode, zenMode } = this.props;
        const { viewerZoom, trackViewMode } = this.state;

        selectionManager.setEventContainer(this.arrangementViewerRef.current!, this.scoreElementRegistry);

        const verticalHost = this.arrangementViewerRef.current?.parentElement;
        if (verticalHost) {
            selectionManager.setScrollHosts(this.viewerRef.current!, verticalHost);
        }

        const contentHost = this.viewerContentHostRef.current!;
        contentHost.tabIndex = -1;
        contentHost.style.outline = "none";

        // Both editors share the input environment; only the staff editor offers the entry mode switch.
        const editorInput: IMeasureEditorInput = {
            eventContainer: contentHost,
            selectionManager,
            scoreElementRegistry: this.scoreElementRegistry,
        };
        this.gridEditor = new GridMeasureEditor(dataModel, editorInput);
        this.staffEditor = new StaffMeasureEditor(dataModel, editorInput);

        this.trackViewerInputController = new TrackViewerInputController(contentHost);
        this.trackViewerInputController.attach();
        this.rangeArticulationView = new RangeArticulationView(contentHost, dataModel, selectionManager,
            this.scoreElementRegistry, trackViewMode === TrackViewMode.Staff, zenMode);
        this.activateViewEditor();
        this.applyEditState();

        requisitions.register("settingsChanged", this.handleSettingsChanged);
        requisitions.register("trackViewModeToggled", this.handleTrackViewModeToggled);
        requisitions.register("timeParamsChanged", this.handleTimeParamsChange);
        requisitions.register("animationStateChanged", this.handleAnimationStateChanged);
        requisitions.register("playbackRewound", this.handlePlaybackRewound);
        requisitions.register("arrangementMutated", this.handleArrangementMutated);
        requisitions.register("measureLayoutChanged", this.handleArrangementMutated);
        requisitions.register("arrangementReverted", this.handleArrangementReverted);
        requisitions.register("scoreBookLoaded", this.handleScoreBookLoaded);
        requisitions.register("trackChanged", this.handleTrackChanged);
        requisitions.register("measureVisibilityRequested", this.handleMeasureVisibilityRequested);
        requisitions.register("scoreViewportMoveRequested", this.handleScoreViewportMoveRequested);

        setTimeout(this.handleResize, 0);
        this.resizeObserver.observe(this.viewerRef.current!);
        window.addEventListener("pagehide", this.handlePageHide);

        // The animation always runs while playing: it moves the play beam. Scrolling to keep the beam
        // in view is what auto-follow adds, and what a manual scroll of the viewer turns off.
        arrangementPlayer.animationEngine.connect(this.autoFollow);

        this.autoFollowTransitionDurationMs = 50;
        this.trackViewerContainerRef.current!.style.zoom = `${viewerZoom}%`;
        this.trackViewerContainerRef.current!.style.setProperty(
            "--bar-action-min-width", inEditMode ? `${barActionStripWidth / (viewerZoom / 100)}px` : "0px",
        );

        // A reload hands the viewer the score the session cached, so the position that score was left at is staged
        // here. A score the user opens or creates states its own position, which the load handler covers.
        const stored = AppStorage.loadUISettings()?.currentScoreScroll;
        const arrangement = dataModel.arrangement;
        if (arrangement !== undefined && stored !== undefined && stored.scoreId === arrangement.scoreId) {
            this.stageViewport({ x: stored.x, y: stored.y });
        }

        this.updateStaffWindow();
        this.actionBarRef.current?.layout();
        this.handleTrackViewerScroll();

        // The beam starts at the first measure, which the staff view draws behind its prefix.
        this.autoFollow(this.lastRealTime);
    }

    /**
     * Gives the viewer's input host the keyboard focus, so playback shortcuts such as Space work.
     */
    public focusInput(): void {
        this.viewerContentHostRef.current?.focus({ preventScroll: true });
    }

    public override componentDidUpdate(prevProps: IArrangementViewerProps, prevState: IArrangementViewerState): void {
        const { arrangementPlayer, selectionManager, inEditMode, entryMode } = this.props;
        const { viewerZoom, trackViewMode } = this.state;

        if (prevProps.arrangementPlayer !== arrangementPlayer) {
            prevProps.arrangementPlayer.animationEngine.disconnect(this.autoFollow);
            arrangementPlayer.animationEngine.connect(this.autoFollow);
            this.autoFollow(0);
        }

        const viewModeChanged = prevState.trackViewMode !== trackViewMode;
        if (viewModeChanged) {
            // View mode switched — the input follows the new view, and its newly mounted components
            // need the current selection state.
            this.rangeArticulationView?.setStaffMode(trackViewMode === TrackViewMode.Staff);
            this.activateViewEditor();
            selectionManager.republishSelection();
        }

        const editStateChanged = prevProps.inEditMode !== inEditMode || prevProps.entryMode !== entryMode;
        if (editStateChanged) {
            this.applyEditState();
        }

        const zoomChanged = prevState.viewerZoom !== viewerZoom;
        const actionBarModeChanged = prevProps.inEditMode !== inEditMode;
        if (zoomChanged) {
            this.staffGeometryDirty = true;
            this.staffRowGeometries.clear();
        }

        if (actionBarModeChanged) {
            this.staffGeometryDirty = true;
            this.staffRowGeometries.clear();
        }

        const geometryWasDirty = this.staffGeometryDirty;

        this.trackViewerContainerRef.current!.style.zoom = `${viewerZoom}%`;
        this.trackViewerContainerRef.current!.style.setProperty(
            "--bar-action-min-width", inEditMode ? `${barActionStripWidth / (viewerZoom / 100)}px` : "0px",
        );
        this.actionBarRef.current?.layout();

        // Deferred work first: a position or a scroll that the latest change could not set yet is applied while the
        // measures it addresses are in the document, so the window below is the one that position shows.
        this.runDeferredJobs();
        this.updateStaffWindow();
        this.updateContentCenterShift();
        this.handleTrackViewerScroll();
        this.updatePlayBeamExtent();

        // The measure columns move under the play head — a view switch lays them out differently, a resize changes
        // them — so the beam is placed again for the view that is shown, also while playback is paused. A view
        // switch auto-follows too, because the new layout may push the beam out of the viewport.
        if (viewModeChanged) {
            this.autoFollow(this.lastRealTime);
        } else if (geometryWasDirty) {
            this.placePlayBeam(this.playheadColumnAt(this.lastRealTime));
        }

        // The window's measures are mounted by now. Every listener that decorates rendered measures — the
        // selection overlay in particular — has to know that measures it may address have arrived, because a
        // measure that is not rendered has no element to decorate and would otherwise stay undecorated. A view
        // switch and the bar action strip of the edit state move the rows of the same window, so they need the
        // same redone decoration.
        const rowsMoved = viewModeChanged || editStateChanged;
        const { staffWindow } = this.state;
        if (rowsMoved || prevState.staffWindow.first !== staffWindow.first
            || prevState.staffWindow.last !== staffWindow.last) {
            void requisitions.execute("staffWindowChanged", undefined);
        }

        if (zoomChanged || actionBarModeChanged) {
            this.forceUpdate();
        }
    }

    public override componentWillUnmount(): void {
        const { arrangementPlayer } = this.props;

        this.resizeObserver.disconnect();
        arrangementPlayer.animationEngine.disconnect(this.autoFollow);
        window.removeEventListener("pagehide", this.handlePageHide);
        this.trackViewerInputController?.dispose();
        this.trackViewerInputController = undefined;
        this.rangeArticulationView?.dispose();
        this.rangeArticulationView = undefined;

        if (this.scrollAnimationFrameId !== 0) {
            cancelAnimationFrame(this.scrollAnimationFrameId);
            this.scrollAnimationFrameId = 0;
        }

        if (this.contentShiftFrame !== 0) {
            cancelAnimationFrame(this.contentShiftFrame);
            this.contentShiftFrame = 0;
        }

        // No update follows an unmount, so work that waits for one would never run.
        this.deferredJobs.length = 0;

        requisitions.unregister("settingsChanged", this.handleSettingsChanged);
        requisitions.unregister("trackViewModeToggled", this.handleTrackViewModeToggled);
        requisitions.unregister("timeParamsChanged", this.handleTimeParamsChange);
        requisitions.unregister("animationStateChanged", this.handleAnimationStateChanged);
        requisitions.unregister("playbackRewound", this.handlePlaybackRewound);
        requisitions.unregister("arrangementMutated", this.handleArrangementMutated);
        requisitions.unregister("measureLayoutChanged", this.handleArrangementMutated);
        requisitions.unregister("arrangementReverted", this.handleArrangementReverted);
        requisitions.unregister("scoreBookLoaded", this.handleScoreBookLoaded);
        requisitions.unregister("trackChanged", this.handleTrackChanged);
        requisitions.unregister("measureVisibilityRequested", this.handleMeasureVisibilityRequested);
        requisitions.unregister("scoreViewportMoveRequested", this.handleScoreViewportMoveRequested);
    }

    public override render(): JSX.Element {
        const { arrangementPlayer, dataModel, selectionManager, inEditMode, zenMode, zenIdentity,
            entryMode } = this.props;
        const { trackViewMode, viewerZoom, mixerExpanded } = this.state;

        const arrangement = dataModel.arrangement!;
        const metrics = arrangementPlayer.scoreMetrics;
        const barCount = metrics.bars;

        const barViewerProps = {
            arrangement,
            arrangementPlayer,
            inEditMode,
            selectionManager,
            dataModel,
        };

        // The grid view renders every measure of the arrangement. It is not windowed: it lays out equal columns
        // and its own scroll geometry depends on the complete content.
        const renderGridBars = (): ComponentChild => {
            return (
                <>
                    {Array.from({ length: barCount }, (_, i) => {
                        return (
                            <GridMeasureViewer
                                key={i + 1}
                                measureNumber={i + 1}
                                focusButton={this.renderFocusButton(i + 1)}
                                scoreMetrics={metrics}
                                {...barViewerProps}
                                scoreElementRegistry={this.scoreElementRegistry}
                            />
                        );
                    })}
                </>
            );
        };

        // The staff view renders only the measures its window covers, at their exact offsets. Two spacers keep
        // the scrollable width of the content stable, so the scroll position means the same with and without a
        // rendered measure.
        const renderStaffBars = (rowGeometries: Map<number, IStaffRowGeometry>): ComponentChild => {
            const { staffWindow } = this.state;
            const offsets = this.staffOffsets;

            // An undo that removes a measure leaves the window reaching past the last one until the view has
            // re-measured, and a bar the arrangement no longer holds has no track piece to draw.
            const lastBar = Math.min(staffWindow.last, arrangement.timeParams.length);
            const leadingWidth = offsets[staffWindow.first - 1] ?? 0;
            const trailingWidth = Math.max(0, MeasureLayout.totalWidth(offsets) - (offsets[lastBar] ?? 0));

            const measures: ComponentChild[] = [];
            for (let bar = staffWindow.first; bar <= lastBar; bar++) {
                const measureWidth = this.staffColumns[bar - 1]
                    ?? MeasureLayout.widthOf(bar, arrangement.measureWidths);
                measures.push(
                    <StaffMeasureViewer
                        key={bar}
                        barNumber={bar}
                        focusButton={this.renderFocusButton(bar)}
                        {...barViewerProps}
                        measureWidth={measureWidth}
                        nominalWidth={MeasureLayout.defaultWidth()}
                        rowGeometries={rowGeometries}
                        scoreElementRegistry={this.scoreElementRegistry}
                        style={{
                            flex: `0 0 ${measureWidth}px`,
                            minWidth: 0,
                        }}
                    />,
                );
            }

            // The prefix belongs to the leading spacer, which starts at the left edge of the content. It stays
            // mounted when the window has moved past measure 1, where it sits off-screen to the left: the prefix
            // column is taller than a measure column, because its rows start below the measure head room, so
            // dropping it would shrink the height of the content while scrolling and push everything below the
            // viewer — the track controls in particular — upwards.
            const prefix = (
                <StaffPrefixViewer arrangement={arrangement} timeSignature={arrangement.timeParams.timeSignature}
                    rowGeometries={rowGeometries} />
            );

            return (
                <>
                    <div className="staff-measure-spacer" style={{ width: `${leadingWidth}px` }}>{prefix}</div>
                    {measures}
                    <div className="staff-measure-spacer" style={{ width: `${trailingWidth}px` }} />
                </>
            );
        };

        const rowGeometries = trackViewMode === TrackViewMode.Staff ? this.resolveStaffRowGeometries() : undefined;

        // The view decides the score's head room, which the side panels mirror to line their rows up with it.
        const viewerContainerClassName = this.generateFinalClassName([
            trackViewMode === TrackViewMode.Staff ? "view-staff" : "view-grid",
            this.classFromProperty(inEditMode, "edit-mode"),
        ]);

        let bars: ComponentChild;
        if (rowGeometries === undefined) {
            bars = renderGridBars();
        } else {
            bars = renderStaffBars(rowGeometries);
        }

        const contentHostContent = (
            <>
                <Container
                    id="trackViewerDecorations"
                    crossAlignment={ChildAlignment.Stretch}
                >
                    <div id="rangeArticulationLayer" />
                </Container>
                {bars}
                <Container id="trackViewerDecorationOverlay" />
                <Container id="trackViewerPlayheadOverlay">
                    <div id="playBeam" ref={this.playBeamRef} />
                </Container>
            </>
        );

        const editSidebar = inEditMode ? (
            <TrackEditSidebar
                tracks={arrangement.tracks}
                dataModel={dataModel}
                rowGeometries={rowGeometries}
                innerRef={this.editSidebarRef}
            />
        ) : undefined;

        const barActionStrip: Omit<IBarActionStripProps, "actionViewportRef"> = {
            barCount,
            canDelete: barCount > 1,
            repeatBars: arrangement.repeatBars,
            scrollHostRef: this.viewerRef,
            barCenters: this.measureCenters,
            onBarAction: this.handleBarAction,
        };

        let actionBar: ComponentChild;
        if (!zenMode) {
            actionBar = <ArrangementActionBar
                ref={this.actionBarRef}
                editMode={inEditMode}
                barActionStrip={barActionStrip}
            />;
        }

        let identity: ComponentChild;
        if (zenMode) {
            identity = (
                <Container className="zen-arrangement-identity-host"
                    orientation={Orientation.LeftToRight} crossAlignment={ChildAlignment.Center}>
                    {zenIdentity}
                </Container>
            );
        }

        return (
            <>
                <Container
                    className="arrangementViewer"
                    innerRef={this.arrangementViewerRef}
                    orientation={Orientation.TopDown}
                    crossAlignment={ChildAlignment.Stretch}
                >
                    {actionBar}
                    <Container
                        id="trackViewerContainer"
                        className={viewerContainerClassName}
                        innerRef={this.trackViewerContainerRef}
                        orientation={Orientation.LeftToRight}
                        crossAlignment={ChildAlignment.Stretch}
                        style={{ zoom: `${viewerZoom}%` }}
                    >
                        {identity}
                        <TrackControls innerRef={this.trackControlsRef} tracks={arrangement.tracks}
                            selectionManager={selectionManager} rowGeometries={rowGeometries}
                            mixerExpanded={mixerExpanded} trackViewMode={trackViewMode}
                            labelsOnly={zenMode} onToggleMixer={this.toggleMixer} />
                        <SelectionEditPopup
                            dataModel={dataModel}
                            selectionManager={selectionManager}
                            scoreElementRegistry={this.scoreElementRegistry}
                            editMode={inEditMode}
                            entryMode={entryMode}
                            trackViewMode={trackViewMode}
                            scoreHost={this.viewerRef}
                        />
                        <Container
                            id="trackViewerHost"
                            innerRef={this.viewerRef}
                            orientation={Orientation.TopDown}
                            crossAlignment={ChildAlignment.Start}
                            onScroll={this.handleViewerScrolled}
                        >
                            <Container
                                id="trackViewerContentHost"
                                innerRef={this.viewerContentHostRef}
                                orientation={Orientation.LeftToRight}
                                crossAlignment={ChildAlignment.Start}
                            >
                                {contentHostContent}
                            </Container>
                        </Container>
                        {editSidebar}
                    </Container>
                    <div className="viewer-bottom-spacer" />
                    <InsertBarsDialog ref={this.insertBarsDialogRef} />
                </Container>
            </>
        );
    }

    /**
     * Resolves how far the auto-follow scrolls at once: a whole measure when the viewport holds one, otherwise
     * half of it and, when that does not fit either, a quarter. A quarter is kept even when it is wider than the
     * viewport, because a finer chunk would make the beam jump without ever showing a whole measure.
     *
     * @param measureWidth The width of the measure column in layout px at 100% zoom.
     * @param viewportWidth The width of the viewport in layout px at 100% zoom.
     *
     * @returns The scroll distance in layout px at 100% zoom.
     */
    private static scrollChunkOf(measureWidth: number, viewportWidth: number): number {
        if (measureWidth <= 0) {
            return 1;
        }

        if (measureWidth <= viewportWidth) {
            return measureWidth;
        }

        const half = measureWidth / 2;
        const chunk = half <= viewportWidth ? half : measureWidth / 4;

        return Math.max(1, chunk);
    }

    /**
     * Renders the focus switch of a measure. Playback performs the span the focused bars cover; without a focus the
     * whole score is played.
     *
     * @param bar The one-based measure number.
     *
     * @returns The focus switch of the measure.
     */
    private renderFocusButton(bar: number): ComponentChild {
        const { focusedBars } = this.state;
        const focused = focusedBars.has(bar);
        const label = Messages.text(focused ? "viewer.deselectBar" : "viewer.selectBar");
        const title = Messages.text(focused ? "viewer.deselectBarTitle" : "viewer.selectBarTitle");

        return (
            <Button className="measure-focus-button" aria-pressed={focused} data-bar={bar}
                title={title}
                onClick={() => {
                    this.handleFocusToggle(bar);
                }}>
                <span className="measureFocusDot" />
                <span>{label}</span>
            </Button>
        );
    }

    /**
     * Switches the focus of a measure. Clearing the last focused bar removes the focus, so the whole score plays
     * again.
     *
     * @param bar The one-based measure number whose focus is switched.
     */
    private handleFocusToggle(bar: number): void {
        const { focusedBars } = this.state;
        const next = new Set(focusedBars);
        if (next.has(bar)) {
            next.delete(bar);
        } else {
            next.add(bar);
        }

        this.setState({ focusedBars: next });
        this.publishFocus(next);
    }

    /**
     * States the focus playback works with. An empty focus plays the whole score.
     *
     * @param bars The focused bars.
     */
    private publishFocus(bars: ReadonlySet<number>): void {
        const sorted = [...bars].sort((left, right) => {
            return left - right;
        });

        void requisitions.execute("playFocusChanged", sorted.length === 0 ? undefined : sorted);
    }

    /** Reports the app's edit state to the editors and the marking view, which gate their input on it. */
    private applyEditState(): void {
        const { inEditMode, entryMode, selectionManager } = this.props;

        for (const editor of [this.gridEditor, this.staffEditor]) {
            if (editor !== undefined) {
                editor.editMode = inEditMode;
                editor.entryMode = entryMode;
            }
        }

        this.rangeArticulationView?.setEditMode(inEditMode);

        if (selectionManager.hasSelection || selectionManager.currentCursor !== undefined) {
            this.viewerContentHostRef.current?.focus({ preventScroll: true });
        }
    }

    /**
     * Hands input to the editor of the view the user works in, so the input controller never branches
     * on the view mode itself.
     */
    private activateViewEditor(): void {
        const { trackViewMode } = this.state;
        const editor = trackViewMode === TrackViewMode.Staff ? this.staffEditor : this.gridEditor;

        if (editor !== undefined) {
            this.trackViewerInputController!.activeEditor = editor;
            this.trackViewerInputController!.hasEntryModeSwitch = trackViewMode === TrackViewMode.Staff;
        }
    }

    private handleBarAction = (barNumber: number, action: BarActionKind): void => {
        const { dataModel } = this.props;

        switch (action) {
            case BarActionKind.InsertLeft: {
                void this.handleInsertBars(barNumber, true);
                break;
            }

            case BarActionKind.Clear: {
                dataModel.clearBar(barNumber);
                break;
            }

            case BarActionKind.Delete: {
                dataModel.deleteBar(barNumber);
                break;
            }

            case BarActionKind.Duplicate: {
                dataModel.duplicateBar(barNumber);
                break;
            }

            case BarActionKind.InsertRight: {
                void this.handleInsertBars(barNumber, false);
                break;
            }

            case BarActionKind.RepeatStart: {
                this.handleToggleRepeat(barNumber, RepeatMark.Start);
                break;
            }

            case BarActionKind.RepeatEnd: {
                this.handleToggleRepeat(barNumber, RepeatMark.End);
                break;
            }
        }
    };

    /**
     * Sets or clears a repeat mark on one bar, taking it off when the bar already carries it.
     *
     * @param barNumber The 1-based bar to mark.
     * @param mark The mark to toggle.
     */
    private handleToggleRepeat(barNumber: number, mark: RepeatMark): void {
        const { dataModel } = this.props;
        const repeats = dataModel.arrangement?.repeatBars;

        dataModel.setRepeatBars([barNumber], mark, repeats?.get(barNumber)?.[mark] !== true);
    }

    private handleInsertBars = async (barNumber: number, before: boolean): Promise<void> => {
        const { dataModel } = this.props;
        const result = await this.insertBarsDialogRef.current?.show();
        if (result?.closure !== DialogResponseClosure.Accept) {
            return;
        }

        dataModel.insertBars(barNumber, result.count, before, result.copyContent);
    };

    private handleResize = () => {
        this.updateStaffWindow();
        this.handleTrackViewerScroll();
        this.actionBarRef.current?.layout();

        // Stating the panels' offset changes their inside, which the observer sees again: it waits for the frame
        // the resize ended in, so the notification that moved the panel does not restart the observation.
        if (this.contentShiftFrame === 0) {
            this.contentShiftFrame = requestAnimationFrame(() => {
                this.contentShiftFrame = 0;
                this.updateContentCenterShift();
            });
        }
    };

    /**
     * States how far the centred score content sits below the container's top, so the side panels move their own
     * controls by the same amount: the rows they list stay next to the score rows they belong to.
     */
    private updateContentCenterShift(): void {
        const host = this.viewerRef.current;
        const content = this.viewerContentHostRef.current;
        const container = this.trackViewerContainerRef.current;
        if (!host || !content || !container) {
            return;
        }

        const shift = `${Math.round(Math.max(0, (host.clientHeight - content.offsetHeight) / 2))}px`;
        if (container.style.getPropertyValue("--content-center-shift") !== shift) {
            container.style.setProperty("--content-center-shift", shift);
        }
    }

    /**
     * Scrolls the given measure into the viewport. The staff view renders only a window of measures, so the measure
     * that has to become visible — the one the keyboard cursor moves into, for instance — may not be rendered at
     * all. Scrolling to its offset mounts it, and the window is updated right away, so the measure exists in the
     * same task in which a caller looked it up. The scroll is attributed to the app, not to the user, so it does not
     * switch auto-follow off. A measure that is visible already is left alone: measures are wider than the viewport,
     * so scrolling to make one fit would move the view under the user on every key press.
     *
     * @param request The measure to show and the position inside it that has to be visible.
     *
     * @returns A promise that resolves when the measure is inside the viewport.
     */
    private handleMeasureVisibilityRequested = (request: IMeasureVisibilityRequest): Promise<boolean> => {
        const { bar, trackId, position, centre } = request;
        const { dataModel, arrangementPlayer } = this.props;
        const { trackViewMode } = this.state;
        const host = this.viewerRef.current;
        if (!host) {
            return Promise.resolve(false);
        }

        if (trackViewMode === TrackViewMode.Grid) {
            return Promise.resolve(this.revealGridCursor(bar, trackId, position, centre === true));
        }

        // The measure count comes from the arrangement: an entry that grew the score asks for the new measure in
        // the same task, while the player beside it still holds the previous count. It is only used to rebuild the
        // geometry, so the player is still what the caller's own bar range is read against.
        const barCount = dataModel.arrangement?.timeParams.length ?? arrangementPlayer.scoreMetrics.bars;
        this.updateStaffGeometry(barCount);
        if (bar < 1 || bar > this.staffColumns.length) {
            return Promise.resolve(false);
        }

        const column = this.staffColumns[bar - 1];
        const fraction = position === undefined ? 0 : position.numerator / position.denominator;
        const point = this.staffOffsets[bar - 1] + (fraction * column);
        const scrollLeft = host.scrollLeft;
        const placement = centre === true ? MeasureScrollPlacement.Position : MeasureScrollPlacement.Measure;
        const target = MeasureLayout.scrollToShow(this.staffOffsets, bar, point, scrollLeft, host.clientWidth,
            staffVisibilityMargin, placement);
        if (target !== scrollLeft) {
            this.scrollViewerTo(target);

            // The measure the request is about may be one an entry just added, which is not in the document yet —
            // the browser then clamps the scroll to the measures that are there. The next update, which mounts the
            // measure, repeats the scroll.
            if (host.scrollLeft !== target) {
                this.deferAfterRender(() => {
                    this.scrollViewerTo(target);
                });
            }
        }

        return Promise.resolve(true);
    };

    /**
     * Scrolls the grid cell a cursor position addresses into view, horizontally and vertically.
     *
     * @param bar The measure holding the cursor.
     * @param trackId The track holding the cursor, when known.
     * @param position The position inside the measure.
     * @param centre Whether the position should land in the middle of the viewport.
     *
     * @returns True when the cell is rendered and was checked.
     */
    private revealGridCursor(bar: number, trackId: number | undefined, position: IFraction | undefined,
        centre: boolean): boolean {
        const findCell = (): HTMLElement | undefined => {
            if (trackId === undefined) {
                return undefined;
            }

            return position === undefined
                ? this.scoreElementRegistry.findElements(ScoreElementKind.GridCell, bar, trackId).at(0)
                : this.scoreElementRegistry.findPositionElement(bar, trackId, ScoreElementKind.GridCell,
                    undefined, position);
        };

        const element = findCell();
        if (element === undefined) {
            // A measure an entry just added is mounted only after the update that follows the edit.
            this.deferAfterRender(() => {
                const candidate = findCell();
                if (candidate !== undefined) {
                    this.scrollGridCellIntoView(candidate, centre);
                }
            });

            return false;
        }

        this.scrollGridCellIntoView(element, centre);

        return true;
    }

    /**
     * Scrolls both viewer hosts so the given cell is inside the visible area.
     *
     * @param element The cell to show.
     * @param centre Whether to centre the cell instead of scrolling it minimally into view.
     */
    private scrollGridCellIntoView(element: HTMLElement, centre: boolean): void {
        const host = this.viewerRef.current;
        if (!host) {
            return;
        }

        const elementRect = element.getBoundingClientRect();
        const hostRect = host.getBoundingClientRect();
        const scale = ScoreElementRegistry.zoomScaleOf(host);
        const margin = staffVisibilityMargin * scale;
        const visibleLeft = hostRect.left + margin;
        const visibleRight = hostRect.right - margin;
        if (elementRect.left < visibleLeft || elementRect.right > visibleRight) {
            const delta = centre
                ? (elementRect.left + (elementRect.width / 2)) - (hostRect.left + (hostRect.width / 2))
                : elementRect.left < visibleLeft
                    ? elementRect.left - visibleLeft
                    : elementRect.right - visibleRight;
            const target = clampValue(host.scrollLeft + (delta / scale), 0,
                Math.max(0, host.scrollWidth - host.clientWidth));
            this.scrollViewerTo(target);
        }

        const verticalHost = this.verticalScrollHost();
        if (verticalHost !== undefined) {
            const verticalRect = verticalHost.getBoundingClientRect();
            const visibleTop = verticalRect.top + staffVisibilityMargin;
            const visibleBottom = verticalRect.bottom - staffVisibilityMargin;
            if (elementRect.top < visibleTop || elementRect.bottom > visibleBottom) {
                const delta = centre
                    ? (elementRect.top + (elementRect.height / 2))
                        - (verticalRect.top + (verticalRect.height / 2))
                    : elementRect.top < visibleTop
                        ? elementRect.top - visibleTop
                        : elementRect.bottom - visibleBottom;
                verticalHost.scrollTop = clampValue(verticalHost.scrollTop + delta, 0,
                    Math.max(0, verticalHost.scrollHeight - verticalHost.clientHeight));
            }
        }
    }

    /**
     * Queues work for the end of the next update, where the measures the latest change added are mounted.
     *
     * @param job The work to run then.
     */
    private deferAfterRender(job: () => void): void {
        this.deferredJobs.push(job);
    }

    /** Runs what the latest change could not do yet, in the order it was deferred in. */
    private runDeferredJobs(): void {
        const jobs = this.deferredJobs.splice(0);
        for (const job of jobs) {
            job();
        }
    }

    /**
     * Sets the horizontal scroll position, remembers it as the viewer's own and mounts the measures it shows.
     *
     * @param target The scroll position to show.
     */
    private scrollViewerTo(target: number): void {
        const host = this.viewerRef.current;
        if (!host) {
            return;
        }

        this.autoScrollLeft = target;
        host.scrollLeft = target;
        this.updateStaffWindow();
    }

    private handleTimeParamsChange = (): Promise<boolean> => {
        // Time params changed — internal layout may need recalculation. The staff measures may now be a
        // different number, so their offsets have to be rebuilt.
        this.staffGeometryDirty = true;
        this.staffRowGeometries.clear();

        return Promise.resolve(true);
    };

    private handleArrangementMutated = (): Promise<boolean> => {
        this.refreshStaffGeometryBeforeRender();

        return Promise.resolve(true);
    };

    private handleArrangementReverted = (): Promise<boolean> => {
        this.refreshStaffGeometryBeforeRender();

        return Promise.resolve(true);
    };

    private refreshStaffGeometryBeforeRender(): void {
        this.staffGeometryDirty = true;
        this.staffRowGeometries.clear();

        const { dataModel } = this.props;
        const { trackViewMode } = this.state;
        const arrangement = dataModel.arrangement;
        if (trackViewMode === TrackViewMode.Staff && arrangement !== undefined) {
            // The measure count comes from the arrangement itself: the player beside it is still the previous
            // score's while a load is being handled, and its count would lay out the measures that are gone.
            this.updateStaffGeometry(arrangement.timeParams.length);
            for (const track of arrangement.tracks) {
                this.staffRowGeometries.set(track.id, StaffRowGeometry.ofTrack(track, arrangement, 1,
                    this.staffDisplayWidths));
            }

            this.staffGeometryDirty = false;
        }

        this.forceUpdate();
    }

    /**
     * A loaded or newly created score is shown at the position it states, and its rows and columns are rebuilt,
     * because the arrangement brings tracks of its own. Renames, deletions and library refreshes leave the
     * arrangement alone.
     *
     * @param reason What triggered the event.
     *
     * @returns A promise that resolves once the score's viewport is staged.
     */
    private handleScoreBookLoaded = (reason: ScoreBookChangeReason): Promise<boolean> => {
        if (reason === ScoreBookChangeReason.ScoreLoaded) {
            this.stageScoreViewport();
            this.refreshStaffGeometryBeforeRender();
            this.clearFocus();
        }

        return Promise.resolve(true);
    };

    /** Drops the focus of the score that is gone, so the score now in place plays completely. */
    private clearFocus(): void {
        if (this.state.focusedBars.size === 0) {
            return;
        }

        this.setState({ focusedBars: new Set() });
        this.publishFocus(new Set());
    }

    /**
     * States where the score now in place is to be shown: the position it was left at when it is the score this
     * session cached, and its first measure for a score the user opens or creates.
     */
    private stageScoreViewport(): void {
        const { dataModel } = this.props;
        const arrangement = dataModel.arrangement;
        const stored = AppStorage.loadUISettings()?.currentScoreScroll;
        const target = arrangement?.scoreId !== undefined && stored?.scoreId === arrangement.scoreId
            ? { x: stored.x, y: stored.y }
            : { x: 0, y: 0 };

        this.stageViewport(target);
    }

    /**
     * Stages the position the score now in place is to be shown at.
     *
     * @param target The scroll position to show.
     */
    private stageViewport(target: IPoint): void {
        this.deferAfterRender(() => {
            this.applyViewportTarget(target);
        });
    }

    /**
     * @param target The scroll position to show.
     */
    private applyViewportTarget(target: IPoint): void {
        this.scrollViewerTo(target.x);

        const verticalHost = this.verticalScrollHost();
        if (verticalHost !== undefined) {
            verticalHost.scrollTop = target.y;
        }
    }

    /**
     * Remembers where the score was left, so a reload of the cached score shows it at the same place again.
     */
    private handlePageHide = (): void => {
        const viewer = this.viewerRef.current;
        const { dataModel } = this.props;
        const arrangement = dataModel.arrangement;
        if (viewer === null || arrangement === undefined) {
            return;
        }

        AppStorage.saveSetting("currentScoreScroll", {
            scoreId: arrangement.scoreId,
            x: viewer.scrollLeft,
            y: this.verticalScrollHost()?.scrollTop ?? 0,
        });
    };

    /**
     * @returns The host the score scrolls in vertically, which is the element the viewer sits in.
     */
    private verticalScrollHost(): HTMLElement | undefined {
        return this.arrangementViewerRef.current?.parentElement ?? undefined;
    }

    /**
     * Remeasures the row of the track that changed and re-renders only when its geometry moved, so a volume or
     * name change that leaves the notation alone does not lay the staff out again.
     *
     * @param trackId The id of the track whose content changed.
     *
     * @returns True once the track's row geometry has been revised.
     */
    private handleTrackChanged = (trackId: number): Promise<boolean> => {
        const { dataModel } = this.props;
        const arrangement = dataModel.arrangement;
        const track = arrangement?.tracks.find((candidate) => {
            return candidate.id === trackId;
        });

        if (arrangement === undefined || track === undefined) {
            return Promise.resolve(false);
        }

        const geometry = StaffRowGeometry.ofTrack(track, arrangement, 1, this.staffDisplayWidths);
        const previousGeometry = this.staffRowGeometries.get(trackId);
        if (previousGeometry?.staffLineOffsetPx !== geometry.staffLineOffsetPx
            || previousGeometry.centrePx !== geometry.centrePx
            || previousGeometry.heightPx !== geometry.heightPx
            || previousGeometry.bandCentrePx !== geometry.bandCentrePx) {
            this.staffRowGeometries.set(trackId, geometry);
            this.forceUpdate();
        }

        return Promise.resolve(true);
    };

    /**
     * Sets the play beam position and, if auto-follow is on, scrolls the viewer to follow the play head.
     * All computation is done at 100% zoom.
     *
     * The viewer advances in chunks of a whole measure: the beam travels through the measure the viewport starts
     * with, and once it reaches a measure that is only partly shown, the viewer scrolls on by one chunk, so that
     * measure is shown completely. A viewport that cannot hold a whole measure halves the chunk down to a quarter
     * of it.
     *
     * @param realTime The current real time within the arrangement, provided by the animation engine.
     */
    private autoFollow = (realTime: RealTime) => {
        // Remembered, so the beam can be placed again after a view switch or a resize, when the animation
        // engine does not run.
        this.lastRealTime = realTime;

        const column = this.playheadColumnAt(realTime);
        this.placePlayBeam(column);

        const { autoFollowIsOn, trackViewMode } = this.state;
        const viewer = this.viewerRef.current;
        if (column === undefined || !viewer || !autoFollowIsOn) {
            return;
        }

        // Auto-follow keeps the beam inside the viewport. Once the user scrolls the viewer himself,
        // the viewer stays where he put it and only the beam keeps moving.
        const clientWidth = viewer.clientWidth;
        const scrollLeft = viewer.scrollLeft;
        const position = column.start + (column.progress * column.width);

        // The measure at the viewport's right edge is only partly shown, so a beam entering it has to move on.
        const trailingStart = trackViewMode === TrackViewMode.Staff
            ? this.getRightPartialMeasureStart(scrollLeft, clientWidth)
            : this.getRightPartialBarStart(scrollLeft, clientWidth, column.width);
        const leftViewport = position < scrollLeft || position > scrollLeft + clientWidth;
        if (!leftViewport && position < trailingStart) {
            return;
        }

        // Land on the start of the chunk the beam is in, so that chunk is shown completely.
        const chunk = ArrangementViewer.scrollChunkOf(column.width, clientWidth);
        const chunkIndex = Math.floor((position - column.start) / chunk);
        const maxScroll = Math.max(0, column.contentWidth - clientWidth);
        const target = clampValue(Math.floor(column.start + (chunkIndex * chunk)), 0, maxScroll);

        this.autoScrollLeft = target;
        viewer.scrollLeft = target;
    };

    /**
     * @param realTime The current real time within the arrangement.
     *
     * @returns The measure column the play head is in for that time, or undefined when the viewer is not
     *          mounted yet. Both views place the beam in layout px at 100% zoom: the grid view lays its
     *          measures out in equal columns and derives the column width from the rendered content, the staff
     *          view knows the width of every measure — a measure can carry a width of its own — so it
     *          addresses a position by the measure the play head falls into plus the fraction inside it.
     */
    private playheadColumnAt(realTime: RealTime): IPlayheadColumn | undefined {
        if (!this.viewerContentHostRef.current || !this.playBeamRef.current) {
            return undefined;
        }

        const { arrangementPlayer } = this.props;
        const order = arrangementPlayer.playOrder;
        const totalProgress = arrangementPlayer.convertToLoopProgress(realTime) * order.length;

        return this.playheadColumn(totalProgress);
    }

    /**
     * Places the play beam on a measure column. The beam is moved with a transform, never with `left`:
     * `left` is a layout property and made the browser lay out the scroller on every frame (measured
     * ≈120 layouts/s on a 79-bar score), the transform leaves layout untouched.
     *
     * @param column The column to place the beam on, or undefined when the viewer is not mounted.
     */
    private placePlayBeam(column: IPlayheadColumn | undefined): void {
        const beam = this.playBeamRef.current;
        if (beam === null || column === undefined) {
            return;
        }

        const { arrangementPlayer } = this.props;
        const { viewerZoom } = this.state;
        const position = column.start + (column.progress * column.width);
        beam.style.transform = `translate3d(${position}px, 0, 0)`;

        const animationEngine = arrangementPlayer.animationEngine;
        if (animationEngine.isCollectingFrameStats) {
            animationEngine.recordVisualPosition(position * (viewerZoom / 100));
        }
    }

    /**
     * Applies the vertical extent of the staff's track rows to the play beam, so the beam is exactly as tall
     * and as high as a measure selection overlay. The grid view keeps the beam across the whole content.
     */
    private updatePlayBeamExtent(): void {
        const { trackViewMode } = this.state;
        const beam = this.playBeamRef.current;
        const host = this.viewerContentHostRef.current;
        if (beam === null || host === null) {
            return;
        }

        if (trackViewMode !== TrackViewMode.Staff) {
            beam.style.top = "";
            beam.style.height = "";

            return;
        }

        const rows = host.querySelectorAll<HTMLElement>(".staff-measure-track-row");
        if (rows.length === 0) {
            return;
        }

        // The rows state the extent in viewport px; the beam is laid out in CSS px at 100% zoom.
        const hostRect = host.getBoundingClientRect();
        const zoom = host.offsetWidth > 0 ? hostRect.width / host.offsetWidth : 1;
        const firstRect = rows[0].getBoundingClientRect();
        const last = rows[rows.length - 1];
        const lastRect = last.getBoundingClientRect();
        const lastMargin = parseFloat(getComputedStyle(last).marginBottom) || 0;

        beam.style.top = `${(firstRect.top - hostRect.top) / zoom}px`;
        beam.style.height = `${((lastRect.bottom + (lastMargin * zoom)) - firstRect.top) / zoom}px`;
    }

    /**
     * Shows or hides the play beam. The beam marks playback, so it is hidden while none runs.
     *
     * @param visible Whether playback is running.
     */
    private setPlayBeamVisible(visible: boolean): void {
        const beam = this.playBeamRef.current;
        if (beam !== null) {
            beam.style.visibility = visible ? "visible" : "";
        }
    }

    /**
     * Resolves the measure column the play head is in.
     *
     * @param totalProgress The play head position in played bars, as a fraction of the whole performance.
     *
     * @returns The start of the column, its width, the fraction of the play head inside it, and the total
     *          width of the rendered content. The grid view uses the same width for every measure.
     */
    private playheadColumn(totalProgress: number): IPlayheadColumn {
        const { arrangementPlayer } = this.props;
        const { trackViewMode } = this.state;

        // The columns follow the bars as written, the order says which of them a played bar is.
        const bars = arrangementPlayer.scoreMetrics.bars;
        const order = arrangementPlayer.playOrder;
        if (bars <= 0 || order.length === 0) {
            return { start: 0, width: 0, progress: 0, contentWidth: 0 };
        }

        const index = Math.min(order.length - 1, Math.max(0, Math.floor(totalProgress)));
        const progress = totalProgress - index;
        const column = order[index] - 1;

        if (trackViewMode === TrackViewMode.Staff) {
            return {
                start: this.staffOffsets[column],
                width: this.staffColumns[column],
                progress,
                contentWidth: MeasureLayout.totalWidth(this.staffOffsets),
            };
        }

        const contentWidth = this.viewerContentHostRef.current!.scrollWidth;
        const firstMeasure = this.viewerContentHostRef.current!.querySelector<HTMLElement>(".grid-measure-viewer");
        const width = firstMeasure?.offsetWidth ?? (contentWidth / bars);

        return { start: column * width, width, progress, contentWidth };
    };

    /**
     * @param scrollLeft The scrollLeft of the viewer, at 100% zoom.
     * @param clientWidth The clientWidth of the viewer, at 100% zoom.
     * @param barWidthPixels The width of a bar in pixels, at 100% zoom.
     *
     * @returns the start x-position (at 100% zoom) of the rightmost partially visible bar, if any.
     */
    private getRightPartialBarStart(scrollLeft: number, clientWidth: number, barWidthPixels: number): number {
        if (barWidthPixels <= 0 || clientWidth <= barWidthPixels) {
            return Number.MAX_SAFE_INTEGER;
        }

        const viewportRight = scrollLeft + clientWidth;
        const epsilon = 0.5;
        const remainder = viewportRight % barWidthPixels;

        // If viewportRight lands exactly on a bar boundary, there is no partial rightmost bar.
        if (remainder <= epsilon || barWidthPixels - remainder <= epsilon) {
            return Number.MAX_SAFE_INTEGER;
        }

        const rightPartialBarStart = viewportRight - remainder;

        return rightPartialBarStart > scrollLeft + epsilon ? rightPartialBarStart : Number.MAX_SAFE_INTEGER;
    }

    private handleAnimationStateChanged = (state: PlayerPlayState): Promise<boolean> => {
        const { autoFollowIsOn } = this.state;

        if (state === PlayerPlayState.Playing && !autoFollowIsOn) {
            this.setState({ autoFollowIsOn: true });
        }

        this.setPlayBeamVisible(state === PlayerPlayState.Playing);

        return Promise.resolve(true);
    };

    /**
     * Moves the view to the start after a rewind. While playback runs, the animation engine follows the play head
     * frame by frame; a stopped player has no animation, so the rewind itself has to move the view.
     *
     * @returns A promise that resolves when the view was placed at the start.
     */
    private handlePlaybackRewound = (): Promise<boolean> => {
        this.autoFollow(0);

        return Promise.resolve(true);
    };

    private handleSettingsChanged = (settings: IUISettings): Promise<boolean> => {
        const { viewerZoom, trackViewMode } = this.state;

        const viewSettings = settings.viewSettings?.arrangementViewSettings;
        const newZoom = viewSettings?.zoomLevel ?? 100;
        const newTrackViewMode = viewSettings?.displayMode ?? TrackViewMode.Grid;
        const musicFontChanged = settings.musicFont !== this.musicFont;

        if (musicFontChanged) {
            this.musicFont = settings.musicFont;
            this.staffRowGeometries.clear();
        }

        if (newZoom !== viewerZoom || newTrackViewMode !== trackViewMode) {
            this.setState({
                viewerZoom: newZoom,
                trackViewMode: newTrackViewMode,
            });
        } else if (musicFontChanged) {
            this.forceUpdate();
        }

        return Promise.resolve(true);
    };

    private handleScoreViewportMoveRequested = (position: number): Promise<boolean> => {
        const host = this.viewerRef.current;
        if (host) {
            const scrollRange = host.scrollWidth - host.clientWidth;
            host.scrollLeft = clampValue(position * scrollRange, 0, scrollRange);
        }

        return Promise.resolve(true);
    };

    private handleTrackViewModeToggled = (newTrackViewMode: TrackViewMode) => {
        const { trackViewMode: currentMode } = this.state;

        if (currentMode === newTrackViewMode) {
            return Promise.resolve(true);
        }

        this.setState({ trackViewMode: newTrackViewMode });

        return Promise.resolve(true);
    };

    private toggleMixer = (): void => {
        this.setState((previousState) => {
            return { mixerExpanded: !previousState.mixerExpanded };
        });
    };

    private handleViewerScrolled = () => {
        this.stopAutoFollowOnUserScroll();
        this.updateStaffWindow();
        this.handleTrackViewerScroll();
        this.actionBarRef.current?.layout();
    };

    /**
     * Stops auto-follow when the viewer was scrolled by the user. The auto-follow's own scrolling lands on the
     * offset it just wrote, so any other offset means the user took over — by wheel, trackpad or finger swipe
     * (touch devices report a plain scroll event, no wheel event).
     */
    private stopAutoFollowOnUserScroll = () => {
        const { autoFollowIsOn } = this.state;
        if (!autoFollowIsOn) {
            return;
        }

        const host = this.viewerRef.current;
        if (!host) {
            return;
        }

        if (Math.abs(host.scrollLeft - this.autoScrollLeft) > autoScrollTolerance) {
            this.setState({ autoFollowIsOn: false });
        }
    };

    /**
     * @returns The staff row geometry of every track, measuring a track only the first time it is asked for.
     *          The entries are dropped when the track's content or the arrangement changes.
     */
    private resolveStaffRowGeometries(): Map<number, IStaffRowGeometry> {
        const { dataModel } = this.props;
        const arrangement = dataModel.arrangement;
        if (arrangement === undefined) {
            return this.staffRowGeometries;
        }

        // A cached row belongs to the arrangement it was measured for. A loaded score brings another one, whose
        // tracks carry ids of their own, so rows of the score that is gone are dropped before a panel can lay
        // itself out against them.
        if (this.staffGeometryArrangement !== arrangement) {
            this.staffGeometryArrangement = arrangement;
            this.staffGeometryDirty = true;
            this.staffRowGeometries.clear();
        }

        for (const track of arrangement.tracks) {
            if (!this.staffRowGeometries.has(track.id)) {
                this.staffRowGeometries.set(track.id, StaffRowGeometry.ofTrack(track, arrangement, 1,
                    this.staffDisplayWidths));
            }
        }

        return this.staffRowGeometries;
    }

    /**
     * Rebuilds the column widths and offsets of the staff measures, in layout px at 100% zoom. Only the staff
     * view needs them, because only it renders a window of measures instead of all of them.
     *
     * @param barCount The number of measures in the arrangement.
     */
    private updateStaffGeometry(barCount: number): void {
        if (!this.staffGeometryDirty && this.staffColumns.length === barCount) {
            return;
        }

        const { dataModel, inEditMode } = this.props;
        const { viewerZoom } = this.state;
        const sourceWidths = MeasureLayout.columns(barCount, dataModel.arrangement?.measureWidths);
        const minimumWidth = inEditMode
            ? barActionStripWidth / (viewerZoom / 100)
            : 0;
        this.staffDisplayWidths.clear();
        this.staffColumns = sourceWidths.map((width, index) => {
            const displayWidth = Math.max(width, minimumWidth);
            this.staffDisplayWidths.set(index + 1, displayWidth);

            return displayWidth;
        });
        this.staffOffsets = MeasureLayout.offsets(this.staffColumns, staffPrefixWidth);
        this.staffGeometryDirty = false;
        this.staffRowGeometries.clear();

        this.actionBarRef.current?.layout();
    }

    /**
     * Keeps the rendered staff measures in sync with the viewport: the measures the viewport touches plus an
     * overscan, so rendering stays ahead of the scrolling. The grid view renders every measure, so this does
     * nothing there.
     */
    private updateStaffWindow(): void {
        const { arrangementPlayer, dataModel } = this.props;
        const { trackViewMode, staffWindow } = this.state;
        const host = this.viewerRef.current;
        if (trackViewMode !== TrackViewMode.Staff || !host) {
            return;
        }

        // The measure count comes from the arrangement: the player's metrics lag behind an undo that adds or
        // removes measures, and its count would lay out measures the arrangement no longer holds.
        const barCount = dataModel.arrangement?.timeParams.length ?? arrangementPlayer.scoreMetrics.bars;
        this.updateStaffGeometry(barCount);

        const visible = MeasureLayout.rangeFor(this.staffOffsets, host.scrollLeft,
            host.scrollLeft + host.clientWidth, staffWindowOverscan);
        const current = staffWindow;
        if (visible.first !== current.first || visible.last !== current.last) {
            this.setState({ staffWindow: visible });
        }
    }

    /**
     * @returns The horizontal center of every measure column, in layout px at 100% zoom. The staff view knows its
     *          columns from the measure layout, the grid view reads them from its rendered measures.
     */
    private measureCenters = (): Map<number, number> => {
        const { trackViewMode } = this.state;
        const centers = new Map<number, number>();

        if (trackViewMode === TrackViewMode.Staff) {
            for (let bar = 1; bar <= this.staffColumns.length; bar++) {
                centers.set(bar, this.staffOffsets[bar - 1] + (this.staffColumns[bar - 1] / 2));
            }

            return centers;
        }

        for (const element of this.scoreElementRegistry.findElements(ScoreElementKind.BarContainer)) {
            const location = this.scoreElementRegistry.getLocation(element);
            if (location !== undefined) {
                centers.set(location.bar, element.offsetLeft + (element.offsetWidth / 2));
            }
        }

        return centers;
    };

    /**
     * @param scrollLeft The scrollLeft of the viewer, at 100% zoom.
     * @param clientWidth The clientWidth of the viewer, at 100% zoom.
     *
     * @returns the start x-position of the rightmost partially visible staff measure, if any.
     */
    private getRightPartialMeasureStart(scrollLeft: number, clientWidth: number): number {
        if (this.staffOffsets.length === 0) {
            return Number.MAX_SAFE_INTEGER;
        }

        const viewportRight = scrollLeft + clientWidth;
        const index = MeasureLayout.columnIndexAt(this.staffOffsets, viewportRight);
        const start = this.staffOffsets[index];

        return start > scrollLeft + 0.5 ? start : Number.MAX_SAFE_INTEGER;
    }

    /**
     * Reports where a side panel's edge sits, for the spacer below the score to continue the line.
     *
     * @param target The element that carries the variable the spacer reads.
     * @param property The variable to write.
     * @param inset The panel edge's distance from the container's left or right edge, in px.
     */
    private reportPanelEdge(target: HTMLElement, property: string, inset: number): void {
        const position = `${inset}px`;
        if (target.style.getPropertyValue(property) !== position) {
            target.style.setProperty(property, position);
        }
    }

    private handleTrackViewerScroll = () => {
        const host = this.viewerRef.current;
        if (!host) {
            return;
        }

        const trackControls = this.trackControlsRef.current;
        const editSidebar = this.editSidebarRef.current;
        const container = this.trackViewerContainerRef.current;
        const viewer = this.arrangementViewerRef.current;
        if (trackControls && container && viewer) {
            // The spacer below the score continues the side panels' edges down to the footer, so it states their
            // positions as its margins. Each value names the x the panel's own border sits at.
            const containerBounds = container.getBoundingClientRect();
            this.reportPanelEdge(viewer, "--track-controls-divider-left",
                trackControls.getBoundingClientRect().right - containerBounds.left - 1);

            const sidebarInset = editSidebar === null
                ? 0
                : containerBounds.right - editSidebar.getBoundingClientRect().left - 1;
            this.reportPanelEdge(viewer, "--track-actions-divider-right", sidebarInset);
        }

        const style = window.getComputedStyle(host);
        const hostLeftPadding = parseFloat(style.paddingLeft) || 0;
        const bars = this.getVisibleBarRange(host, hostLeftPadding) ?? { startBar: 1, endBar: 1 };

        const visibleContentWidth = host.clientWidth - hostLeftPadding;
        const totalContentWidth = host.scrollWidth - hostLeftPadding;
        const maxScrollLeft = host.scrollWidth - host.clientWidth;

        const viewportWidth = totalContentWidth > 0 ? visibleContentWidth / totalContentWidth : 1;

        const viewportPosition = maxScrollLeft > 0 ? host.scrollLeft / maxScrollLeft : 0;
        void requisitions.execute("scoreViewportChanged", {
            position: viewportPosition,
            width: viewportWidth,
            startBar: bars.startBar,
            endBar: bars.endBar,
        });
    };

    private getVisibleBarRange(scrollHost: HTMLElement, leftPadding: number): IVisibleBarRange | null {
        const { trackViewMode } = this.state;
        if (trackViewMode === TrackViewMode.Staff) {
            // Only a window of measures is rendered, so the visible range comes from the measure offsets
            // instead of from the registered elements.
            const range = MeasureLayout.rangeFor(this.staffOffsets, scrollHost.scrollLeft,
                scrollHost.scrollLeft + scrollHost.clientWidth);

            return range.last < range.first ? null : { startBar: range.first, endBar: range.last };
        }

        const hostRect = scrollHost.getBoundingClientRect();
        const zoom = scrollHost.currentCSSZoom;
        const viewportLeft = hostRect.left + (leftPadding * zoom);
        const viewportRight = hostRect.right;

        const barElements = this.scoreElementRegistry.findElements(ScoreElementKind.BarContainer).sort(
            (first, second) => {
                const firstBar = this.scoreElementRegistry.getLocation(first)?.bar ?? 0;
                const secondBar = this.scoreElementRegistry.getLocation(second)?.bar ?? 0;

                return firstBar - secondBar;
            },
        );

        const visibleBars = barElements.filter((barEl) => {
            const rect = barEl.getBoundingClientRect();

            // Horizontal overlap with the visible area of the scroll host means this bar is visible.
            return rect.right > viewportLeft && rect.left < viewportRight;
        });

        if (visibleBars.length === 0) {
            return null;
        }

        const startBar = this.scoreElementRegistry.getLocation(visibleBars[0])?.bar;
        const endBar = this.scoreElementRegistry.getLocation(visibleBars[visibleBars.length - 1])?.bar;
        if (startBar === undefined || endBar === undefined) {
            return null;
        }

        return {
            startBar,
            endBar,
        };
    }

}
