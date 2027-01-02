/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import "./App.scss";
import "./print.scss";
import "./print-preview.scss";
import "./tailwind.css";

import { createRef, type ComponentChild } from "preact";
import { lazy, Suspense } from "preact/compat";

import { ErrorBoundary } from "./components/ui/ErrorBoundary.js";
import { Button } from "./components/ui/framework/Button.js";
import { Container } from "./components/ui/framework/Container.js";
import { Dropdown, type IDropdownItem } from "./components/ui/framework/Dropdown.js";
import { ProgressIndicator } from "./components/ui/framework/ProgressIndicator.js";
import { ChildAlignment, Orientation } from "./components/ui/framework/ui-types.js";
import { UIComponent } from "./components/ui/framework/UIComponent.js";
import { NotificationCenter, renderNotificationCenter } from "./components/ui/NotificationCenter/NotificationCenter.js";
import { AppFooter } from "./components/ui/Navigation/AppFooter.js";
import { ArrangementIdentity, ArrangementSaveState } from "./components/ui/Header/ArrangementIdentity.js";

import { ArrangementPlayControls } from "./components/ui/Arrangement/ArrangementPlayControls.js";
import { AnimationDiagnostics } from "./components/ui/Arrangement/AnimationDiagnostics.js";
import { ArrangementModeBar } from "./components/ui/Arrangement/ArrangementModeBar.js";
import { ArrangementViewer } from "./components/ui/Arrangement/ArrangementViewer.js";
import { ToolsBar } from "./components/ui/Arrangement/ToolsBar.js";
import { UndoRedoControls } from "./components/ui/Arrangement/UndoRedoControls.js";
import { ConfirmDialog } from "./components/ui/composites/ConfirmDialog.js";
import { NewScoreDialog } from "./components/ui/composites/NewScoreDialog.js";
import type { ReleaseNotesDialog } from "./components/ui/composites/ReleaseNotesDialog.js";
import { ScoreUrlDialog } from "./components/ui/composites/ScoreUrlDialog.js";
import { Dialog, DialogResponseClosure } from "./components/ui/framework/Dialog.js";
import { Icon } from "./components/ui/framework/Icon.js";
import { Label } from "./components/ui/framework/Label.js";
import { Portal } from "./components/ui/framework/Portal.js";
import { UIIcon } from "./components/ui/framework/UIIcon.js";
import { AppStorage, type IUISettings } from "./core/AppStorage.js";
import { PortableIds, type PortableId } from "./supplement/PortableIds.js";
import type { IArrangementCreationOptions } from "./core/Arrangement.js";
import { getSharedAudioContext } from "./core/audio-context.js";
import { Device } from "./core/Device.js";
import { EntryHandoff, EntryMode } from "./core/EntryHandoff.js";
import { MetronomeOptions } from "./core/MetronomeSound.js";
import { AppMode, RunMode } from "./core/RunMode.js";
import {
    ScoreBookChangeReason, ScoreBookDataModel, type IDemoScoreEntry, type ISbDmArrangement,
    type ISbDmInstrument, type ISbDmScore
} from "./core/ScoreBookDataModel.js";
import {
    PasteOverflowMode, PasteResultKind, ScoreClipboard, SubdivisionPasteMode, type IPasteResult,
} from "./core/ScoreClipboard.js";
import { ArrangementMigrator } from "./core/serialisation/migration/ArrangementMigrator.js";
import { stringifyPackedArrangement, tryParsePackedArrangement } from "./core/serialisation/snapshot-packing.js";
import { SmuflFontLoader } from "./core/smufl/SmuflFontLoader.js";
import { EditEntryMode, TrackViewMode, type IArrangementSnapshot } from "./core/types/general.js";
import { SelectionGranularity } from "./ui/SelectionSerializer.js";
import { UndoManager } from "./core/UndoManager.js";
import { convertErrorToString } from "./core/utils.js";
import { Messages, type INotice } from "./i18n/Messages.js";
import { ArrangementPlayer } from "./player/ArrangementPlayer.js";
import { AudioBufferPlayer } from "./player/AudioBufferPlayer.js";
import { escapeStack } from "./supplement/EscapeStack.js";
import { requisitions, type INotificationState } from "./supplement/Requisitions.js";
import { AdminSetupDialog } from "./ui/AdminSetupDialog.js";
import { ConfirmationReloadResult } from "./ui/EmailConfirmationDialog.js";
import { BackendDisconnectedDialog } from "./ui/BackendDisconnectedDialog.js";
import { BackendSetupDialog, BackendSetupMode } from "./ui/BackendSetupDialog.js";
import { LoginDialog } from "./ui/LoginDialog.js";
import type { PermissionEditor } from "./ui/PermissionEditor.js";
import { PrintSession } from "./ui/PrintSession.js";
import { SelectionManager } from "./ui/SelectionManager.js";
import { scoreDurationCaption } from "./string-helpers.js";
import type { SettingsDialog } from "./ui/SettingsDialog.js";
import type { ScoreLibrary } from "./ui/ScoreLibrary.js";
import type { UserGroupEditor } from "./ui/UserGroupEditor.js";
import type { ArchiveDialog } from "./ui/ArchiveDialog.js";
import type { TagManagerDialog } from "./ui/TagManagerDialog.js";

// The print document and its preview are only needed while printing, so the initial bundle leaves them out.
const PrintDocument = lazy(() => {
    return import("./components/ui/Print/PrintDocument.js").then((m) => {
        return { default: m.PrintDocument };
    });
});

const PrintPreview = lazy(() => {
    return import("./components/ui/Print/PrintPreview.js").then((m) => {
        return { default: m.PrintPreview };
    });
});

enum AppPhase {
    /** Checking backend health. */
    Checking,

    /** Backend not initialised — show setup form. */
    Setup,

    /** First-time installation — no admin user exists yet. */
    AdminSetup,

    /** Backend ready, no session — show login dialog. */
    Login,

    /** App fully loaded and running. */
    Running,
}

/**
 * The dialog components `App` has loaded so far, keyed by the dialog they show.
 *
 * A dialog's module is imported when the user opens it the first time; from then on the loaded component stays mounted
 * and is opened through its ref.
 */
interface IAppDialogs {
    scoreLibrary?: typeof ScoreLibrary;
    settingsDialog?: typeof SettingsDialog;
    userGroupEditor?: typeof UserGroupEditor;
    archiveDialog?: typeof ArchiveDialog;
    tagManager?: typeof TagManagerDialog;
    permissionEditor?: typeof PermissionEditor;
    releaseNotesDialog?: typeof ReleaseNotesDialog;
}

interface IAppState {
    phase: AppPhase;
    editMode: boolean;
    zenMode: boolean;
    libraryOpen: boolean;

    /** The active arrangement view mode (grid or staff notation). */
    trackViewMode: TrackViewMode;

    /**
     * The entry mode the staff view was last set to. The grid view always works with overwrite, so the
     * mode that is in effect is derived from the view mode instead of being stored.
     */
    preferredEntryMode: EditEntryMode;

    /** Token for the active score lock, if editing. */
    lockToken?: string;

    /** Conflict info when another user holds the lock. */
    lockConflict?: { email: string; lockedAt: string; };

    /** When true, the printed document is rendered into the DOM and `window.print()` will be triggered. */
    printing: boolean;

    /** When true, the full-window print preview overlay is shown. */
    printPreviewOpen: boolean;

    /** The notification center's summary, for the footer's notification button. */
    notificationState: INotificationState;

    /** Track viewer zoom in percent, mirrored from the UI settings. */
    zoom: number;

    /** True when the header folds its secondary actions into a menu. */
    compactHeader: boolean;

    /** True when the floating bars and the footer fold controls into menus. */
    compactLayout: boolean;

    /** True once the current score was saved during this session. */
    scoreSaved: boolean;

    /** When true, the backend health endpoint was unreachable. */
    backendUnreachable: boolean;

    /** Error message shown during startup when the backend or database is unreachable. */
    startupError?: string;

    /** Dialog components loaded on demand; empty until the user opens one of them. */
    dialogs: IAppDialogs;
}

export class App extends UIComponent<{}, IAppState> {
    private settingsDialogRef = createRef<SettingsDialog | null>();
    private backendSetupDialogRef = createRef<BackendSetupDialog | null>();
    private backendDisconnectedDialogRef = createRef<BackendDisconnectedDialog | null>();
    private loginDialogRef = createRef<LoginDialog | null>();
    private adminSetupDialogRef = createRef<AdminSetupDialog | null>();
    private userGroupEditorRef = createRef<UserGroupEditor | null>();
    private archiveDialogRef = createRef<ArchiveDialog | null>();
    private tagManagerRef = createRef<TagManagerDialog | null>();
    private permissionEditorRef = createRef<PermissionEditor | null>();
    private exportDialogRef = createRef<Dialog | null>();
    private scoreUrlDialogRef = createRef<ScoreUrlDialog | null>();
    private confirmDialogRef = createRef<ConfirmDialog | null>();
    private newScoreDialogRef = createRef<NewScoreDialog | null>();
    private releaseNotesDialogRef = createRef<ReleaseNotesDialog | null>();
    private arrangementViewerRef = createRef<ArrangementViewer | null>();

    /** Document title to restore after the native print dialog finishes. */
    private printDocumentTitle?: string;

    /** Resolves once the on-demand print document is mounted, so the native dialog waits for its content. */
    private printDocumentReady?: Promise<void>;
    private resolvePrintDocumentReady?: () => void;

    private dataModel = new ScoreBookDataModel();
    private scoreClipboard = new ScoreClipboard(this.dataModel);
    private smuflFontLoader = new SmuflFontLoader();

    /** Print settings of the application session, retained while the preview is closed. */
    private printSession = new PrintSession();

    /** Shown once per session: a visitor without a login edits in this browser only. */
    private localEditingHintShown = false;

    private selectionManager: SelectionManager;
    private arrangementPlayer?: ArrangementPlayer;
    private undoManager?: UndoManager;

    private selectedThemePreference = "Light+";
    private systemThemeQuery = window.matchMedia("(prefers-color-scheme: dark)");
    private compactHeaderQuery = window.matchMedia("(max-width: 900px)");
    private compactLayoutQuery = window.matchMedia("(max-width: 600px)");

    /** Both breakpoints can change independently, so one handler listens to each of their emitters. */
    private compactQueries = [this.compactHeaderQuery, this.compactLayoutQuery];
    private signInFromRunning = false;

    /** The site this app was entered from, which owns the sign-in while no session exists. */
    private siteOrigin: string | undefined;

    /** True while a sign-out hands the visitor over to that site, so no dialog of this installation opens. */
    private leavingForSite = false;

    /** True while an explicit sign-out runs, whose own dialog must not be opened a second time. */
    private signingOut = false;

    /** The curated scores a demo offers instead of the score library. */
    private demoScores: IDemoScoreEntry[] = [];

    /** True while an MP3 export is running, to keep the export button disabled. */
    private exporting = false;

    public constructor(props: {}) {
        super(props);

        this.state = {
            phase: AppPhase.Checking,
            editMode: false,
            zenMode: false,
            libraryOpen: false,
            trackViewMode: TrackViewMode.Grid,
            preferredEntryMode: EditEntryMode.Insert,
            printing: false,
            printPreviewOpen: false,
            notificationState: { newCount: 0, totalCount: 0, silent: false, showHistory: false },
            zoom: 100,
            compactHeader: this.compactHeaderQuery.matches,
            compactLayout: this.compactLayoutQuery.matches,
            scoreSaved: false,
            backendUnreachable: false,
            dialogs: {},
        };

        this.selectionManager = new SelectionManager(this.dataModel);

        this.initEventHandlers();
    }

    public override componentDidMount() {
        // The document starts with the default theme; what a session stored follows once its mode is known.
        this.applyThemePreference(this.selectedThemePreference);
        this.systemThemeQuery.addEventListener("change", this.handleSystemThemeChange);
        for (const query of this.compactQueries) {
            query.addEventListener("change", this.handleViewportResize);
        }

        window.addEventListener("afterprint", this.handleAfterPrint);
        escapeStack.setFallback(this.handleEscapeFallback);
        escapeStack.attach();

        requisitions.register("settingsChanged", this.handleSettingsChanged);
        requisitions.register("notificationStateChanged", this.handleNotificationStateChanged);
        requisitions.register("scoreBookLoaded", this.handleScoreBookLoaded);
        requisitions.register("backendDisconnected", this.handleBackendDisconnected);
        requisitions.register("authChanged", this.handleAuthChanged);
        requisitions.register("notesClicked", this.handleNoteClicked);
        requisitions.register("editModeChanged", this.handleEditModeChanged);
        requisitions.register("arrangementMutated", this.handleArrangementMutated);
        requisitions.register("timeParamsChanged", this.handleTimeParamsChange);
        requisitions.register("undoStackChanged", this.handleUndoStackChanged);
        requisitions.register("trackViewModeToggled", this.handleTrackViewModeToggled);
        requisitions.register("editEntryModeChanged", this.handleEntryModeChanged);

        void this.checkBackendThenInitialize();
    }

    public override shouldComponentUpdate(nextProps: {}, nextState: IAppState): boolean {
        const { editMode, zenMode, libraryOpen, phase, trackViewMode, printing, backendUnreachable,
            startupError, preferredEntryMode, notificationState, zoom, compactHeader, compactLayout,
            scoreSaved, printPreviewOpen, dialogs } = this.state;

        return editMode !== nextState.editMode
            || zenMode !== nextState.zenMode
            || libraryOpen !== nextState.libraryOpen || phase !== nextState.phase
            || trackViewMode !== nextState.trackViewMode
            || preferredEntryMode !== nextState.preferredEntryMode
            || printing !== nextState.printing
            || printPreviewOpen !== nextState.printPreviewOpen
            || backendUnreachable !== nextState.backendUnreachable
            || startupError !== nextState.startupError
            || notificationState !== nextState.notificationState
            || zoom !== nextState.zoom
            || compactHeader !== nextState.compactHeader
            || compactLayout !== nextState.compactLayout
            || scoreSaved !== nextState.scoreSaved
            || dialogs !== nextState.dialogs;
    }

    public override componentWillUnmount() {
        this.selectionManager.dispose();

        requisitions.unregister("timeParamsChanged", this.handleTimeParamsChange);
        this.systemThemeQuery.removeEventListener("change", this.handleSystemThemeChange);
        for (const query of this.compactQueries) {
            query.removeEventListener("change", this.handleViewportResize);
        }

        window.removeEventListener("afterprint", this.handleAfterPrint);
        escapeStack.setFallback(undefined);
        escapeStack.detach();

        requisitions.unregister("settingsChanged", this.handleSettingsChanged);
        requisitions.unregister("notificationStateChanged", this.handleNotificationStateChanged);
        requisitions.unregister("scoreBookLoaded", this.handleScoreBookLoaded);
        requisitions.unregister("backendDisconnected", this.handleBackendDisconnected);
        requisitions.unregister("authChanged", this.handleAuthChanged);
        requisitions.unregister("notesClicked", this.handleNoteClicked);
        requisitions.unregister("editModeChanged", this.handleEditModeChanged);
        requisitions.unregister("arrangementMutated", this.handleArrangementMutated);
        requisitions.unregister("undoStackChanged", this.handleUndoStackChanged);
        requisitions.unregister("trackViewModeToggled", this.handleTrackViewModeToggled);
        requisitions.unregister("editEntryModeChanged", this.handleEntryModeChanged);
    }

    public render() {
        const { phase, editMode: requestedEditMode, zenMode, libraryOpen, trackViewMode, notificationState, zoom,
            printing, printPreviewOpen, backendUnreachable, startupError, preferredEntryMode,
            compactHeader, compactLayout, dialogs } = this.state;

        const editMode = requestedEditMode && !zenMode;
        const entryMode = this.effectiveEntryMode(trackViewMode, preferredEntryMode);
        const isRunning = phase === AppPhase.Running;
        const documentationUrl = EntryHandoff.documentationUrl();
        const showAnimationDiagnostics = import.meta.env.DEV
            && new URLSearchParams(window.location.search).get("debugAnimation") === "1";

        let animationDiagnostics: ComponentChild;
        if (showAnimationDiagnostics && this.arrangementPlayer !== undefined) {
            animationDiagnostics = <AnimationDiagnostics engine={this.arrangementPlayer.animationEngine} />;
        }

        let splashContent: ComponentChild;
        switch (phase) {
            case AppPhase.Checking:
                break;

            case AppPhase.Setup:
                splashContent = (
                    <BackendSetupDialog
                        ref={this.backendSetupDialogRef}
                    />
                );

                break;

            case AppPhase.AdminSetup:
                splashContent = (
                    <AdminSetupDialog
                        ref={this.adminSetupDialogRef}
                        compact={compactLayout}
                        onContinue={this.handleAdminSetupContinue}
                    />
                );

                break;

            case AppPhase.Login:
                splashContent = (
                    <LoginDialog
                        ref={this.loginDialogRef}
                        dataModel={this.dataModel}
                    />
                );

                break;

            case AppPhase.Running:
                break;
        }

        let userButton: ComponentChild;
        let saveButton: ComponentChild;
        let newScoreButton: ComponentChild;
        let headerUndoRedo: ComponentChild;
        let editModeButton: ComponentChild;
        let shareButton: ComponentChild;
        let printButton: ComponentChild;
        let exportButton: ComponentChild;
        if (isRunning) {
            userButton = this.renderUserButton();

            saveButton = <Button
                id="saveButton"
                className="headerIconButton"
                title={Messages.text("app.saveScore")}
                disabled={!this.undoManager?.canUndo}
                onClick={this.handleSaveClick}
            >
                <Icon src={UIIcon.TrayArrowDown} />
            </Button>;

            newScoreButton = <Button
                id="newScoreButton"
                className="headerIconButton"
                title={Messages.text("app.newScore")}
                disabled={editMode}
                onClick={this.handleNewScoreClick}
            >
                <Icon src={UIIcon.NewScore} />
            </Button>;

            if (this.arrangementPlayer) {
                const editModeButtonClass = editMode
                    ? "headerActionButton headerSwitcherButton is-active"
                    : "headerActionButton headerSwitcherButton";

                editModeButton = <Button
                    id="editModeButton"
                    className={editModeButtonClass}
                    title={editMode ? Messages.text("app.exitEditMode") : Messages.text("app.enterEditMode")}
                    data-tutorial="edit-mode"
                    onClick={this.handleEditModeToggle}
                >
                    <span className="header-mode-dot" />
                    <span className="headerActionLabel">
                        {editMode ? Messages.text("app.editing") : Messages.text("app.editMode")}
                    </span>
                </Button>;

                shareButton = <Button
                    id="shareButton"
                    className="headerIconButton"
                    title={Messages.text("app.shareScore")}
                    disabled={this.dataModel.arrangement?.scoreId === undefined}
                    onClick={this.handleShareClick}
                >
                    <Icon src={UIIcon.Share} />
                </Button>;

                printButton = <Button
                    id="printButton"
                    className="headerActionButton"
                    title={Messages.text("app.printTooltip")}
                    data-tutorial="print"
                    onClick={this.handlePrintClick}
                >
                    <Icon src={UIIcon.Printer} />
                    <span className="headerActionLabel">{Messages.text("app.print")}</span>
                </Button>;

                exportButton = <Button
                    id="exportButton"
                    className="headerActionButton is-emphasis"
                    title={Messages.text("app.exportMp3")}
                    data-tutorial="export"
                    disabled={this.exporting}
                    onClick={() => {
                        void this.handleExportClick();
                    }}
                >
                    <Icon src={UIIcon.Export} />
                    <span className="headerActionLabel">
                        {this.exporting ? Messages.text("app.exporting") : Messages.text("app.export")}
                    </span>
                </Button>;
            }
        }

        if (isRunning && this.undoManager) {
            headerUndoRedo = <UndoRedoControls undoManager={this.undoManager} />;
        }

        let headerOverflow: ComponentChild;
        if (isRunning) {
            headerOverflow = this.renderHeaderOverflow();
        }

        let arrangementIdentity: ComponentChild;
        const currentArrangement = this.dataModel.arrangement;
        if (isRunning && currentArrangement) {
            arrangementIdentity = <ArrangementIdentity
                arrangement={currentArrangement}
                dataModel={this.dataModel}
                editMode={editMode}
                stats={this.arrangementStats()}
                saveState={this.arrangementSaveState()}
                compact={zenMode}
            />;
        }

        let checkingContent: ComponentChild;
        if (phase === AppPhase.Checking) {
            if (backendUnreachable) {
                checkingContent = this.renderBackendUnreachable();
            } else if (startupError) {
                checkingContent = this.renderStartupError(startupError);
            } else {
                checkingContent = (
                    <div className="progressIndicatorCard" style={{
                        position: "fixed", inset: 0, display: "flex",
                        justifyContent: "center", alignItems: "center",
                    }}>
                        <ProgressIndicator />
                    </div>
                );
            }
        }

        // A demo offers the curated catalog instead of the score library.
        let libraryButton: ComponentChild;
        if (RunMode.isDemo) {
            libraryButton = <Dropdown
                id="demoScoresButton"
                className="du-btn-ghost"
                title={Messages.text("app.demoScores")}
                icon={<Icon src={UIIcon.Library} />}
                items={this.buildDemoMenuItems()}
                closeOnSelect
            />;
        } else {
            libraryButton = <Button
                id="scoreLibraryButton"
                className="du-btn-ghost"
                title={Messages.text("header.scoreLibrary")}
                data-tutorial="score-library"
                // The library closes back onto this button, so it has to hold the focus while the modal is open.
                focusOnClick={true}
                onClick={this.handleScoreLibraryButtonClick}
            >
                <Icon src={UIIcon.Library} />
            </Button>;
        }

        const headerNavigation = (
            <Container
                id="mainToolbarButtons"
                className="toolbarButtonGroup"
                orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}
            >
                <img id="titleLogo" src={`${import.meta.env.BASE_URL}logo.svg`} />
                <Button
                    className="du-btn-ghost displayOptionsButton"
                    title={Messages.text("settings.title")}
                    data-tutorial="display-options"
                    onClick={this.handleDisplayOptionsClick}
                >
                    <Icon src={UIIcon.Gear} />
                </Button>
                {libraryButton}
                {userButton}
            </Container>
        );

        const documentButtons = (
            <Container
                id="headerDocumentButtons"
                className="toolbarButtonGroup"
                orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}
            >
                {saveButton}
                {newScoreButton}
                {headerUndoRedo}
            </Container>
        );

        let headerActions: ComponentChild;
        if (compactHeader) {
            headerActions = (
                <Container
                    id="headerActions"
                    orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}
                >
                    {saveButton}
                    {editModeButton}
                    {headerOverflow}
                </Container>
            );
        } else {
            headerActions = (
                <Container
                    id="headerActions"
                    orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}
                >
                    {documentButtons}
                    {editModeButton}
                    <div className="headerSeparator" />
                    {shareButton}
                    {printButton}
                    {exportButton}
                </Container>
            );
        }

        const appHeader = zenMode
            ? undefined : this.renderAppHeader(headerNavigation, arrangementIdentity, headerActions);

        let toolsBar: ComponentChild;
        if (editMode && trackViewMode === TrackViewMode.Staff) {
            toolsBar = <ToolsBar />;
        }

        const modeBarEntryMode = editMode && trackViewMode === TrackViewMode.Staff ? entryMode : undefined;
        let modeBar: ComponentChild;
        if (!zenMode) {
            modeBar = <ArrangementModeBar
                trackViewMode={trackViewMode}
                entryMode={modeBarEntryMode}
                onTrackViewModeChange={this.handleTrackViewModeChange}
            />;
        }

        return (
            <>
                {isRunning && (
                    <ErrorBoundary>
                        <Container
                            id="appRoot"
                            className={zenMode ? "zen-mode" : undefined}
                            orientation={Orientation.TopDown}
                            crossAlignment={ChildAlignment.Stretch}
                        >
                            <Container
                                id="appContent"
                                className={editMode ? "score-editing" : undefined}
                                orientation={Orientation.TopDown}
                                crossAlignment={ChildAlignment.Stretch}
                                style={{
                                    flex: "1 1 auto",
                                    minHeight: 0,
                                    position: "relative",
                                }}
                            >
                                {appHeader}
                                <div id="appOverlay">
                                    {modeBar}
                                    {toolsBar}
                                    {animationDiagnostics}
                                    <div id="playbackControlsHost">
                                        <ArrangementPlayControls
                                            arrangementPlayer={this.arrangementPlayer!}
                                            dataModel={this.dataModel}
                                            editMode={editMode}
                                            compact={compactLayout}
                                            data-tutorial="playback"
                                        />
                                    </div>
                                </div>
                                <div
                                    id="viewerScrollHost"
                                    style={{
                                        flex: "1 1 auto",
                                        minHeight: 0,
                                        overflow: "auto",
                                    }}
                                >
                                    {this.arrangementPlayer && <ArrangementViewer
                                        ref={this.arrangementViewerRef}
                                        arrangementPlayer={this.arrangementPlayer}
                                        dataModel={this.dataModel}
                                        selectionManager={this.selectionManager}
                                        inEditMode={editMode}
                                        zenMode={zenMode}
                                        zenIdentity={zenMode ? arrangementIdentity : undefined}
                                        entryMode={entryMode}
                                    />}
                                </div>
                            </Container>
                            <AppFooter
                                barCount={this.arrangementPlayer?.scoreMetrics.bars ?? 0}
                                zoom={zoom}
                                compact={compactLayout}
                                zenMode={zenMode}
                                version={appVersion}
                                notifications={notificationState}
                                data-tutorial="footer"
                                onZoomChange={this.handleZoomChange}
                                onToggleZenMode={this.handleToggleZenMode}
                                onToggleNotifications={this.handleToggleNotifications}
                                onShowReleaseNotes={this.handleShowReleaseNotes}
                                onShowDocumentation={
                                    documentationUrl === undefined ? undefined : this.handleShowDocumentation
                                }
                            />
                        </Container>

                        {/* Outside the app frame, so a toast stays readable above an open portal dialog. */}
                        {renderNotificationCenter()}
                        <ScoreUrlDialog ref={this.scoreUrlDialogRef} />
                        {dialogs.scoreLibrary &&
                            <dialogs.scoreLibrary
                                dataModel={this.dataModel}
                                open={libraryOpen}
                                onClose={this.handleScoreLibraryClose}
                                onAction={this.handleScoreLibraryAction}
                            />
                        }
                        {dialogs.settingsDialog &&
                            <dialogs.settingsDialog ref={this.settingsDialogRef} fontLoader={this.smuflFontLoader} />
                        }
                        <BackendDisconnectedDialog
                            ref={this.backendDisconnectedDialogRef}
                            onReconnected={() => {
                                // The app continues normally — nothing special needed.
                            }}
                        />
                        <LoginDialog
                            ref={this.loginDialogRef}
                            dataModel={this.dataModel}
                        />
                        <BackendSetupDialog
                            ref={this.backendSetupDialogRef}
                        />
                        {dialogs.userGroupEditor &&
                            <dialogs.userGroupEditor
                                ref={this.userGroupEditorRef}
                                dataModel={this.dataModel}
                                showUsers={this.dataModel.user?.isAdmin === true}
                            />
                        }
                        {dialogs.archiveDialog &&
                            <dialogs.archiveDialog
                                ref={this.archiveDialogRef}
                                dataModel={this.dataModel}
                            />
                        }
                        {dialogs.tagManager &&
                            <dialogs.tagManager
                                ref={this.tagManagerRef}
                                dataModel={this.dataModel}
                            />
                        }
                        {dialogs.permissionEditor &&
                            <dialogs.permissionEditor
                                ref={this.permissionEditorRef}
                                dataModel={this.dataModel}
                                confirmRef={this.confirmDialogRef}
                                onSaved={(entry) => {
                                    void requisitions.execute("permChanged", entry);
                                }}
                            />
                        }
                        {
                            printPreviewOpen && this.dataModel.arrangement && this.arrangementPlayer && (
                                <Suspense fallback={undefined}>
                                    <PrintPreview
                                        dataModel={this.dataModel}
                                        arrangementPlayer={this.arrangementPlayer}
                                        selectionManager={this.selectionManager}
                                        session={this.printSession}
                                        viewMode={trackViewMode}
                                        onClose={this.handlePrintPreviewClose}
                                        onPrint={this.handlePrintPreviewPrint}
                                    />
                                </Suspense>
                            )
                        }
                        {
                            printing && this.arrangementPlayer && (
                                <Suspense fallback={undefined}>
                                    <PrintDocument
                                        dataModel={this.dataModel}
                                        arrangementPlayer={this.arrangementPlayer}
                                        selectionManager={this.selectionManager}
                                        session={this.printSession}
                                        viewMode={trackViewMode}
                                        onReady={this.handlePrintDocumentReady}
                                    />
                                </Suspense>
                            )
                        }
                    </ErrorBoundary>
                )}

                <ConfirmDialog ref={this.confirmDialogRef} />
                <NewScoreDialog ref={this.newScoreDialogRef} />
                {dialogs.releaseNotesDialog && <dialogs.releaseNotesDialog ref={this.releaseNotesDialogRef} />}
                <Dialog
                    id="exportDialog"
                    ref={this.exportDialogRef}
                    caption={Messages.text("app.exportingArrangement")}
                    onClose={this.handleExportDialogClose}
                >
                    <Container
                        orientation={Orientation.TopDown}
                        gap={10}
                        style={{ minWidth: "280px" }}
                    >
                        <Label caption={Messages.text("app.exportWait")} />
                        <ProgressIndicator linear indicatorHeight={8} style={{ flex: "0 0 auto" }} />
                    </Container>
                </Dialog>

                {checkingContent}

                <Container
                    id="splashScreen"
                    className={phase === AppPhase.Setup || phase === AppPhase.AdminSetup
                        || phase === AppPhase.Login ? "splash-visible" : ""}
                    orientation={Orientation.TopDown}
                    mainAlignment={ChildAlignment.Center}
                    crossAlignment={ChildAlignment.Center}
                >
                    {!isRunning && splashContent}
                </Container>
            </>
        );
    }

    /**
     * @param target The event target to check.
     *
     * @returns True when the target accepts typed text, so shortcuts leave the key to it.
     */
    private static isEditableTarget(target: EventTarget | null): boolean {
        return target instanceof HTMLElement
            && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
    }

    /**
     * Retries the backend health check after a connection failure.
     */
    private handleRetryConnection = (): void => {
        void this.setStatePromise({ backendUnreachable: false, startupError: undefined }).then(() => {
            return this.checkBackendThenInitialize();
        });
    };

    private renderAppHeader(
        navigation: ComponentChild,
        identity: ComponentChild,
        actions: ComponentChild,
    ): ComponentChild {
        return (
            <Container
                id="headerContent"
                orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}
            >
                {navigation}
                <div className="headerSeparator" />
                {identity}
                {actions}
            </Container>
        );
    }

    /**
     * Renders the menu that holds the header's secondary actions while the window is too narrow to show them.
     *
     * @returns The overflow menu.
     */
    private renderHeaderOverflow(): ComponentChild {
        const { editMode } = this.state;

        const items: IDropdownItem[] = [
            {
                label: Messages.text("settings.title"),
                icon: <Icon src={UIIcon.Gear} />,
                onClick: this.handleDisplayOptionsClick,
            },
            {
                label: Messages.text("app.newScore"),
                icon: <Icon src={UIIcon.NewScore} />,
                disabled: editMode,
                onClick: this.handleNewScoreClick,
            },
            {
                label: Messages.text("app.undo"),
                icon: <Icon src={UIIcon.Discard} />,
                disabled: !this.undoManager?.canUndo,
                onClick: () => {
                    this.undoManager?.undo();
                },
            },
            {
                label: Messages.text("app.redo"),
                icon: <Icon src={UIIcon.Redo} />,
                disabled: !this.undoManager?.canRedo,
                onClick: () => {
                    this.undoManager?.redo();
                },
            },
            {
                label: Messages.text("app.shareScore"),
                icon: <Icon src={UIIcon.Share} />,
                disabled: this.dataModel.arrangement?.scoreId === undefined,
                onClick: this.handleShareClick,
            },
            {
                label: Messages.text("app.print"),
                icon: <Icon src={UIIcon.Printer} />,
                onClick: this.handlePrintClick,
            },
            {
                label: this.exporting ? Messages.text("app.exporting") : Messages.text("app.export"),
                icon: <Icon src={UIIcon.Export} />,
                disabled: this.exporting,
                onClick: () => {
                    void this.handleExportClick();
                },
            },
        ];

        return <Dropdown
            className="headerOverflowMenu"
            icon={<Icon src={UIIcon.Ellipsis} />}
            title={Messages.text("app.moreActions")}
            items={items}
            closeOnSelect
        />;
    }

    private renderUserButton(): ComponentChild {
        const isAdmin = this.dataModel.user?.isAdmin ?? false;

        // A demo offers no account actions at all, so the identity menu — including signing out — stays away.
        if (RunMode.current === AppMode.Normal && this.dataModel.authenticated) {
            // The identity accent is a fixed brand pair, so its foreground is fixed as well instead of following
            // the theme's text colour.
            const userMenuStyle = isAdmin
                ? {
                    backgroundColor: "var(--color-identity)",
                    color: "var(--color-identity-content)",
                }
                : undefined;

            return <Dropdown
                id="userMenu"
                icon={<Icon src={UIIcon.Account} />}
                compact
                items={this.buildUserMenuItems()}
                closeOnSelect
                style={userMenuStyle}
            />;
        }

        return <Button
            id="signInButton"
            imageOnly
            compact
            className="du-btn-ghost"
            title={Messages.text("login.title")}
            onClick={this.handleSignInClick}
        >
            <Icon
                src={UIIcon.SignIn}
            />
        </Button>;
    }

    private renderBackendUnreachable(): ComponentChild {
        return (
            <div className="backend-unreachable-card" style={{
                position: "fixed", inset: 0, display: "flex",
                flexDirection: "column", justifyContent: "center", alignItems: "center",
            }}>
                <div className="backend-unreachable-content">
                    <div className="backend-unreachable-icon">⚠️</div>
                    <h2>{Messages.text("app.serverUnreachable")}</h2>
                    <p>
                        {Messages.text("app.serverUnreachableText")}
                    </p>
                    <button className="du-btn du-btn-primary" onClick={this.handleRetryConnection}>
                        {Messages.text("errorBoundary.retry")}
                    </button>
                </div>
            </div>
        );
    }

    private renderStartupError(error: string): ComponentChild {
        return (
            <div className="backend-unreachable-card" style={{
                position: "fixed", inset: 0, display: "flex",
                flexDirection: "column", justifyContent: "center", alignItems: "center",
            }}>
                <div className="backend-unreachable-content">
                    <div className="backend-unreachable-icon">⚠️</div>
                    <h2>{Messages.text("app.connectionError")}</h2>
                    <pre className="startup-error-message">{error}</pre>
                    <button className="du-btn du-btn-primary" onClick={this.handleRetryConnection}>
                        {Messages.text("errorBoundary.retry")}
                    </button>
                </div>
            </div>
        );
    }

    private async checkBackendThenInitialize(): Promise<void> {
        let health: {
            status: string; configLoaded: boolean;
            configErrorCode?: string; configErrorParams?: Record<string, string | number>;
            initialized: boolean; hasUsers: boolean;
            dbStatus?: string; dbErrorCode?: string;
            engine?: string; host?: string; port?: number; database?: string;
        } | undefined;

        try {
            const res = await fetch("/api?action=health");
            health = await res.json() as typeof health;
        } catch {
            // Backend not reachable.
        }

        if (!health) {
            this.setState({ backendUnreachable: true });

            return;
        }

        if (!health.configLoaded) {
            await this.setStatePromise({ phase: AppPhase.Setup });
            await this.backendSetupDialogRef.current?.show({
                mode: BackendSetupMode.Fatal,
                configErrorCode: health.configErrorCode,
                configErrorParams: health.configErrorParams,
            });

            return;
        }

        if (health.status === "error") {
            const { dbStatus, dbErrorCode, engine, host, port, database } = health;

            if (dbStatus === "db_unreachable") {
                const connectionInfo = `${engine}://${host}:${port ?? ""}/${database ?? ""}`;
                const failure = dbErrorCode === undefined
                    ? Messages.text("app.databaseUnreachable")
                    : Messages.apiError(dbErrorCode);
                this.setState({
                    startupError: `${failure}\n\n`
                        + `Connection: ${connectionInfo}\n`
                        + Messages.text("app.databaseUnreachableHint"),
                });

                return;
            }

            // Schema mismatch — fall through to the db error path below.
        }

        if (!health.initialized) {
            await this.setStatePromise({ phase: AppPhase.Setup });
            await this.backendSetupDialogRef.current?.show({
                mode: BackendSetupMode.Initialize,
                dbErrorCode: health.dbErrorCode,
            });

            // Setup completed — restart the health check.
            return this.checkBackendThenInitialize();
        }

        if (health.dbErrorCode !== undefined) {
            // Pipeline: logout → setup dialog → confirmation → login → reset.
            await this.dataModel.logout();
            await this.setStatePromise({ phase: AppPhase.Setup });

            const setupResult = await this.backendSetupDialogRef.current?.show({
                mode: BackendSetupMode.Reset,
                dbErrorCode: health.dbErrorCode,
            });

            if (setupResult !== "reset") {
                return;
            }

            // Skip login when there are no users (e.g., schema broken,
            // users table missing). The backend allows emergency reset without auth.
            await this.resetBackend(health.hasUsers);

            // resetBackend restarts the boot sequence itself; this health report is stale now.
            return;
        }

        if (!health.hasUsers) {
            this.setState({ phase: AppPhase.AdminSetup }, () => {
                this.adminSetupDialogRef.current?.open();
            });

            return;
        }

        const entry = EntryHandoff.takeEntry();
        this.siteOrigin = entry?.site ?? EntryHandoff.rememberedSiteOrigin() ?? EntryHandoff.derivedSiteOrigin();
        if (this.siteOrigin !== undefined) {
            EntryHandoff.rememberSiteOrigin(this.siteOrigin);
        }

        // A handover decides the mode. Without one, a demo tab stays in the demo across reloads.
        const startsInDemo = entry === undefined ? EntryHandoff.isDemoTab() : entry.mode === EntryMode.Demo;
        if (startsInDemo) {
            // A demo neither uses the session this browser may hold nor ends it.
            EntryHandoff.rememberDemoTab();
            RunMode.enter(AppMode.Demo);
            await this.dataModel.loadDemoCapabilities();
            await this.initializeApp();

            return;
        }

        EntryHandoff.forgetDemoTab();

        const sessionRestored = await this.dataModel.restoreSession();

        if (sessionRestored) {
            RunMode.enter(AppMode.Normal);
            EntryHandoff.forgetDemoTab();
            this.applyStoredSettings();
            this.adoptDemoScore();
            await this.initializeApp();

            return;
        }

        // Without a session the application continues as a demo: with the last cached score and without reading or
        // writing any settings. A score link is tried on the way there; the loader reports itself when that score
        // is not publicly accessible.
        RunMode.enter(AppMode.Demo);

        await this.initializeApp();
    }

    /**
     * Opens the backend-disconnected dialog when the backend connection is lost.
     *
     * @returns Always true to signal the event was handled.
     */
    private handleBackendDisconnected = (): Promise<boolean> => {
        this.backendDisconnectedDialogRef.current?.open();

        return Promise.resolve(true);
    };

    private handleAuthChanged = (): Promise<boolean> => {
        const { phase } = this.state;

        if (this.leavingForSite || this.signingOut) {
            // The visitor is on the way to a sign-in, so no dialog of this installation may appear.
            return Promise.resolve(true);
        }

        if (!this.dataModel.authenticated && phase === AppPhase.Running && !RunMode.isDemo) {
            if (this.siteOrigin !== undefined) {
                // The site owns the account, so a session that ended continues as a demo instead of asking again.
                void this.continueInDemoMode();

                return Promise.resolve(true);
            }

            this.setState({ phase: AppPhase.Login }, () => {
                void this.loginDialogRef.current?.show(true).then(this.handleLoginDialogResult);
            });

            return Promise.resolve(true);
        }

        this.forceUpdate();

        return Promise.resolve(true);
    };

    private handleNoteClicked = (noteIds: number[]): Promise<boolean> => {
        const arrangement = this.dataModel.arrangement;
        if (!arrangement || noteIds.length === 0) {
            return Promise.resolve(false);
        }

        const noteId = noteIds[0];

        for (const track of arrangement.tracks) {
            for (const measure of track.measures) {
                const event = measure.noteEvents.find((e) => {
                    return e.id === noteId;
                });

                if (event?.audioData?.audioBuffer) {
                    const volume = arrangement.mainVolume / 100;

                    new AudioBufferPlayer(event.audioData.audioBuffer, getSharedAudioContext(), 0, volume);

                    return Promise.resolve(true);
                }
            }
        }

        return Promise.resolve(false);
    };

    /**
     * Handles the result of a login dialog show() call for non-pipeline paths.
     *
     * @param loggedIn Whether the user logged in successfully.
     */
    private handleLoginDialogResult = (loggedIn: boolean): void => {
        if (loggedIn) {
            this.handleLoginSuccess();
        } else {
            this.handleSignInSkipped();
        }
    };

    private handleLoginSuccess = (): void => {
        this.signInFromRunning = false;
        RunMode.enter(AppMode.Normal);

        // The session keeps its settings and its score in the session records again, whether a demo score came
        // along or not.
        EntryHandoff.forgetDemoTab();
        this.applyStoredSettings();
        this.adoptDemoScore();

        void this.initializeApp().then(() => {
            const group = this.dataModel.activeGroup;
            const notice: INotice = group === undefined
                ? {
                    key: "notice.signedInAs",
                    params: { name: this.dataModel.user?.displayName ?? this.dataModel.user?.email ?? "" },
                }
                : { key: "notice.signedInAsGroup", params: { name: group.name } };
            void requisitions.execute("showInfo", notice);
        });
    };

    /**
     * Continues after the operator confirmed the installation link: checks whether the administrator exists and signs
     * in with the credentials of the installation, so no second password entry is needed.
     *
     * @param email The address the administrator was created with.
     * @param password The password that was entered during the installation.
     *
     * @returns How far the check got, which decides what the confirmation dialog shows next.
     */
    private handleAdminSetupContinue = async (email: string, password: string): Promise<ConfirmationReloadResult> => {
        let hasUsers = false;
        try {
            const res = await fetch("/api?action=health");
            const health = await res.json() as { hasUsers?: boolean; };
            hasUsers = health.hasUsers === true;
        } catch {
            // An unreachable backend leaves the installation pending, which the dialog reports with a retry hint.
        }

        if (!hasUsers) {
            return ConfirmationReloadResult.NotConfirmed;
        }

        if (!(await this.dataModel.login(email, password)).ok) {
            // The credentials are gone (e.g. the page was reloaded in between), so the login dialog takes over.
            await this.setStatePromise({ phase: AppPhase.Login });
            void this.loginDialogRef.current?.show(true).then(this.handleLoginDialogResult);

            return ConfirmationReloadResult.LoginRequired;
        }

        this.handleLoginSuccess();

        return ConfirmationReloadResult.SignedIn;
    };

    /**
     * Called when the visitor skips the sign-in dialog, by choosing the demo or by cancelling it. The app keeps the
     * capabilities of a caller without a session.
     */
    private handleSignInSkipped = (): void => {
        if (this.signInFromRunning) {
            this.signInFromRunning = false;
            this.setState({ phase: AppPhase.Running });

            return;
        }

        // Cancelling a login leaves the app in a demo, which keeps its own score and no settings.
        RunMode.enter(AppMode.Demo);

        // If a score URL parameter was present, remove it — the user chose not to sign in.
        const params = new URL(window.location.href).searchParams;
        if (params.has("score")) {
            const url = new URL(window.location.href);
            url.searchParams.delete("score");
            window.history.replaceState(null, "", url.toString());
        }

        void this.initializeApp();
    };

    /**
     * Continues a session that has ended as a demo: the score stays on screen, its storage moves to the demo
     * record and nothing is written to the session records any more.
     */
    private async continueInDemoMode(): Promise<void> {
        RunMode.enter(AppMode.Demo);

        const [, catalog] = await Promise.all([
            this.dataModel.loadDemoCapabilities(),
            this.dataModel.listDemoScores(),
        ]);

        this.demoScores = catalog;
        this.forceUpdate();
        void requisitions.execute("showInfo", { key: "notice.sessionEndedDemo" });
    }

    /**
     * Moves an edited demo score into the session that was just established, so the work survives the login. The
     * score loses any server identity: it is a local copy, not the score it may have been loaded from.
     *
     * @returns Whether a demo score was carried over.
     */
    private adoptDemoScore(): boolean {
        const carried = AppStorage.takeDemoScore();
        if (carried === undefined) {
            return false;
        }

        const snapshot = tryParsePackedArrangement(carried, this.dataModel.instruments);
        if (!snapshot) {
            console.warn("The demo score could not be read and is dropped.");

            return false;
        }

        delete snapshot.scoreId;
        AppStorage.saveSetting("currentScoreScroll", undefined);
        AppStorage.saveCurrentScore(stringifyPackedArrangement(snapshot));
        void requisitions.execute("showInfo", { key: "notice.demoScoreCarriedOver" });

        return true;
    }

    private handleBackendSetupComplete = async (): Promise<void> => {
        try {
            const res = await fetch("/api?action=health");
            const data = await res.json() as { status: string; initialized: boolean; hasUsers: boolean; };

            if (data.initialized) {
                if (!data.hasUsers) {
                    this.setState({ phase: AppPhase.AdminSetup }, () => {
                        this.adminSetupDialogRef.current?.open();
                    });

                    return;
                }

                const sessionRestored = await this.dataModel.restoreSession();

                if (sessionRestored) {
                    RunMode.enter(AppMode.Normal);
                    EntryHandoff.forgetDemoTab();
                    this.applyStoredSettings();
                    await this.initializeApp();

                    return;
                }

                this.setState({ phase: AppPhase.Login }, () => {
                    void this.loginDialogRef.current?.show().then(this.handleLoginDialogResult);
                });

                return;
            }
        } catch {
            // Still not ready.
        }
    };

    /**
     * Applies what a session stored, once its mode is known. A demo keeps the fixed defaults instead, so nothing
     * a session kept reaches it.
     */
    private applyStoredSettings(): void {
        const settings = AppStorage.loadUISettings();
        const viewSettings = settings?.viewSettings?.arrangementViewSettings;
        const trackViewMode = viewSettings?.displayMode ?? TrackViewMode.Grid;
        const preferredEntryMode = settings?.entryMode ?? EditEntryMode.Insert;

        this.applyThemePreference(settings?.theme);
        this.applyLanguagePreference(settings?.language);
        this.selectionManager.applyPersistedModes(preferredEntryMode, trackViewMode);
        this.setState({
            trackViewMode,
            preferredEntryMode,
            zoom: viewSettings?.zoomLevel ?? 100,
        });
    }

    private async initializeApp(): Promise<void> {
        // The score is drawn with the music font from its first paint on, so the font loads next to the data.
        const musicFont = AppStorage.loadUISettings()?.musicFont;
        await Promise.all([
            this.dataModel.initialize(),
            this.smuflFontLoader.initialize({ fontId: musicFont }),
        ]);

        const params = new URL(window.location.href).searchParams;

        if (RunMode.isDemo) {
            await this.loadDemoCatalog(params);

            return;
        }

        await this.loadInitialScore(params);
    }

    /**
     * Reads the curated catalog and opens its first score when the demo has nothing stored yet.
     *
     * @param params The URL parameters of the current document.
     */
    private async loadDemoCatalog(params: URLSearchParams): Promise<void> {
        this.demoScores = await this.dataModel.listDemoScores();

        const stored = AppStorage.loadCurrentScore();
        const hasStoredScore = stored !== undefined
            && tryParsePackedArrangement(stored, this.dataModel.instruments) !== undefined;
        if (stored !== undefined && !hasStoredScore) {
            // A snapshot this build cannot read is dropped, and the demo starts with its catalog as on a first start.
            AppStorage.clearCurrentScore();
        }

        const hasScoreLink = params.get("score") !== null;

        if (!hasStoredScore && !hasScoreLink) {
            if (this.demoScores.length > 0) {
                await this.loadScorebookById(this.demoScores[0].id);
                this.setState({ phase: AppPhase.Running }, () => {
                    this.warnAboutBlockedStorage();
                });

                return;
            }

            // An installation that curates no catalog still needs something to show, so the demo opens a blank sheet.
            this.startEmptyDemoSheet();

            return;
        }

        await this.loadInitialScore(params);
    }

    /** Opens the demo's fallback content: one bar with the instruments a bateria starts with. */
    private startEmptyDemoSheet(): void {
        const names = ["Agogô 2-Bell", "Tamborim", "Caixa", "Surdo Terceira", "Surdo Segunda", "Surdo Primeira"];
        const instruments = names
            .map((name) => {
                return this.dataModel.instruments.find((instrument) => {
                    return instrument.displayName === name;
                });
            })
            .filter((instrument): instrument is ISbDmInstrument => {
                return instrument !== undefined;
            });

        this.startNewSong(instruments, { timeSignature: "4/4", tempo: 110, length: 1 });

        this.setState({ phase: AppPhase.Running }, () => {
            this.warnAboutBlockedStorage();
        });
    }

    /**
     * @param id The id of the curated score to open.
     */
    private async loadScorebookById(id: PortableId): Promise<void> {
        const [score] = await this.dataModel.fetchScoreById(id);

        if (!score) {
            void requisitions.execute("showError", { key: "notice.demoScoreLoadFailed" });

            return;
        }

        this.loadScorebook(score);
    }

    /**
     * @returns The menu entries of the curated demo scores, followed by the one import a demo offers.
     */
    private buildDemoMenuItems(): IDropdownItem[] {
        const items: IDropdownItem[] = this.demoScores.map((entry) => {
            return {
                label: entry.name,
                icon: <Icon src={UIIcon.Library} />,
                onClick: () => {
                    void this.loadScorebookById(entry.id);
                },
            };
        });

        if (items.length === 0) {
            items.push({ label: Messages.text("app.demoNoScores") });
        }

        items.push({
            label: Messages.text("app.importBananaDrum"),
            icon: <Icon src={UIIcon.CloudDownload} />,
            onClick: () => {
                void this.importBananaDrumSong();
            },
        });

        return items;
    }

    /**
     * Loads a BananaDrum song from a pasted link. It is the only import a demo offers, and it replaces the demo's
     * score without touching the library.
     */
    private async importBananaDrumSong(): Promise<void> {
        const result = await this.scoreUrlDialogRef.current?.show({
            id: "bananaDrumImportDialog",
            caption: Messages.text("app.importBananaDrumTitle"),
            icon: UIIcon.CloudDownload,
            placeholder: "https://<host-name>/?a2=...",
        });

        if (result?.closure !== DialogResponseClosure.Accept) {
            return;
        }

        const link = result.url;
        if (link === "") {
            return;
        }

        let params: URLSearchParams;
        try {
            params = new URL(link).searchParams;
        } catch {
            void requisitions.execute("showError", { key: "notice.invalidLink" });

            return;
        }

        if (!params.has("a") && !params.has("a2")) {
            void requisitions.execute("showError", { key: "notice.linkHasNoSong" });

            return;
        }

        this.loadScorebook(params);
    }

    private async loadInitialScore(params: URLSearchParams): Promise<void> {
        const hasBananaDrum = params.has("a") || params.has("a2");

        let pendingWarning: INotice | undefined;

        if (hasBananaDrum) {
            this.loadScorebook(params);
        } else {
            const scoreIdStr = params.get("score");
            if (scoreIdStr) {
                const scoreId = PortableIds.parsePortableId(scoreIdStr);
                if (scoreId !== undefined) {
                    const [score, status] = await this.dataModel.fetchScoreById(scoreId);
                    if (score) {
                        this.loadScorebook(score);
                        this.setState({ phase: AppPhase.Running }, () => {
                            this.warnAboutBlockedStorage();
                        });

                        return;
                    }

                    if (status === 404) {
                        pendingWarning = { key: "notice.scoreMissing" };
                    } else if (status === 403) {
                        pendingWarning = { key: "notice.scoreNotAccessible" };
                    } else {
                        pendingWarning = { key: "notice.scoreLoadFailed" };
                    }
                }
            }

            this.loadScorebook(undefined);
        }

        this.setState({ phase: AppPhase.Running }, () => {
            this.warnAboutBlockedStorage();

            if (pendingWarning) {
                void requisitions.execute("showWarning", pendingWarning);
            }
        });
    }

    /**
     * Tells the user that the browser denies site data, which is what keeps the app from remembering settings,
     * the cached score and the tab's session. Safari hides that switch behind its advanced settings.
     */
    private warnAboutBlockedStorage(): void {
        if (AppStorage.hasLocalStorage) {
            return;
        }

        void requisitions.execute("showWarning", { key: "notice.siteDataBlocked" });
    }

    private handleGithubClick = () => {
        window.open("https://github.com/mike-lischke/animada-score-book", "_blank");
    };

    private handleScoreLibraryButtonClick = (): void => {
        void this.handleScoreLibraryClick();
    };

    private handleScoreLibraryClick = async (): Promise<void> => {
        // The library covers the screen, so overlays that are still open would float above it.
        Portal.closeAll();

        const { dialogs } = this.state;

        if (!dialogs.scoreLibrary) {
            const { ScoreLibrary } = await import("./ui/ScoreLibrary.js");
            await new Promise<void>((resolve) => {
                this.setState({ dialogs: { ...dialogs, scoreLibrary: ScoreLibrary } }, resolve);
            });
        }

        this.setState({ libraryOpen: true });
    };

    private handleScoreLibraryClose = (): void => {
        this.setState({ libraryOpen: false });
    };

    private handleShareClick = (): void => {
        const scoreId = this.dataModel.arrangement?.scoreId;
        if (scoreId === undefined) {
            return;
        }

        const url = `${window.location.origin}${import.meta.env.BASE_URL}?score=${scoreId}`;
        void navigator.clipboard.writeText(url);
        void NotificationCenter.showInfo({ key: "notice.scoreUrlCopied" });
    };

    private handlePrintClick = () => {
        this.openPrintPreview();
    };

    private handleSaveClick = (): void => {
        void this.saveScore();
    };

    private handleNewScoreClick = (): void => {
        void this.handleNewSong();
    };

    private handleSignInClick = () => {
        // A demo that was entered from a site signs in there, where the account lives. A standalone installation
        // has no site, so its own dialog stays the fallback.
        if (this.siteOrigin !== undefined) {
            window.location.assign(`${this.siteOrigin}login`);

            return;
        }

        this.signInFromRunning = true;
        this.setState({ phase: AppPhase.Login }, () => {
            // Signing in is optional, so the dialog can be cancelled and the visitor stays in the demo.
            void this.loginDialogRef.current?.show(false).then(this.handleLoginDialogResult);
        });
    };

    private handleLogoutClick = async () => {
        // Signing out of an installation that was entered from a site returns to its login page.
        this.leavingForSite = this.siteOrigin !== undefined;
        this.signingOut = true;

        await this.dataModel.logout();
        this.dataModel.reset();

        // Dispose player and undo manager so they don't hold stale references.
        if (this.arrangementPlayer) {
            this.arrangementPlayer.dispose();
            this.arrangementPlayer = undefined;
        }

        this.undoManager?.dispose();
        this.undoManager = undefined;

        if (this.siteOrigin !== undefined) {
            window.location.assign(`${this.siteOrigin}login`);

            return;
        }

        this.signingOut = false;
        this.setState({ phase: AppPhase.Login }, () => {
            // After a logout the visitor continues in the demo instead of being forced back in.
            void this.loginDialogRef.current?.show(false).then(this.handleLoginDialogResult);
        });
    };

    /**
     * Runs the destructive backend reset: confirmation, a login when the backend demands one, then the
     * reset itself. The backend drops every table and rebuilds the schema, so the boot sequence has to
     * run again afterwards — the fresh database holds neither users nor scores any more.
     *
     * @param requiresLogin Whether the reset needs an admin session at the backend.
     */
    private async resetBackend(requiresLogin: boolean): Promise<void> {
        const confirmed = await this.confirmDialogRef.current?.show(
            Messages.text("app.resetQuestion"),
            { accept: Messages.text("app.resetDatabase"), refuse: Messages.text("action.cancel") },
            Messages.text("app.resetDatabase"),
            [Messages.text("app.resetWarning")],
        );

        if (confirmed !== DialogResponseClosure.Accept) {
            return;
        }

        if (requiresLogin) {
            await this.setStatePromise({ phase: AppPhase.Login });

            const loggedIn = await this.loginDialogRef.current?.show(true);
            if (!loggedIn) {
                return;
            }
        }

        const result = await this.dataModel.resetDatabase();

        if (!result.ok) {
            // The toast center is not mounted outside the running phase, so the failure uses the dialog.
            await this.confirmDialogRef.current?.show(
                result.error ?? Messages.text("app.resetFailed"),
                { accept: Messages.text("action.ok") },
                Messages.text("app.resetFailedTitle"),
                [Messages.text("app.resetFailedHint")],
            );
        }

        // Restart the boot sequence; the health check reports the state the database is in now.
        await this.checkBackendThenInitialize();
    }

    private buildUserMenuItems(): IDropdownItem[] {
        const { user, activeGroup } = this.dataModel;
        const items: IDropdownItem[] = [];

        if (activeGroup) {
            items.push({
                label: activeGroup.name,
                icon: <Icon src={UIIcon.Organization} />,
            });
        } else {
            items.push({
                label: user?.displayName ?? user?.email ?? "",
                icon: <Icon src={UIIcon.Account} />,
            });
        }

        if (user?.isAdmin) {
            items.push({
                label: Messages.text("admin.usersAndGroups"),
                icon: <Icon src={UIIcon.Organization} />,
                onClick: () => {
                    void this.openUserGroupEditor();
                },
            });
            items.push({
                label: Messages.text("tags.title"),
                icon: <Icon src={UIIcon.Tag} />,
                onClick: () => {
                    void this.openTagManager();
                },
            });
            items.push({
                label: Messages.text("archive.title"),
                icon: <Icon src={UIIcon.Server} />,
                onClick: () => {
                    void this.openArchiveDialog();
                },
            });
            items.push({
                label: Messages.text("app.resetBackend"),
                icon: <Icon src={UIIcon.Server} />,
                onClick: () => {
                    // The menu only shows for admins, so the backend accepts the reset without a
                    // further login.
                    void this.resetBackend(false);
                },
            });
        } else if (user) {
            items.push({
                label: Messages.text("admin.myGroups"),
                icon: <Icon src={UIIcon.Organization} />,
                onClick: () => {
                    void this.openUserGroupEditor();
                },
            });

            // A group administrator manages the tags of that group without administering the installation.
            if (this.dataModel.tags.some((tag) => {
                return tag.editable;
            })) {
                items.push({
                    label: Messages.text("tags.title"),
                    icon: <Icon src={UIIcon.Tag} />,
                    onClick: () => {
                        void this.openTagManager();
                    },
                });
            }
        }

        items.push({
            label: Messages.text("app.signOut"),
            icon: <Icon src={UIIcon.SignOut} />,
            onClick: () => {
                void this.handleLogoutClick();
            },
        });

        return items;
    }

    private openPrintPreview(): void {
        if (!this.dataModel.arrangement || !this.arrangementPlayer) {
            return;
        }

        this.setState({ printPreviewOpen: true });
    }

    private handlePrintPreviewClose = (): void => {
        this.setState({ printPreviewOpen: false });
    };

    /**
     * Prints through the native dialog. The preview stays mounted, so closing or cancelling the dialog returns to
     * the unchanged preview.
     */
    private handlePrintPreviewPrint = (): void => {
        this.startPrint();
    };

    /**
     * Opens the native print dialog on the print document. The document is drawn from the preview's layout data and
     * renderers at the print scale only: the preview's magnification, controls and margin guides are not part of it.
     */
    private startPrint(): void {
        const arrangement = this.dataModel.arrangement;
        if (!arrangement) {
            return;
        }

        this.printDocumentTitle = document.title;
        document.title = `${arrangement.title} \u2014 Animada Score Book`;

        // The sheets state their own margins, running headers and page numbers, so a page holds them edge to edge.
        const pageStyle = document.createElement("style");
        pageStyle.id = "print-page-style";
        pageStyle.textContent = `@page { size: A4 ${this.printSession.pageSetup.orientation}; margin: 0; }`;
        document.head.appendChild(pageStyle);

        document.body.classList.add("printing");

        // The document is loaded on demand, so printing waits for the mount that its component reports.
        this.printDocumentReady = new Promise<void>((resolve) => {
            this.resolvePrintDocumentReady = resolve;
        });

        this.setState({ printing: true }, () => {
            void this.printAfterLayout();
        });
    }

    /**
     * Waits for the print document's fonts and layout, then opens the native print dialog.
     */
    private async printAfterLayout(): Promise<void> {
        await this.printDocumentReady;

        const fontsReady = (document as { fonts?: { ready?: Promise<unknown>; }; }).fonts?.ready
            ?? Promise.resolve();
        await fontsReady;

        // One more frame, so the print DOM is laid out before the dialog takes its snapshot.
        await new Promise<void>((resolve) => {
            requestAnimationFrame(() => {
                resolve();
            });
        });

        window.print();
    }

    private handleAfterPrint = (): void => {
        document.body.classList.remove("printing");
        document.getElementById("print-page-style")?.remove();

        if (this.printDocumentTitle !== undefined) {
            document.title = this.printDocumentTitle;
            this.printDocumentTitle = undefined;
        }

        this.setState({ printing: false });
    };

    /** Releases the print handshake once the on-demand document is in the DOM. */
    private handlePrintDocumentReady = (): void => {
        this.resolvePrintDocumentReady?.();
    };

    private handleDisplayOptionsClick = (): void => {
        void this.openSettingsDialog();
    };

    private handleSettingsChanged = (settings: IUISettings): Promise<boolean> => {
        this.applyThemePreference(settings.theme);
        this.applyLanguagePreference(settings.language);

        const zoom = settings.viewSettings?.arrangementViewSettings?.zoomLevel ?? 100;
        const { zoom: currentZoom } = this.state;
        if (zoom !== currentZoom) {
            this.setState({ zoom });
        }

        const arrangement = this.dataModel.arrangement;
        if (arrangement) {
            arrangement.metronomeSound = MetronomeOptions.soundOf(settings.metronomeSound)
                ?? MetronomeOptions.defaultSound;
            arrangement.metronomeVolume = MetronomeOptions.volumeOf(settings.metronomeVolume);
        }

        return Promise.resolve(true);
    };

    private handleTrackViewModeChange = (mode: TrackViewMode): void => {
        const settings = AppStorage.loadUISettings() ?? {};
        settings.viewSettings ??= {};
        settings.viewSettings.arrangementViewSettings ??= {};
        settings.viewSettings.arrangementViewSettings.displayMode = mode;
        AppStorage.saveUISettings(settings);

        void requisitions.execute("trackViewModeToggled", mode);
    };

    private handleTrackViewModeToggled = (mode: TrackViewMode): Promise<boolean> => {
        this.setState({ trackViewMode: mode });

        return Promise.resolve(true);
    };

    private handleEntryModeChanged = (mode: EditEntryMode): Promise<boolean> => {
        AppStorage.saveSetting("entryMode", mode);
        this.setState({ preferredEntryMode: mode });

        return Promise.resolve(true);
    };

    /**
     * Resolves the entry mode the button shows. The grid view always works with overwrite, so it never
     * offers insert.
     *
     * @param viewMode The active view mode.
     * @param preferred The mode the staff view was last set to.
     *
     * @returns The entry mode in effect.
     */
    private effectiveEntryMode(viewMode: TrackViewMode, preferred: EditEntryMode): EditEntryMode {
        return viewMode === TrackViewMode.Staff ? preferred : EditEntryMode.Overwrite;
    }

    private handleSystemThemeChange = (): void => {
        if (this.selectedThemePreference === "Auto") {
            this.applyThemePreference("Auto");
        }
    };

    /** Re-evaluates both breakpoints when the viewport size changed and updates only the flags that differ. */
    private handleViewportResize = (): void => {
        const compactHeader = this.compactHeaderQuery.matches;
        const compactLayout = this.compactLayoutQuery.matches;
        const { compactHeader: currentHeader, compactLayout: currentLayout } = this.state;

        if (compactHeader !== currentHeader || compactLayout !== currentLayout) {
            this.setState({ compactHeader, compactLayout });
        }
    };

    private applyThemePreference(themePreference?: string): void {
        this.selectedThemePreference = themePreference ?? "Light+";
        const appliedTheme = this.selectedThemePreference === "Auto"
            ? (this.systemThemeQuery.matches ? "Dark+" : "Light+")
            : this.selectedThemePreference;
        document.documentElement.setAttribute("data-theme", appliedTheme);
    }

    /**
     * Switches the interface language. A change re-renders the whole tree, because every component reads its text
     * through the message catalog.
     *
     * @param languagePreference The language the user picked, or undefined for the browser's choice.
     */
    private applyLanguagePreference(languagePreference?: string): void {
        if (Messages.setLanguage(languagePreference)) {
            this.forceUpdate();
        }
    }

    private handleScoreLibraryAction = async (action: string, data?: ISbDmScore,
        tagIds?: PortableId[]): Promise<boolean> => {
        const { editMode } = this.state;

        if (action === "new") {
            await new Promise<void>((resolve) => {
                this.setState({ libraryOpen: false }, resolve);
            });

            // A score created from a filtered list starts with the active AND group's tags.
            await this.handleNewSong(tagIds ?? []);

            return true;
        }

        if (action === "import") {
            // See if the clipboard has a valid score URL.
            let content = "";

            // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
            if (navigator.clipboard?.readText) {
                try {
                    const clipboardText = await navigator.clipboard.readText();
                    if (clipboardText && clipboardText.trim().length > 0) {
                        try {
                            new URL(clipboardText);
                            content = clipboardText;
                        } catch {
                            // Not a valid URL, ignore.
                        }
                    }
                } catch {
                    // Clipboard access denied (e.g. iOS permission not granted) — proceed
                    // with an empty pre-fill so the user can still type the URL manually.
                }
            }

            const result = await this.scoreUrlDialogRef.current?.show({
                id: "importScoreDialog",
                caption: Messages.text("app.importScoreTitle"),
                icon: UIIcon.CloudDownload,
                placeholder: "https://<host-name>/?t=...",
                value: content,
            });

            if (result?.closure !== DialogResponseClosure.Accept) {
                return false;
            }

            const url = result.url;
            if (url === "") {
                return false;
            }

            try {
                const params = new URL(url).searchParams;
                const title = params.get("t") ?? Messages.text("app.importedScoreTitle");

                // Migrate the BananaDrum link to the current schema version and store the result as a compact
                // snapshot.
                const { arrangement } = ArrangementMigrator.migrateToArrangement(
                    params,
                    this.dataModel.instruments,
                );
                arrangement.title = title;
                const packedContent = stringifyPackedArrangement(arrangement.toSnapshot());
                await this.dataModel.addScore(title, packedContent);

                return true;
            } catch (error) {
                const message = convertErrorToString(error);
                void NotificationCenter.showError({ key: "notice.unexpectedError", params: { detail: message } });

                return false;
            }
        }

        if (!data) {
            return false;
        }

        switch (action) {
            case "load": {
                if (editMode) {
                    const exited = await this.confirmExitEditMode();

                    if (!exited) {
                        return false;
                    }
                }

                const score = await this.dataModel.ensureScoreContent(data);
                if (!score) {
                    return false;
                }

                // A score that cannot be read leaves the library open, so the user can pick another one.
                if (!this.loadScorebook(score)) {
                    return false;
                }

                this.setState({ libraryOpen: false }, () => {
                    this.arrangementViewerRef.current?.focusInput();
                });

                break;
            }

            case "remove": {
                const result = await this.confirmDialogRef.current?.show(
                    Messages.format("app.deleteQuestion", { name: data.name }),
                    {
                        accept: Messages.text("action.delete"),
                        refuse: Messages.text("action.cancel"),
                    },
                    Messages.text("app.deleteConfirmation"),
                    [Messages.text("app.deleteWarning"), Messages.text("app.deleteWarningHint")],
                );

                if (result !== DialogResponseClosure.Accept) {
                    return false;
                }

                try {
                    await this.dataModel.deleteEntry(data);
                } catch (error) {
                    const message = convertErrorToString(error);
                    void NotificationCenter.showError({ key: "notice.unexpectedError", params: { detail: message } });

                    return false;
                }

                break;
            }

            case "managePerm": {
                // The editor hangs on the button that opened it, so its arrow can point at that button.
                const button = document.querySelector<HTMLElement>(`#score-card-permissions-${data.id}`);
                const card = document.querySelector<HTMLElement>(`.score-card[data-score-id="${data.id}"]`);
                const anchor = button ?? card;

                if (anchor) {
                    void this.openPermissionEditor(anchor.getBoundingClientRect(), data);
                }

                return false;
            }

            default:
        }

        return true;
    };

    /**
     * Creates the undo manager for the current arrangement. It remembers the selection of every edit,
     * so an undo puts the cursor back where the undone edit was made.
     *
     * @returns The undo manager to use.
     */
    private createUndoManager(): UndoManager {
        return new UndoManager(this.dataModel, () => {
            return this.selectionManager.serialisedSelection;
        });
    }

    /**
     * Loads an arrangement into the app: a snapshot, URL parameters or a score entry.
     *
     * @param source The arrangement to load; without one the score stored for the session is restored.
     *
     * @returns True when an arrangement was loaded, false when the source could not be read.
     */
    private loadScorebook(source?: IArrangementSnapshot | URLSearchParams | ISbDmScore): boolean {
        let resolvedSource: IArrangementSnapshot | URLSearchParams | ISbDmScore | undefined;

        if (source) {
            resolvedSource = source;
        } else {
            // Try to load the last opened score from localStorage, if available and no other source is provided.
            const lastScoreString = AppStorage.loadCurrentScore();
            if (lastScoreString) {
                resolvedSource = tryParsePackedArrangement(lastScoreString, this.dataModel.instruments);
                if (!resolvedSource) {
                    // An unreadable record is dropped, so the next start begins with a clean score.
                    AppStorage.clearCurrentScore();
                }
            }
        }

        let arrangement = this.dataModel.arrangement!;
        if (resolvedSource) {
            let loaded: ISbDmArrangement;
            try {
                loaded = this.dataModel.loadArrangement(resolvedSource);
            } catch (error) {
                const message = convertErrorToString(error);
                console.error(message);
                void requisitions.execute("showError", { key: "notice.unexpectedError", params: { detail: message } });

                return false;
            }

            // The running player keeps going until the new arrangement is known to be readable.
            this.arrangementPlayer?.dispose();
            arrangement = loaded;
        }

        this.undoManager?.dispose();
        this.undoManager = this.createUndoManager();
        this.arrangementPlayer = new ArrangementPlayer(this.dataModel);

        if (arrangement.title) {
            document.title = arrangement.title + " - Animada Score Book";
        }

        if (arrangement.scoreId === undefined && (source !== undefined || resolvedSource === undefined)) {
            AppStorage.saveSetting("currentScoreScroll", undefined);
        }

        AppStorage.saveCurrentScore(
            stringifyPackedArrangement(arrangement.toSnapshot()),
        );

        this.forceUpdate();

        const { editMode } = this.state;

        const settings = AppStorage.loadUISettings();
        if (settings?.editMode && !editMode) {
            void requisitions.execute("editModeChanged", true);
        }

        return true;
    }

    private initEventHandlers(): void {
        window.addEventListener("keydown", (event) => {
            this.handleKeyDown(event);
        });

        window.addEventListener("contextmenu", (event) => {
            event.preventDefault();
        });
    }

    /** Runs for Escape only when no portal, popup or popover is open. */
    private handleEscapeFallback = (): void => {
        const { zenMode } = this.state;

        if (!zenMode) {
            this.selectionManager.clearSelection();
        }
    };

    private handleKeyDown(event: KeyboardEvent): void {
        const { editMode: requestedEditMode, zenMode } = this.state;
        const editMode = requestedEditMode && !zenMode;

        // Autofill and assistive tools can deliver a key event without a printable key, so reading it is guarded.
        const key = typeof event.key === "string" ? event.key.toLowerCase() : "";

        // Ctrl/Cmd+S saves the score in edit mode.
        if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key === "s") {
            event.preventDefault();
            if (editMode) {
                void this.saveScore();
            }

            return;
        }

        // Ctrl/Cmd+P opens the print preview instead of the native print dialog.
        if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key === "p") {
            event.preventDefault();
            this.openPrintPreview();

            return;
        }

        // Clipboard operations. Copy works in every mode; cut/paste require edit mode.
        if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
            if (key === "x" || key === "c" || key === "v") {
                const editable = App.isEditableTarget(event.target);
                const selection = window.getSelection();
                const hasTextSelection = selection !== null && !selection.isCollapsed;

                if (!editable && !hasTextSelection) {
                    event.preventDefault();

                    if (key === "x") {
                        if (editMode) {
                            this.cutSelection();
                        }
                    } else if (key === "c") {
                        this.copySelection();
                    } else if (editMode) {
                        void this.pasteSelection();
                    }
                }

                return;
            }
        }

        // G and S switch the score view, the shortcuts the mode bar names in its tooltips.
        if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
            if ((key === "g" || key === "s") && !App.isEditableTarget(event.target)) {
                event.preventDefault();
                this.handleTrackViewModeChange(key === "g" ? TrackViewMode.Grid : TrackViewMode.Staff);

                return;
            }
        }

        switch (event.key) {
            case "Alt": {
                event.preventDefault();

                break;
            }

            // Undo/Redo: We have different conventions between Mac and Windows
            // Windows: ctrl+z / ctrl+y
            // Mac: command+z / command+shift+z
            // We allow overlap for maximum cross-browser consistency, except where it actually causes confusion
            case "z": {
                if (!zenMode && (event.ctrlKey || event.metaKey)) {
                    if (event.shiftKey) {
                        this.undoManager?.redo();
                    } else {
                        // Standard redo on Mac, and no problem to allow it on Windows
                        this.undoManager?.undo();
                    } // With ctrl, this doesn't even trigger on Mac. Seems harmless to include it anyway.
                }

                break;
            }

            case "y": {
                // We do not allow command+y to redo on Mac
                // On Chrome, Firefox, and Safari, it triggers browser things, and so is very confusing to also redo
                if (!zenMode && event.ctrlKey) {
                    this.undoManager?.redo();
                }

                break;
            }
        }
    }

    private copySelection(): void {
        this.scoreClipboard.copy([...this.selectionManager.currentSelection.values()]);
    }

    private cutSelection(): void {
        this.scoreClipboard.cut([...this.selectionManager.currentSelection.values()]);
    }

    private async pasteSelection(): Promise<void> {
        const entries = [...this.selectionManager.currentSelection.values()];
        const { trackViewMode } = this.state;

        // The grid shortens content that does not fit its cells, while the staff keeps the copied
        // notes as they are and lets the following notes give way. The display mode is read from the
        // same setting the viewers render with, because the state value only follows the toggle.
        const displayMode = AppStorage.loadUISettings()?.viewSettings?.arrangementViewSettings?.displayMode
            ?? trackViewMode;
        const overflowMode = displayMode === TrackViewMode.Staff
            ? PasteOverflowMode.Shift
            : PasteOverflowMode.Truncate;

        // Every entry marks a single note (a click) rather than a range: the pasted content keeps
        // its length and is anchored at the selection instead of being spread over it.
        const singleNote = entries.every((entry) => {
            return entry.granularity === SelectionGranularity.Note;
        });

        let result = this.scoreClipboard.paste(entries, { overflowMode, singleNote });

        if (result.kind === PasteResultKind.NeedsTrackCreation) {
            const confirmed = await this.confirmTrackCreation(result.missingInstrumentIds ?? []);
            if (confirmed) {
                result = this.scoreClipboard.paste(entries, { createTrack: true, overflowMode, singleNote });
            }
        } else if (result.kind === PasteResultKind.NeedsSubdivisionMode) {
            const mode = await this.confirmSubdivisionMode();
            if (mode !== undefined) {
                result = this.scoreClipboard.paste(entries, { subdivisionMode: mode, overflowMode, singleNote });
            }
        }

        if (result.kind === PasteResultKind.Success && result.selectionInvalidated) {
            this.selectionManager.clearSelection();
        }

        this.showPasteResult(result);
    }

    private async confirmSubdivisionMode(): Promise<SubdivisionPasteMode | undefined> {
        const closure = await this.confirmDialogRef.current?.show(
            Messages.text("app.subdivisionModeQuestion"),
            {
                accept: Messages.text("app.newSubdivision"),
                alternative: Messages.text("app.tileSubdivision"),
                refuse: Messages.text("app.dissolveSubdivision"),
                default: Messages.text("app.newSubdivision"),
            },
            Messages.text("app.pasteSubdivision"),
        );

        switch (closure) {
            case DialogResponseClosure.Accept: {
                return SubdivisionPasteMode.NewBase;
            }

            case DialogResponseClosure.Alternative: {
                return SubdivisionPasteMode.Tile;
            }

            case DialogResponseClosure.Decline: {
                return SubdivisionPasteMode.Dissolve;
            }

            default: {
                return undefined;
            }
        }
    }

    private async confirmTrackCreation(missingInstrumentIds: PortableId[]): Promise<boolean> {
        const names = missingInstrumentIds.map((instrumentId) => {
            return this.dataModel.instruments.find((instrument) => {
                return instrument.id === instrumentId;
            })?.displayName ?? instrumentId;
        }).join(", ");

        const closure = await this.confirmDialogRef.current?.show(
            Messages.format("app.trackCreationQuestion", { instruments: names }),
            {
                accept: Messages.text("app.createTrack"),
                refuse: Messages.text("action.cancel"),
                default: Messages.text("app.createTrack"),
            },
            Messages.text("app.pasteTrack"),
        );

        return closure === DialogResponseClosure.Accept;
    }

    private showPasteResult(result: IPasteResult): void {
        switch (result.kind) {
            case PasteResultKind.InstrumentMismatch: {
                void requisitions.execute("showWarning", { key: "notice.pasteInstrumentMismatch" });

                break;
            }

            case PasteResultKind.MeterMismatch: {
                void requisitions.execute("showWarning", { key: "notice.pasteMeterMismatch" });

                break;
            }

            case PasteResultKind.TrackCountMismatch: {
                void requisitions.execute("showWarning", { key: "notice.pasteTrackCountMismatch" });

                break;
            }

            case PasteResultKind.TooComplex: {
                void requisitions.execute("showWarning", { key: "notice.pasteSubdivisionMix" });

                break;
            }
        }
    }

    private handleEditModeToggle = (): void => {
        const { editMode } = this.state;

        if (editMode) {
            void this.confirmExitEditMode();
        } else {
            void requisitions.execute("editModeChanged", true);
        }
    };

    private handleToggleZenMode = (): void => {
        const { zenMode } = this.state;
        const enabled = !zenMode;
        this.setState({ zenMode: enabled, libraryOpen: false });
        void requisitions.execute("zenModeChanged", enabled);
    };

    private confirmExitEditMode = async (): Promise<boolean> => {
        // A visitor without a session keeps the local copy: there is nothing to save and no lock to release.
        if (!this.dataModel.authenticated) {
            AppStorage.saveSetting("editMode", false);
            this.dataModel.lockToken = undefined;
            this.setState({ editMode: false, lockToken: undefined, lockConflict: undefined });
            void requisitions.execute("editModeChanged", false);

            return true;
        }

        if (this.undoManager?.canUndo) {
            const actions = {
                accept: Messages.text("app.saveChanges"),
                refuse: Messages.text("setList.stayInEditMode"),
                alternative: Messages.text("app.ignoreChanges"),
                default: Messages.text("setList.stayInEditMode"),
            };
            const confirmed = await this.confirmDialogRef.current?.show(
                Messages.text("app.unsavedChangesQuestion"), actions);

            if (confirmed === DialogResponseClosure.Decline || confirmed === DialogResponseClosure.Cancel) {
                return false;
            }

            if (confirmed === DialogResponseClosure.Accept) {
                const saved = await this.saveScore();
                if (!saved) {
                    return false;
                }
            }

            if (confirmed === DialogResponseClosure.Alternative) {
                this.undoManager.discardChanges();
            }
        }

        AppStorage.saveSetting("editMode", false);

        const { lockToken } = this.dataModel;

        if (lockToken) {
            const arrangement = this.dataModel.arrangement;

            if (arrangement) {
                if (arrangement.scoreId !== undefined) {
                    await this.dataModel.unlockScore(arrangement.scoreId, lockToken);
                }
            }
        }

        this.dataModel.lockToken = undefined;
        this.setState({ editMode: false, lockToken: undefined, lockConflict: undefined });
        void requisitions.execute("editModeChanged", false);

        return true;
    };

    private handleNewSong = async (tagIds: PortableId[] = []): Promise<void> => {
        const instruments = [...this.dataModel.instruments].sort((left, right) => {
            return left.displayOrder - right.displayOrder || left.displayName.localeCompare(right.displayName);
        });

        const settings = AppStorage.loadUISettings()?.scoreCreationSettings;

        const result = await this.newScoreDialogRef.current?.show({
            items: instruments.map((instrument) => {
                return {
                    id: instrument.id,
                    label: instrument.displayName,
                    icon: instrument.image.filePath,
                    value: instrument,
                };
            }),
            defaultSettings: settings,
        });

        if (result?.closure !== DialogResponseClosure.Accept) {
            return;
        }

        const selectedInstruments = result.selectedItems
            .map((item) => {
                return item.value as ISbDmInstrument | undefined;
            })
            .filter((instrument): instrument is ISbDmInstrument => {
                return instrument !== undefined;
            });

        if (selectedInstruments.length === 0) {
            void requisitions.execute("showWarning", { key: "notice.selectInstrument" });

            return;
        }

        AppStorage.saveSetting("scoreCreationSettings", {
            timeSignature: result.timeSignature,
            tempo: String(result.tempo),
            barCount: result.barCount,
            instruments: selectedInstruments.map((instrument) => {
                return instrument.id;
            }),
        });

        this.startNewSong(selectedInstruments, {
            title: result.title,
            timeSignature: result.timeSignature,
            pulse: result.pulse,
            length: result.barCount,
            tempo: result.tempo,
        }, tagIds);
    };

    private startNewSong(instruments: ISbDmInstrument[], options: IArrangementCreationOptions,
        tagIds: PortableId[] = []): void {
        if (this.arrangementPlayer) {
            this.arrangementPlayer.dispose();
        }

        AppStorage.saveSetting("currentScoreScroll", undefined);
        const arrangement = this.dataModel.startNewArrangement(instruments, options, tagIds);

        this.undoManager?.dispose();
        this.undoManager = this.createUndoManager();
        this.arrangementPlayer = new ArrangementPlayer(this.dataModel);

        if (arrangement.title) {
            document.title = arrangement.title + " - Animada Score Book";
        }

        AppStorage.saveCurrentScore(stringifyPackedArrangement(arrangement.toSnapshot()));

        this.forceUpdate();

        void requisitions.execute("editModeChanged", true);
    }

    private handleEditModeChanged = async (enabled: boolean): Promise<boolean> => {
        AppStorage.saveSetting("editMode", enabled);

        if (enabled) {
            const arrangement = this.dataModel.arrangement;

            if (!arrangement) {
                return Promise.resolve(true);
            }

            // Without a session the score cannot be locked and nothing can be saved. The edits stay in this browser,
            // which is what a visitor who wants to try the editor expects.
            if (arrangement.scoreId !== undefined && this.dataModel.authenticated) {
                const data = await this.dataModel.lockScore(arrangement.scoreId);

                if (data.success && data.token) {
                    this.dataModel.lockToken = data.token;
                    this.setState({ editMode: true, lockToken: data.token, lockConflict: undefined });

                    return Promise.resolve(true);
                }

                if (data.locked) {
                    this.setState({
                        editMode: false,
                        lockConflict: { email: data.email!, lockedAt: data.lockedAt! },
                    });

                    void requisitions.execute("showWarning", {
                        key: "notice.scoreEditedBy",
                        params: { email: data.email!, time: this.formatLockTimestamp(data.lockedAt!) },
                    });

                    return Promise.resolve(true);
                }

                // The backend refused the lock for a reason of its own. Editing without it would only fail at the
                // save, so the mode stays off and the reason is stated. A session that ended can be renewed with a
                // login; a missing permission cannot.
                if (data.status === 401) {
                    AppStorage.saveSetting("editMode", false);
                    this.setState({ editMode: false });
                    void requisitions.execute("showWarning", { key: "notice.sessionEndedEdit" });
                    void this.loginDialogRef.current?.show().then(this.handleLoginDialogResult);

                    return Promise.resolve(true);
                }

                if (data.status === 403) {
                    AppStorage.saveSetting("editMode", false);
                    this.setState({ editMode: false });
                    void requisitions.execute("showError", { key: "notice.noEditPermission" });

                    return Promise.resolve(true);
                }
            }

            if (!this.dataModel.authenticated && !this.localEditingHintShown) {
                this.localEditingHintShown = true;
                void requisitions.execute("showInfo", { key: "notice.editingLocally" });
            }

            this.setState({ editMode: true });
        } else {
            // Save before unlocking. Stay in edit mode if save fails. Without a session there is nothing to save.
            if (this.dataModel.authenticated) {
                const saved = await this.saveScore();
                if (!saved) {
                    return Promise.resolve(true);
                }
            }

            const { lockToken } = this.dataModel;

            if (lockToken) {
                const arrangement = this.dataModel.arrangement;

                if (arrangement) {
                    if (arrangement.scoreId !== undefined) {
                        await this.dataModel.unlockScore(arrangement.scoreId, lockToken);
                    }
                }
            }

            this.dataModel.lockToken = undefined;
            this.setState({ editMode: false, lockToken: undefined, lockConflict: undefined });
        }

        return Promise.resolve(true);
    };

    /**
     * Converts a MySQL TIMESTAMP string (e.g. "2026-08-11 12:34:56") to a locale-formatted
     * date string. Handles undefined/malformed input gracefully.
     *
     * @param lockedAt The raw TIMESTAMP value from the database.
     *
     * @returns A human-readable date string, or the unknown text if the input is invalid.
     */
    private formatLockTimestamp(lockedAt: string): string {
        if (!lockedAt) {
            return Messages.text("app.unknownTime");
        }

        // MySQL TIMESTAMP: "2026-08-11 12:34:56" → "2026-08-11T12:34:56Z"
        // JS Date ISO: already has "T", keep as-is
        const normalised = lockedAt.includes("T") ? lockedAt : lockedAt.replace(" ", "T") + "Z";
        const date = new Date(normalised);

        if (isNaN(date.getTime())) {
            return Messages.text("app.unknownTime");
        }

        return Messages.date(date, { dateStyle: "short", timeStyle: "short" });
    }

    private async saveScore(): Promise<boolean> {
        const arrangement = this.dataModel.arrangement;
        if (!arrangement) {
            return true;
        }

        if (!this.undoManager?.canUndo) {
            return true;
        }

        if (!this.dataModel.authenticated) {
            // Signing in reloads the score, so the prompt stays a hint instead of opening the login dialog here.
            void requisitions.execute("showWarning", { key: "notice.signInToSave" });

            return false;
        }

        const previousScoreId = arrangement.scoreId;
        const previousLockToken = this.dataModel.lockToken;

        try {
            const content = await this.dataModel.saveArrangement();
            if (content) {
                AppStorage.saveCurrentScore(content);
                this.undoManager.clearHistory();

                this.setState({ scoreSaved: true });
                void requisitions.execute("showInfo", { key: "notice.scoreSaved" });

                if (previousLockToken && arrangement.scoreId !== undefined
                    && arrangement.scoreId !== previousScoreId) {
                    await this.relockRecreatedScore(arrangement.scoreId);
                }

                return true;
            }

            // The backend refused the save without content, which only happens when it could not be reached.
            void requisitions.execute("showError", { key: "notice.saveUnreachable" });

            return false;
        } catch (error) {
            const message = convertErrorToString(error);
            void requisitions.execute("showError", { key: "notice.unexpectedError", params: { detail: message } });

            return false;
        }
    }

    private async relockRecreatedScore(scoreId: PortableId): Promise<void> {
        let reason = Messages.text("app.lockNotGranted");

        try {
            const lock = await this.dataModel.lockScore(scoreId);
            if (lock.success && lock.token) {
                this.dataModel.lockToken = lock.token;
                this.setState({ lockToken: lock.token });

                return;
            }

            if (lock.status !== undefined) {
                reason = `The backend returned HTTP ${lock.status}.`;
            }
        } catch (error) {
            reason = convertErrorToString(error);
        }

        this.setState({ lockToken: undefined }, () => {
            void requisitions.execute("editModeChanged", false);
        });
        void requisitions.execute("showWarning", { key: "notice.lockNotRenewed", params: { reason } });
    }

    private handleTimeParamsChange = (): Promise<boolean> => {
        this.forceUpdate();

        return Promise.resolve(true);
    };

    private handleArrangementMutated = (): Promise<boolean> => {
        this.dataModel.persistCurrentScore();

        return Promise.resolve(true);
    };

    private handleUndoStackChanged = (): Promise<boolean> => {
        this.forceUpdate();

        return Promise.resolve(true);
    };

    private handleScoreBookLoaded = (reason: ScoreBookChangeReason): Promise<boolean> => {
        // A newly loaded arrangement starts unsaved; library refreshes and renames leave the edit state alone. The
        // temporary print widths and the print track selection belong to the score that was shown before.
        if (reason === ScoreBookChangeReason.ScoreLoaded) {
            this.printSession.forgetAllArrangements();
            this.setState({ scoreSaved: false });
        }

        return Promise.resolve(true);
    };

    private handleNotificationStateChanged = (state: INotificationState): Promise<boolean> => {
        this.setState({ notificationState: state });

        return Promise.resolve(true);
    };

    private handleToggleNotifications = (): void => {
        NotificationCenter.toggleHistory();
    };

    private handleZoomChange = (zoom: number): void => {
        const settings = AppStorage.loadUISettings() ?? {};
        settings.viewSettings ??= {};
        settings.viewSettings.arrangementViewSettings ??= {};
        settings.viewSettings.arrangementViewSettings.zoomLevel = zoom;
        AppStorage.saveUISettings(settings);
        this.setState({ zoom });
        void requisitions.execute("settingsChanged", settings);
    };

    private handleShowReleaseNotes = (): void => {
        void this.openReleaseNotesDialog();
    };

    /** Opens the documentation of this build in a new tab, so the running app keeps its state. */
    private handleShowDocumentation = (): void => {
        const url = EntryHandoff.documentationUrl();
        if (url === undefined) {
            return;
        }

        window.open(url, "_blank", "noopener,noreferrer");
    };

    /**
     * Opens the settings dialog, importing its code on first use.
     */
    private async openSettingsDialog(): Promise<void> {
        const { dialogs } = this.state;
        if (dialogs.settingsDialog) {
            this.settingsDialogRef.current?.open();

            return;
        }

        const { SettingsDialog } = await import("./ui/SettingsDialog.js");
        this.setState({ dialogs: { ...dialogs, settingsDialog: SettingsDialog } }, () => {
            this.settingsDialogRef.current?.open();
        });
    }

    /**
     * Opens the users and groups editor, importing its code on first use.
     */
    private async openUserGroupEditor(): Promise<void> {
        const { dialogs } = this.state;
        if (dialogs.userGroupEditor) {
            this.userGroupEditorRef.current?.open();

            return;
        }

        const { UserGroupEditor } = await import("./ui/UserGroupEditor.js");
        this.setState({ dialogs: { ...dialogs, userGroupEditor: UserGroupEditor } }, () => {
            this.userGroupEditorRef.current?.open();
        });
    }

    /**
     * Opens the tag manager, importing its code on first use.
     */
    private async openTagManager(): Promise<void> {
        const { dialogs } = this.state;
        if (dialogs.tagManager) {
            this.tagManagerRef.current?.open();

            return;
        }

        const { TagManagerDialog } = await import("./ui/TagManagerDialog.js");
        this.setState({ dialogs: { ...dialogs, tagManager: TagManagerDialog } }, () => {
            this.tagManagerRef.current?.open();
        });
    }

    /**
     * Opens the archive dialog, importing its code on first use.
     */
    private async openArchiveDialog(): Promise<void> {
        const { dialogs } = this.state;
        if (dialogs.archiveDialog) {
            this.archiveDialogRef.current?.open();

            return;
        }

        const { ArchiveDialog } = await import("./ui/ArchiveDialog.js");
        this.setState({ dialogs: { ...dialogs, archiveDialog: ArchiveDialog } }, () => {
            this.archiveDialogRef.current?.open();
        });
    }

    /**
     * Opens the permission editor for a score, importing its code on first use.
     *
     * @param target The rectangle the editor is anchored at.
     * @param entry The score the permissions belong to.
     */
    private async openPermissionEditor(target: DOMRect, entry: ISbDmScore): Promise<void> {
        const { dialogs } = this.state;
        if (!dialogs.permissionEditor) {
            const { PermissionEditor } = await import("./ui/PermissionEditor.js");
            await new Promise<void>((resolve) => {
                this.setState({ dialogs: { ...dialogs, permissionEditor: PermissionEditor } }, resolve);
            });
        }

        await this.permissionEditorRef.current?.open(target, entry);
    }

    /**
     * Opens the release notes, importing their code on first use.
     */
    private async openReleaseNotesDialog(): Promise<void> {
        const { dialogs } = this.state;
        if (dialogs.releaseNotesDialog) {
            this.releaseNotesDialogRef.current?.open();

            return;
        }

        const { ReleaseNotesDialog } = await import("./components/ui/composites/ReleaseNotesDialog.js");
        this.setState({ dialogs: { ...dialogs, releaseNotesDialog: ReleaseNotesDialog } }, () => {
            this.releaseNotesDialogRef.current?.open();
        });
    }

    private handleExportClick = async (): Promise<void> => {
        const { arrangementPlayer } = this;
        const arrangement = this.dataModel.arrangement;
        if (!arrangementPlayer || !arrangement || this.exporting) {
            return;
        }

        this.exporting = true;
        this.exportDialogRef.current?.open();
        this.forceUpdate();

        try {
            const blob = await arrangementPlayer.renderToBlob();
            const fileName = `${arrangement.title}.mp3`;

            if (Device.isMobile && typeof navigator.share === "function"
                && typeof navigator.canShare === "function") {
                const exportFile = new File([blob], fileName, { type: "audio/mpeg" });
                if (navigator.canShare({ files: [exportFile] })) {
                    try {
                        await navigator.share({ files: [exportFile], title: fileName });

                        return;
                    } catch (error) {
                        if (!(error instanceof DOMException) || error.name !== "AbortError") {
                            console.warn("File share failed, falling back to direct download.", error);
                        } else {
                            return;
                        }
                    }
                }
            }

            const url = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = fileName;
            anchor.rel = "noopener";
            anchor.target = "_blank";
            anchor.click();

            // Keep the URL alive briefly so Safari can consume it before revoking.
            setTimeout(() => {
                URL.revokeObjectURL(url);
            }, 1000);
        } catch (error) {
            console.error("MP3 export failed", error);
            void requisitions.execute("showError", { key: "notice.mp3ExportFailed" });
        } finally {
            this.exporting = false;
            this.exportDialogRef.current?.close(true);
            this.forceUpdate();
        }
    };

    /** Keeps the waiting dialog open while an export is still running. */
    private handleExportDialogClose = (): void => {
        if (this.exporting) {
            setTimeout(() => {
                this.exportDialogRef.current?.open();
            }, 0);
        }
    };

    /**
     * @returns The arrangement's performance metrics as a single caption line.
     */
    private arrangementStats(): string {
        const metrics = this.arrangementPlayer?.scoreMetrics;
        if (!metrics) {
            return "";
        }

        const bars = Messages.format("common.bars", { count: metrics.performedBars });
        const duration = scoreDurationCaption(metrics.realTimeLength);

        return `${metrics.beatsPerBar}/${metrics.beatUnit} • ${bars} • ${duration}`;
    }

    /**
     * @returns How the current score stands towards the backend: unsaved changes win over a prior save.
     */
    private arrangementSaveState(): ArrangementSaveState {
        const { scoreSaved } = this.state;
        if (this.undoManager?.canUndo) {
            return ArrangementSaveState.Unsaved;
        }

        return scoreSaved ? ArrangementSaveState.Saved : ArrangementSaveState.Unchanged;
    }

}
