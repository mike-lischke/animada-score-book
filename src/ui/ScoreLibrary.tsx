/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { createRef, type ComponentChild } from "preact";

import { Button } from "../components/ui/framework/Button.js";
import { ConfirmDialog } from "../components/ui/composites/ConfirmDialog.js";
import { Container } from "../components/ui/framework/Container.js";
import { Dialog, DialogResponseClosure } from "../components/ui/framework/Dialog.js";
import { Icon } from "../components/ui/framework/Icon.js";
import { Label } from "../components/ui/framework/Label.js";
import { ProgressIndicator } from "../components/ui/framework/ProgressIndicator.js";
import type { ITag, ITagCompletion } from "../components/ui/framework/TagInput.js";
import { UIIcon } from "../components/ui/framework/UIIcon.js";
import { UIComponent, type ICommonUIProperties } from "../components/ui/framework/UIComponent.js";
import { ChildAlignment, MessageType, Orientation } from "../components/ui/framework/ui-types.js";
import { AppStorage, type IUISettings } from "../core/AppStorage.js";
import { Device } from "../core/Device.js";
import type { PortableId } from "../supplement/PortableIds.js";
import type { ISetListElement, ISetListInfo, ISetListRunningOrder } from "../core/DatabaseTypes.js";
import { SetListEntryKind } from "../core/DatabaseTypes.js";
import {
    ScoreBookChangeReason, ScoreQueryResult, type ISbDmScore, type ScoreBookDataModel
} from "../core/ScoreBookDataModel.js";
import { TagCombination } from "../core/TagCombination.js";
import { tagOwnerCaption, type ITagCombination, type ITagFilterGroup } from "../core/types/tags.js";
import { Messages } from "../i18n/Messages.js";
import { BulkPermissionDialog } from "./BulkPermissionDialog.js";
import { ScoreCard } from "./ScoreCard.js";
import { SetListBar } from "./SetListBar.js";
import { SetListElementCard } from "./SetListElementCard.js";
import { SetListNameDialog } from "./SetListNameDialog.js";
import { SetListEditor } from "./SetListEditor.js";
import { TagBadges } from "./TagBadges.js";
import { TagFilterBar, type IFilterGroup } from "./TagFilterBar.js";
import { requisitions } from "../supplement/Requisitions.js";
import { NotificationCenter } from "../components/ui/NotificationCenter/NotificationCenter.js";

export interface IScoreLibraryProperties extends ICommonUIProperties {
    dataModel: ScoreBookDataModel;

    /** Whether the library shows as a modal dialog. The component itself stays mounted while it is closed. */
    open: boolean;

    /** Called when the user closes the dialog (Escape, backdrop click or the close button). */
    onClose?: () => void;

    /**
     * Runs a score action; the app owns the dialogs and the data model.
     *
     * @param action One of load, copyUrl, remove, managePerm, import and new.
     * @param score The score the action applies to, or undefined when it needs none.
     * @param tagIds For a new score, the tags of the active AND group that the score starts with.
     */
    onAction?: (action: string, score?: ISbDmScore, tagIds?: PortableId[]) => Promise<boolean>;
}

/** What the collection is currently showing. */
enum ScoreListState {
    /** A query is running. */
    Loading,

    /** The cards of the current filter. */
    Ready,

    /** The filter names tags the caller cannot use, so no list is shown instead of a wider one. */
    InvalidFilter,

    /** The last query could not be answered. */
    Failed,

    /** The selected set list was deleted or left the caller's reach while it was active. */
    SetListUnavailable,
}

/** A card the coming view drops, with the place and the ordinal it held, so it can fade out right there. */
interface ILeavingCard {
    score: ISbDmScore;
    position: number;
    left: number;
    top: number;
    width: number;
    height: number;
}

interface IScoreLibraryState {
    currentSettings: IUISettings;

    /**
     * The AND groups of the manual filter, as the user edits them. Each group pairs the tags of one row with the text
     * that row searches in the score titles. It is kept apart from anything a set list contributes later, so selecting
     * a set list never overwrites what the user picked here. An empty trailing group is a row the user just added and
     * has not filled yet.
     */
    manualFilter: ITagFilterGroup[];

    listState: ScoreListState;

    /** The filter tag ids the backend could not use, reported with the invalid filter. */
    ignoredTagIds: PortableId[];

    /** The scores of the current filter, in the order the overview shows them. */
    scores: ISbDmScore[];

    /**
     * The elements and the sequence of the set list the cards are restricted to, as the last query reported them.
     * Absent in the overall view, and while the running-order editor shows the list itself.
     */
    setListRunningOrder?: ISetListRunningOrder;

    /**
     * The cards the last list change dropped. They are still rendered at the place they held until their fade out is
     * over, so a card does not simply disappear when the list it belonged to is left.
     */
    leavingCards: ILeavingCard[];

    /** The scores whose lineup is open. The ids survive list updates as long as the score stays in it. */
    expandedScoreIds: Set<PortableId>;

    /** The card whose tags are being edited, if any. Tags stay read-only until a card's edit mode is switched on. */
    editingScoreId?: PortableId;

    /** Whether administrators select scores for a bulk permission change. */
    permissionEditing: boolean;

    /** The scores selected for the bulk permission change. */
    permissionSelection: Set<PortableId>;

    /** The set lists the caller may select, as the data model last read them. */
    setLists: readonly ISetListInfo[];

    /** The selected set list, or undefined for All Scores. */
    activeSetListId?: PortableId;

    /**
     * Whether the running-order editor is open. Only an editable set list offers it, and while it is open the cards
     * show the whole repertoire, so a score can be ticked into the list.
     */
    setListEditing: boolean;

    /** The members the editor is composing, which is what the cards' checkboxes show until the drafts are saved. */
    setListMemberIds: ReadonlySet<PortableId>;

    /**
     * Counts the requests to leave the set-list edit mode. The editor sees the raised number and asks about a composed
     * order before it goes.
     */
    setListCloseRequest: number;

    /**
     * The list whose name the form is asking for, `null` while it names a new one, and undefined while the form is
     * closed. Both the toolbar's add button and the running order's rename button open it.
     */
    setListNaming?: ISetListInfo | null;

    /**
     * Whether the running-order editor holds something that is not stored yet. The library stays open then, so a
     * click beside it cannot throw that work away.
     */
    setListDraftPending: boolean;

    /** Whether a close was refused because of such a draft, which is what the hint below the toolbar reports. */
    setListCloseBlocked: boolean;

    /** A note about the set-list selection, for example that the selected list disappeared. */
    setListNotice?: string;
}

/**
 * The overview of the scores: the scores of the manual tag filter as cards, with a filter bar that builds that
 * filter. Opening a card's title loads the score into the player/editor. The overview shows in a modal dialog, which
 * the app opens and closes through the `open` property.
 */
export class ScoreLibrary extends UIComponent<IScoreLibraryProperties, IScoreLibraryState> {
    /** How long a query may run before the list says it is loading, so a quick answer does not flash a spinner. */
    private static readonly loadingDelay = 500;

    /** How long a score card takes to slide from where it stood into the place the active list gives it. */
    private static readonly slideDuration = 500;

    /** How long a card that the view did not show before takes to fade in. */
    private static readonly fadeDuration = 500;

    /** How long an element of a list takes to fade in at its place between the cards. */
    private static readonly elementFadeDuration = 600;

    /** How long a score that the new view does not show takes to fade out where it stood. */
    private static readonly exitDuration = 300;

    /** How long the title text of a filter row waits after a key before the list is queried for it. */
    private static readonly searchDelay = 300;

    private dialogRef = createRef<Dialog | null>();

    /** The scrolling area of the cards, whose places the slide animation measures. */
    private readonly cardsHostRef = createRef<HTMLDivElement>();

    /**
     * The places the score cards had before the coming list was applied, or undefined while no animation is due.
     */
    private placesBeforeListChange?: Map<string, DOMRect>;

    /** All readable scores, read once when the library opens; the view filters this catalogue locally. */
    private scoreCatalogue?: ISbDmScore[];

    /** The running orders of the set lists, read once when the library opens. */
    private readonly setListOrders = new Map<PortableId, ISetListRunningOrder>();

    /** Counts catalogue invalidations, so a fetch that a newer one replaced cannot store its stale answer. */
    private catalogueGeneration = 0;

    /** The catalogue fetch that is running, which concurrent queries share. */
    private catalogueLoading?: { generation: number; promise: Promise<boolean>; };

    /** Drops the cards of a finished fade out from the state. */
    private leavingTimer?: ReturnType<typeof setTimeout>;

    /** The running-order editor, whose drafts the cards' checkboxes change. */
    private readonly setListEditorRef = createRef<SetListEditor | null>();

    /** The editor for the permissions of the selected scores. */
    private readonly bulkPermissionDialogRef = createRef<BulkPermissionDialog | null>();

    /** Asks before a set list is deleted, which takes its tag and its running order with it. */
    private readonly confirmDialogRef = createRef<ConfirmDialog | null>();

    /** Counts the filter requests, so an answer to an older one cannot replace what a newer one showed. */
    private filterRequest = 0;

    /** The pending delay after which the list names a running query, if it has not answered by then. */
    private loadingTimer?: ReturnType<typeof setTimeout>;

    /** The pending delay after which a title text that is being typed is queried, so a word is not a query per key. */
    private searchTimer?: ReturnType<typeof setTimeout>;

    public constructor(props: IScoreLibraryProperties) {
        super(props);

        const settings = AppStorage.loadUISettings() ?? {};

        this.state = {
            currentSettings: settings,
            manualFilter: [],
            listState: ScoreListState.Ready,
            ignoredTagIds: [],
            scores: [...props.dataModel.scores],
            expandedScoreIds: new Set(),
            editingScoreId: undefined,
            permissionEditing: false,
            permissionSelection: new Set(),
            setLists: [...props.dataModel.setLists],
            setListEditing: false,
            setListMemberIds: new Set(),
            setListCloseRequest: 0,
            setListNaming: undefined,
            setListDraftPending: false,
            setListCloseBlocked: false,
            leavingCards: [],
        };
    }

    public override componentDidMount(): void {
        requisitions.register("settingsChanged", this.handleSettingsChanged);
        requisitions.register("scoreBookLoaded", this.handleScoreBookLoaded);
        requisitions.register("permChanged", this.handlePermChanged);
        requisitions.register("scoreEntryUpdated", this.handleScoreEntryUpdated);
        requisitions.register("tagsChanged", this.handleTagsChanged);
        requisitions.register("scoreTagsChanged", this.handleScoreTagsChanged);
        requisitions.register("setListsChanged", this.handleSetListsChanged);
        requisitions.register("authChanged", this.handleAuthChanged);

        if (this.props.open) {
            this.openDialog();
        }
    }

    public override componentDidUpdate(previousProperties: IScoreLibraryProperties): void {
        const { open } = this.props;

        if (open !== previousProperties.open) {
            if (open) {
                this.openDialog();
            } else {
                this.dialogRef.current?.close(true);

                // A closed library leaves no card in edit mode, so reopening it starts with read-only tags. The
                // set-list editor closes as well; opening the library reads the collection again anyway.
                this.setState({ editingScoreId: undefined, setListEditing: false });
            }
        }

        this.animateCards();
    }

    public override componentWillUnmount(): void {
        requisitions.unregister("settingsChanged", this.handleSettingsChanged);
        requisitions.unregister("scoreBookLoaded", this.handleScoreBookLoaded);
        requisitions.unregister("permChanged", this.handlePermChanged);
        requisitions.unregister("scoreEntryUpdated", this.handleScoreEntryUpdated);
        requisitions.unregister("tagsChanged", this.handleTagsChanged);
        requisitions.unregister("scoreTagsChanged", this.handleScoreTagsChanged);
        requisitions.unregister("setListsChanged", this.handleSetListsChanged);
        requisitions.unregister("authChanged", this.handleAuthChanged);

        this.stopLoadingTimer();
        this.stopSearchTimer();
    }

    public render(): ComponentChild {
        const header = this.renderHeader();
        const filter = this.renderFilter();
        const setListBar = this.renderSetListBar();
        const permissionBar = this.renderPermissionBar();
        const list = this.renderList();
        const editor = this.renderSetListEditor();
        const nameDialog = this.renderSetListNameDialog();
        const bulkPermissionDialog = (
            <BulkPermissionDialog
                ref={this.bulkPermissionDialogRef}
                dataModel={this.props.dataModel}
                onApplied={this.handleBulkPermissionsApplied}
            />
        );

        return (
            <>
                <Dialog
                    id="scoreLibraryDialog"
                    ref={this.dialogRef}
                    className="score-library-dialog"
                    ariaLabel={Messages.text("library.title")}
                    header={header}
                    closeOnBackdropClick={true}
                    canClose={this.canCloseLibrary}
                    onClose={this.handleDialogClose}
                >
                    <Container id="libraryPaneContent" orientation={Orientation.TopDown}>
                        {filter}
                        {setListBar}
                        {permissionBar}
                        <Container id="scoreListSplit" orientation={Orientation.LeftToRight}
                            crossAlignment={ChildAlignment.Stretch}>
                            {list}
                            {editor}
                        </Container>
                    </Container>
                </Dialog>
                {nameDialog}
                {bulkPermissionDialog}
                <ConfirmDialog ref={this.confirmDialogRef} />
            </>
        );
    }

    /**
     * Opens the dialog and puts the cursor into the filter field, which is where a library about scores starts. The
     * content of the dialog lives in the portal it builds while opening, so the field can only be reached afterwards.
     * A phone leaves the field alone: its on-screen keyboard would cover half of the collection right away.
     */
    private openDialog(): void {
        this.dialogRef.current?.open();

        // The cards outlive a close, and the content may have changed while the dialog was away: a score was
        // imported, or an administrator restored an archive. Opening therefore drops the cached collection and reads
        // it once; every filter and set-list switch after that works from that answer.
        this.invalidateCatalogue();
        this.setState({ permissionEditing: false, permissionSelection: new Set() });
        void this.applyFilter();

        setTimeout(() => {
            const field = document.querySelector<HTMLInputElement>("#scoreLibraryDialog .tag-input-field-inline");
            if (field !== null && Device.allowsAutomaticFocus(field)) {
                field.focus();
            }
        }, 0);
    }

    /**
     * @returns The form that asks for a set list's name, which the toolbar's add button and the running order's rename
     * button open.
     */
    private renderSetListNameDialog(): ComponentChild {
        const { dataModel } = this.props;
        const { setListNaming } = this.state;

        return (
            <SetListNameDialog
                dataModel={dataModel}
                open={setListNaming !== undefined}
                list={setListNaming ?? undefined}
                onClose={this.handleSetListNamingClose}
                onDone={this.handleSetListNamed}
            />
        );
    }

    /**
     * @returns The toolbar above the cards: the pill row with All Scores first and one pill per set list, with the
     * add and edit switches the caller may use.
     */
    private renderSetListBar(): ComponentChild {
        const { dataModel } = this.props;
        const { setLists, activeSetListId, setListEditing, setListNotice, setListCloseBlocked } = this.state;

        // Only the list that is active can be edited, and only when the caller may change it.
        const canEdit = setLists.some((list) => {
            return list.id === activeSetListId && list.editable;
        });

        // Only administrators create lists, and the backend says whether this caller is one.
        const canCreate = dataModel.canCreateSetLists;

        let notice: ComponentChild = undefined;
        if (setListNotice !== undefined) {
            notice = <Label id="setListNotice" className="set-list-notice" caption={setListNotice} wrap={true} />;
        }

        let blocked: ComponentChild = undefined;
        if (setListCloseBlocked) {
            blocked = (
                <Label id="setListCloseBlocked" messageType={MessageType.Error} wrap={true}
                    caption={Messages.text("library.unsavedSetList")} />
            );
        }

        return (
            <Container className="set-list-section" orientation={Orientation.TopDown}>
                <SetListBar
                    lists={setLists}
                    activeId={activeSetListId}
                    allScoresCount={dataModel.readableScoreCount}
                    canEdit={canEdit}
                    editing={setListEditing}
                    canCreate={canCreate}
                    onSelect={this.handleSetListSelect}
                    onToggleEdit={this.handleToggleSetListEdit}
                    onAdd={this.handleSetListAdd}
                    onDelete={this.handleSetListDelete}
                />
                {notice}
                {blocked}
            </Container>
        );
    }

    /**
     * @returns The bar for the bulk permission selection, while an administrator selects scores.
     */
    private renderPermissionBar(): ComponentChild {
        const { permissionEditing, permissionSelection, scores } = this.state;
        if (!permissionEditing) {
            return undefined;
        }

        const selectedCount = permissionSelection.size;
        const visibleIds = scores.map((score) => {
            return score.id;
        });
        const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => {
            return permissionSelection.has(id);
        });

        return (
            <Container id="bulkPermissionBar" className="bulk-permission-bar" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Label className="bulk-permission-count"
                    caption={Messages.format("library.bulkPermissionSelected", { count: selectedCount })} />
                <Button id="bulkPermissionSelectAll" caption={Messages.text("library.bulkPermissionSelectAll")}
                    disabled={visibleIds.length === 0 || allVisibleSelected}
                    onClick={this.handleSelectAllPermissionScores} />
                <Button id="bulkPermissionClear" caption={Messages.text("library.bulkPermissionClear")}
                    disabled={selectedCount === 0} onClick={this.handleClearPermissionSelection} />
                <Button id="bulkPermissionEdit" isDefault disabled={selectedCount === 0}
                    onClick={this.handleOpenBulkPermissionEditor}>
                    <Icon src={UIIcon.Key} />
                    <span>{Messages.text("library.bulkPermissionAction")}</span>
                </Button>
            </Container>
        );
    }

    /**
     * @returns The running-order editor beside the cards, or nothing while the collection is not in the set-list edit
     * mode.
     */
    private renderSetListEditor(): ComponentChild {
        const { dataModel } = this.props;
        const { scores, setLists, activeSetListId, setListEditing, setListCloseRequest } = this.state;

        if (!setListEditing) {
            return undefined;
        }

        const list = setLists.find((candidate) => {
            return candidate.id === activeSetListId;
        });

        if (list === undefined) {
            return undefined;
        }

        return (
            <SetListEditor
                ref={this.setListEditorRef}
                dataModel={dataModel}
                list={list}
                repertoire={scores}
                closeRequest={setListCloseRequest}
                onMembershipChanged={this.handleSetListMembershipChanged}
                onDraftChanged={this.handleSetListDraftChanged}
                onRename={this.handleSetListRename}
                onClose={this.handleSetListEditorClose}
            />
        );
    }

    private renderHeader(): ComponentChild {
        const { dataModel } = this.props;
        const { permissionEditing, setListEditing } = this.state;
        const isAdmin = dataModel.user?.isAdmin === true;

        let permissionButton: ComponentChild = undefined;
        if (isAdmin) {
            const permissionClass = this.generateFinalClassName([
                "du-join-item",
                this.classFromProperty(permissionEditing, "is-active"),
            ]);

            permissionButton = (
                <Button className={permissionClass} id="scoreListPermissions" imageOnly
                    title={Messages.text("library.bulkPermissions")}
                    aria-pressed={permissionEditing}
                    disabled={setListEditing}
                    onClick={this.handleTogglePermissionEditing}>
                    <Icon src={UIIcon.Key} />
                </Button>
            );
        }

        const actions = (
            <Container className="score-library-header-actions du-join" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                {permissionButton}
                <Button className="du-join-item" id="scoreListNewScore" imageOnly
                    title={Messages.text("library.newScore")}
                    onClick={this.handleNewScoreClick}>
                    <Icon src={UIIcon.NewScore} />
                </Button>
                <Button className="du-join-item" id="scoreListImportScore" imageOnly
                    title={Messages.text("library.importScore")}
                    onClick={this.handleImportClick}>
                    <Icon src={UIIcon.CloudDownload} />
                </Button>
            </Container>
        );

        return (
            <Container className="dialog-header score-library-header" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Container className="dialog-mark" orientation={Orientation.LeftToRight}
                    mainAlignment={ChildAlignment.Center} crossAlignment={ChildAlignment.Center}>
                    <Icon src={UIIcon.Library} />
                </Container>
                <Container className="dialog-header-text" orientation={Orientation.TopDown}>
                    <Label className="dialog-title" caption={Messages.text("library.title")} />
                </Container>
                {actions}
            </Container>
        );
    }

    private renderFilter(): ComponentChild {
        const { listState, scores } = this.state;

        const groups = this.filterGroups();
        const hasFilter = this.effectiveCombination().groups.length > 0;

        return (
            <TagFilterBar
                groups={groups}
                completions={this.tagCompletions()}
                scoreCount={listState === ScoreListState.Ready ? scores.length : undefined}
                countLoading={listState === ScoreListState.Loading}
                hasFilter={hasFilter}
                onAddTag={this.handleFilterTagAdd}
                onRemoveTag={this.handleFilterTagRemove}
                onTextChange={this.handleFilterTextChange}
                onAddGroup={this.handleFilterGroupAdd}
                onRemoveGroup={this.handleFilterGroupRemove}
                onReset={this.handleFilterReset}
            />
        );
    }

    /**
     * @returns The filter rows as the bar shows them, each with its badges, its title text and the names of the ids
     * the catalogue no longer holds. A missing id keeps its place, so the filter is reported instead of quietly
     * narrowed.
     */
    private filterGroups(): IFilterGroup[] {
        const { dataModel } = this.props;
        const { manualFilter } = this.state;

        return manualFilter.map((group) => {
            const tags = TagBadges.resolve(group.tags, dataModel.tags);

            return {
                tags,
                text: group.text ?? "",
                unavailableNames: group.tags.filter((tagId) => {
                    return !dataModel.tags.some((tag) => {
                        return tag.id === tagId;
                    });
                }).map((tagId) => {
                    return `#${tagId}`;
                }),
            };
        });
    }

    private renderList(): ComponentChild {
        const { listState } = this.state;

        let content: ComponentChild;
        switch (listState) {
            case ScoreListState.Loading: {
                content = this.renderLoadingState();

                break;
            }

            case ScoreListState.Failed: {
                content = this.renderFailedState();

                break;
            }

            case ScoreListState.InvalidFilter: {
                content = this.renderInvalidFilterState();

                break;
            }

            case ScoreListState.Ready: {
                // A list that just became empty still shows the cards it dropped, until their fade out is over.
                const empty = this.state.scores.length === 0 && this.state.leavingCards.length === 0;
                content = empty ? this.renderEmptyState() : this.renderCards();

                break;
            }
        }

        return (
            <Container id="scoreCardsHost" innerRef={this.cardsHostRef} className="score-card-list"
                orientation={Orientation.TopDown}>
                {content}
            </Container>
        );
    }

    private renderLoadingState(): ComponentChild {
        return (
            <Container id="scoreListLoading" className="score-list-loading" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <ProgressIndicator />
                <Label caption={Messages.text("library.loadingScores")} />
            </Container>
        );
    }

    private renderFailedState(): ComponentChild {
        return (
            <Container id="scoreListFailed" className="score-list-problem" orientation={Orientation.TopDown}>
                <Label caption={Messages.text("library.loadFailed")} wrap={true} />
                <Button id="scoreListRetry" className="score-filter-reset" plain={true}
                    title={Messages.text("library.retry")}
                    onClick={this.handleFilterRetry}>
                    <Icon src={UIIcon.Refresh} />
                    <span>{Messages.text("library.retry")}</span>
                </Button>
            </Container>
        );
    }

    private renderInvalidFilterState(): ComponentChild {
        const { dataModel } = this.props;
        const { ignoredTagIds } = this.state;
        const names = ignoredTagIds.map((tagId) => {
            const tag = dataModel.tags.find((candidate) => {
                return candidate.id === tagId;
            });

            // An id without a known tag is named as such: the tag may have been deleted or left the caller's scope.
            return tag?.name ?? `#${tagId}`;
        });

        let caption = Messages.text("library.tagsUnavailable");
        if (names.length > 0) {
            caption = Messages.format("library.tagsUnavailableNames", { names: names.join(", ") });
        }

        return (
            <Container id="scoreListInvalidFilter" className="score-list-problem" orientation={Orientation.TopDown}>
                <Label caption={caption} wrap={true} />
                <Label caption={Messages.text("library.tagsUnavailableHint")} wrap={true} />
                <Button id="scoreListResetInvalid" className="score-filter-reset" plain={true}
                    title={Messages.text("library.removeUnavailable")} onClick={this.handleFilterReset}>
                    <Icon src={UIIcon.ClearAll} />
                    <span>{Messages.text("filter.reset")}</span>
                </Button>
            </Container>
        );
    }

    private renderEmptyState(): ComponentChild {
        const restricted = this.activeSetList() !== undefined;
        const hasFilter = !TagCombination.isEmpty(this.effectiveCombination());

        let caption = Messages.text("library.noMatch");
        if (restricted) {
            caption = hasFilter
                ? Messages.text("library.noMatchInSetList")
                : Messages.text("library.setListEmpty");
        } else if (!hasFilter) {
            caption = Messages.text("library.empty");
        }

        return <Label className="score-list-empty" caption={caption} wrap />;
    }

    private renderCards(): ComponentChild {
        const { scores, setListRunningOrder, setListEditing, leavingCards } = this.state;

        let cards: ComponentChild[];
        if (setListRunningOrder === undefined || setListEditing) {
            cards = scores.map((score, index) => {
                return this.renderScoreCard(score, index + 1);
            });
        } else {
            cards = this.renderRunningOrder(scores, setListRunningOrder);
        }

        // The cards the last change dropped stay where they stood until their fade out is over.
        const leaving = leavingCards.map((card) => {
            return this.renderScoreCard(card.score, card.position, card);
        });

        return [...cards, ...leaving];
    }

    /**
     * @param scores The scores of the current filter.
     * @param runningOrder The elements and the sequence of the active set list.
     *
     * @returns The cards of the filter with the elements of the list between them, in the list's own order. A score
     * the filter hides keeps its place in the sequence but gets no card, so the numbers count what is shown; a score
     * the order does not name would be lost, so it follows the named ones.
     */
    private renderRunningOrder(scores: readonly ISbDmScore[],
        runningOrder: ISetListRunningOrder): ComponentChild[] {
        const shown = new Map(scores.map((score) => {
            return [score.id, score] as [PortableId, ISbDmScore];
        }));
        const elements = new Map(runningOrder.elements.map((element) => {
            return [element.id, element] as [PortableId, ISetListElement];
        }));

        const cards: ComponentChild[] = [];
        const placed = new Set<PortableId>();

        runningOrder.order.forEach((place) => {
            if (place.kind === SetListEntryKind.Element) {
                const element = elements.get(place.id);
                if (element !== undefined) {
                    const key = `element:${place.id}`;
                    cards.push(<SetListElementCard key={key} element={element} position={cards.length + 1} />);
                }

                return;
            }

            const score = shown.get(place.id);
            if (score !== undefined) {
                placed.add(score.id);
                cards.push(this.renderScoreCard(score, cards.length + 1));
            }
        });

        scores.forEach((score) => {
            if (!placed.has(score.id)) {
                cards.push(this.renderScoreCard(score, cards.length + 1));
            }
        });

        return cards;
    }

    /**
     * @param score The score to render.
     * @param position Its place in the overview, which the card shows.
     * @param leaving Set while the card is one the last change dropped: it then keeps the place it held and fades out
     * there instead of taking part in the list.
     *
     * @returns One card of the overview.
     */
    private renderScoreCard(score: ISbDmScore, position: number, leaving?: ILeavingCard): ComponentChild {
        const { dataModel } = this.props;
        const {
            currentSettings, expandedScoreIds, editingScoreId, setListEditing, setListMemberIds, permissionEditing,
            permissionSelection,
        } = this.state;
        const isAdmin = dataModel.user?.isAdmin ?? false;
        const showPermission = currentSettings.showPermMatrix ?? true;
        const canEditTags = this.canEditTags();
        const key = leaving === undefined ? score.id : `leaving:${score.id}`;
        const className = leaving === undefined ? undefined : "score-card-leaving";
        const style = leaving === undefined
            ? undefined
            : {
                position: "absolute" as const,
                left: `${leaving.left}px`,
                top: `${leaving.top}px`,
                width: `${leaving.width}px`,
                height: `${leaving.height}px`,
            };

        return (
            <ScoreCard
                key={key}
                className={className}
                style={style}
                score={score}
                position={position}
                instruments={dataModel.instruments}
                tagChips={this.tagChips(score)}
                tagCompletions={this.assignableCompletions(score)}
                canEditTags={canEditTags}
                editing={!setListEditing && editingScoreId === score.id}
                expanded={expandedScoreIds.has(score.id)}
                isAdmin={isAdmin}
                showPermission={showPermission}
                showMembership={setListEditing}
                simplified={setListEditing}
                member={setListMemberIds.has(score.id)}
                showSelection={permissionEditing && isAdmin && !setListEditing}
                selected={permissionSelection.has(score.id)}
                onToggleSelection={this.handleTogglePermissionSelection}
                onToggleLineup={this.handleToggleLineup}
                onOpen={this.handleOpenScore}
                onAction={this.handleCardAction}
                onToggleEdit={this.handleToggleCardEdit}
                onTagAdd={this.handleCardTagAdd}
                onTagRemove={this.handleCardTagRemove}
                onToggleMembership={this.handleToggleMembership}
            />
        );
    }

    /**
     * @returns The ids of the tags that define a set list, while one list is shown; empty in the overall view. Inside a
     * list those tags stay hidden: the list is the context, and a score may well carry the tags of other lists.
     */
    private setListTagIds(): Set<PortableId> {
        const { activeSetListId, setLists } = this.state;

        if (activeSetListId === undefined) {
            return new Set();
        }

        return new Set(setLists.map((list) => {
            return list.tagId;
        }));
    }

    /**
     * @param score The score whose chips are built.
     *
     * @returns The user tags of the score the active account may see. A tag of a scope the caller does not manage
     * stays locked, because the tag belongs to its scope, not to the score. Inside a set list the tags that define
     * lists are left out.
     */
    private tagChips(score: ISbDmScore): ITag[] {
        const { dataModel } = this.props;
        const hidden = this.setListTagIds();
        const editable = new Map(dataModel.tags.map((tag) => {
            return [tag.id, tag.editable] as [PortableId, boolean];
        }));

        return TagBadges.userTags(score.tagIds, dataModel.tags).filter((chip) => {
            return !hidden.has(chip.id);
        }).map((chip) => {
            return editable.get(chip.id) === true ? chip : { ...chip, locked: true };
        });
    }

    /**
     * @param score The score whose card offers the completions.
     *
     * @returns The tags of the active account that may be put on that score: the ones of a scope the caller manages,
     * without instrument tags, which follow the score's tracks, without the tags it already carries and, inside a set
     * list, without the tags that define lists.
     */
    private assignableCompletions(score: ISbDmScore): ITagCompletion[] {
        const { dataModel } = this.props;
        const assigned = new Set(score.tagIds);
        const hidden = this.setListTagIds();

        return dataModel.tags.filter((tag) => {
            return tag.assignable && tag.instrumentId === undefined && !assigned.has(tag.id)
                && !hidden.has(tag.id);
        }).map((tag) => {
            return {
                caption: tag.name,
                tagId: tag.id,
                owner: tagOwnerCaption(tag),
            };
        });
    }

    /**
     * @returns Whether the active account manages at least one tag, which is what makes the card's tags editable.
     */
    private canEditTags(): boolean {
        const { dataModel } = this.props;

        return dataModel.tags.some((tag) => {
            return tag.assignable && tag.instrumentId === undefined;
        });
    }

    private handleToggleLineup = (score: ISbDmScore): void => {
        const next = new Set(this.state.expandedScoreIds);
        if (next.has(score.id)) {
            next.delete(score.id);
        } else {
            next.add(score.id);
        }

        this.setState({ expandedScoreIds: next });
    };

    /**
     * Opens a score in the app. While a running order is being built the cards are reduced to their membership, so
     * nothing opens the score behind the editor.
     *
     * @param score The card that was clicked.
     */
    private handleOpenScore = (score: ISbDmScore): void => {
        if (this.state.setListEditing || this.state.permissionEditing) {
            return;
        }

        void this.runAction("load", score);
    };

    /**
     * Switches one card's tag editing on, or off again. Only one card is in edit mode at a time, so the coloured dot
     * always names the card whose tags can be changed right now.
     *
     * @param score The card whose edit mode is toggled.
     */
    private handleToggleCardEdit = (score: ISbDmScore): void => {
        const { editingScoreId, setListEditing } = this.state;

        if (setListEditing) {
            return;
        }

        this.setState({ editingScoreId: editingScoreId === score.id ? undefined : score.id });
    };

    private handleCardAction = (id: string, score: ISbDmScore): void => {
        if (id === "copyUrl") {
            const url = `${window.location.origin}${import.meta.env.BASE_URL}?score=${score.id}`;
            void navigator.clipboard.writeText(url);
            void NotificationCenter.showInfo({ key: "notice.scoreUrlCopied" });

            return;
        }

        void this.runAction(id, score);
    };

    private handleCardTagAdd = (score: ISbDmScore, tagId: PortableId): void => {
        const { dataModel } = this.props;

        void dataModel.assignTag(score.id, tagId);
    };

    private handleCardTagRemove = (score: ISbDmScore, tagId: PortableId): void => {
        const { dataModel } = this.props;

        void dataModel.unassignTag(score.id, tagId);
    };

    private handleAuthChanged = (): Promise<boolean> => {
        // Write access, readable scores and the usable catalogue all belong to the session, so the collection is read
        // again when another account takes over. The filter stays; tags it may no longer use are reported.
        this.setState({ permissionEditing: false, permissionSelection: new Set() });
        this.invalidateCatalogue();
        this.refreshView();

        return Promise.resolve(true);
    };

    private handleTogglePermissionEditing = (): void => {
        const { permissionEditing } = this.state;

        this.setState({
            permissionEditing: !permissionEditing,
            permissionSelection: new Set(),
            editingScoreId: undefined,
        });
    };

    private handleTogglePermissionSelection = (score: ISbDmScore): void => {
        this.setState((previous) => {
            const selection = new Set(previous.permissionSelection);
            if (selection.has(score.id)) {
                selection.delete(score.id);
            } else {
                selection.add(score.id);
            }

            return { permissionSelection: selection };
        });
    };

    private handleSelectAllPermissionScores = (): void => {
        const ids = this.state.scores.map((score) => {
            return score.id;
        });

        this.setState((previous) => {
            return { permissionSelection: new Set([...previous.permissionSelection, ...ids]) };
        });
    };

    private handleClearPermissionSelection = (): void => {
        this.setState({ permissionSelection: new Set() });
    };

    private handleOpenBulkPermissionEditor = (): void => {
        const { permissionSelection } = this.state;
        const catalogue = this.scoreCatalogue ?? this.props.dataModel.scores;
        const selected = catalogue.filter((score) => {
            return permissionSelection.has(score.id);
        });

        if (selected.length > 0) {
            this.bulkPermissionDialogRef.current?.open(selected);
        }
    };

    private handleBulkPermissionsApplied = (): void => {
        this.setState({ permissionSelection: new Set() });
        this.invalidateCatalogue();
        this.refreshView();
    };

    private handleSettingsChanged = (settings: IUISettings): Promise<boolean> => {
        this.setState({ currentSettings: settings });

        return Promise.resolve(true);
    };

    private handleScoreBookLoaded = (reason: ScoreBookChangeReason): Promise<boolean> => {
        // A refresh the model ran itself, or a score it dropped, replaces the score rows. Taking them as the new
        // catalogue keeps the filter and the set-list order in force without another request.
        if (reason === ScoreBookChangeReason.EntryDeleted
            || reason === ScoreBookChangeReason.LibraryRefreshed) {
            if (this.scoreCatalogue !== undefined) {
                const catalogue = [...this.props.dataModel.scores];
                this.scoreCatalogue = catalogue;

                const editingScoreId = this.state.editingScoreId;
                const stillVisible = editingScoreId === undefined || catalogue.some((score) => {
                    return score.id === editingScoreId;
                });

                if (!stillVisible) {
                    this.setState({ editingScoreId: undefined });
                }

                this.refreshView();
            }
        }

        return Promise.resolve(true);
    };

    private handleScoreEntryUpdated = (): Promise<boolean> => {
        // The model updates the score object itself, which the catalogue holds. Reapplying the view picks up a name
        // that the filter matches differently now.
        this.refreshView();

        return Promise.resolve(true);
    };

    private handlePermChanged = (): Promise<boolean> => {
        // The readable set may have changed, so the collection is read again.
        this.invalidateCatalogue();
        this.refreshView();

        return Promise.resolve(true);
    };

    private handleScoreTagsChanged = (): Promise<boolean> => {
        // A tag change can move a score in or out of the filter or into another set list. The model updated the score
        // object, so the cached catalogue shows the change as soon as the view is rebuilt.
        this.refreshView();

        return Promise.resolve(true);
    };

    private handleSetListsChanged = async (): Promise<boolean> => {
        const { dataModel } = this.props;
        const lists = dataModel.setLists;
        const activeId = this.state.activeSetListId;
        const stillVisible = activeId === undefined || lists.some((list) => {
            return list.id === activeId;
        });

        if (!stillVisible) {
            // The selected list was deleted or left the caller's reach. Falling back to All Scores keeps the
            // collection usable, and the notice names what happened.
            this.setState({
                setLists: lists,
                activeSetListId: undefined,
                setListRunningOrder: undefined,
                setListEditing: false,
                setListNotice: Messages.text("library.setListGone"),
            });
        } else {
            this.setState({ setLists: lists });
        }

        if (!this.props.open) {
            return Promise.resolve(true);
        }

        // Reordering a list or changing its members changes the running order, so the cached orders are read again.
        if (this.scoreCatalogue !== undefined && this.catalogueLoading === undefined) {
            await this.loadSetListOrders();
        }

        this.refreshView();

        return Promise.resolve(true);
    };

    private handleSetListSelect = (id?: PortableId): void => {
        const { activeSetListId, setListEditing, setListDraftPending, setListRunningOrder } = this.state;

        if (id === activeSetListId) {
            return;
        }

        // Another list has its own order, so switching would drop what the editor holds. That is refused with the
        // same hint the attempt to close the library gets.
        if (setListEditing && setListDraftPending) {
            this.setState({ setListCloseBlocked: true });

            return;
        }

        // The overall view has no running order. Leaving the old list's order in place would show its sequence until
        // the answer for the wider list arrives.
        this.setState({
            activeSetListId: id,
            setListRunningOrder: id === undefined ? undefined : setListRunningOrder,
            setListEditing: false,
            setListNotice: undefined,
        });
        void this.queryList(this.state.manualFilter, id);
    };

    /**
     * Opens the running-order editor for the active list, or asks it to close again. The cards show the whole
     * repertoire while it is open, so a score can be ticked into the list.
     */
    private handleToggleSetListEdit = (): void => {
        const { activeSetListId, setListEditing } = this.state;

        if (activeSetListId === undefined) {
            return;
        }

        if (setListEditing) {
            // The editor decides what happens to a composed order: it asks whether to save it, or goes straight away.
            this.setState((previous) => {
                return { setListCloseRequest: previous.setListCloseRequest + 1 };
            });

            return;
        }

        this.setState({
            setListEditing: true,
            setListMemberIds: new Set(),
            editingScoreId: undefined,
            permissionEditing: false,
            permissionSelection: new Set(),
        });
        void this.queryList(this.state.manualFilter, undefined);
    };

    /**
     * Leaves the set-list edit mode, which the editor does when it saved the order or when the user left it. The
     * cards return to the list's members in its saved order.
     */
    private handleSetListEditorClose = (): void => {
        this.setState({ setListEditing: false, setListDraftPending: false, setListCloseBlocked: false });
        void this.queryList(this.state.manualFilter, this.state.activeSetListId);
    };

    private handleSetListMembershipChanged = (memberIds: ReadonlySet<PortableId>): void => {
        this.setState({ setListMemberIds: memberIds });
    };

    /**
     * @param pending Whether the editor holds a composed order or an edited description that is not stored yet.
     */
    private handleSetListDraftChanged = (pending: boolean): void => {
        this.setState({ setListDraftPending: pending, setListCloseBlocked: pending && this.state.setListCloseBlocked });
    };

    /**
     * @returns Whether the library may close itself now. A click beside it or Escape would drop what the running-order
     * editor holds, so that is refused with a hint instead of taken silently.
     */
    private canCloseLibrary = (): boolean => {
        if (!this.state.setListDraftPending) {
            return true;
        }

        this.setState({ setListCloseBlocked: true });

        return false;
    };

    private handleSetListAdd = (): void => {
        this.setState({ setListNaming: null });
    };

    /**
     * @param list The list whose name is to be changed, which the running order asks for.
     */
    private handleSetListRename = (list: ISetListInfo): void => {
        this.setState({ setListNaming: list });
    };

    private handleSetListNamingClose = (): void => {
        this.setState({ setListNaming: undefined });
    };

    /**
     * @param id The id of the list that was created or renamed. The form closed itself; a new list is selected, while a
     * renamed one simply keeps its place.
     */
    private handleSetListNamed = (id: PortableId): void => {
        const created = this.state.setListNaming === null;
        this.setState({ setListNaming: undefined });

        if (created) {
            this.handleSetListSelect(id);
        }
    };

    /**
     * @param id The list the delete button of the active pill belongs to.
     */
    private handleSetListDelete = (id: PortableId): void => {
        void this.deleteSetList(id);
    };

    /**
     * Asks before the list goes, since its tag and its running order go with it. A refused deletion is reported in the
     * toolbar, where the notice of an unavailable list already shows.
     *
     * @param id The list to delete.
     */
    private async deleteSetList(id: PortableId): Promise<void> {
        const { dataModel } = this.props;
        const name = this.state.setLists.find((list) => {
            return list.id === id;
        })?.name;

        const closure = await this.confirmDialogRef.current?.show(
            Messages.format("library.deleteSetListQuestion", { name: name ?? "" }),
            {
                accept: Messages.text("action.delete"),
                refuse: Messages.text("action.cancel"),
                default: Messages.text("action.cancel"),
            },
            Messages.text("library.deleteSetListTitle"),
            [Messages.text("library.deleteSetListText")],
            undefined,
            true,
        );

        if (closure !== DialogResponseClosure.Accept) {
            return;
        }

        const result = await dataModel.deleteSetList(id);
        if (!result.success) {
            this.setState({ setListNotice: Messages.text("library.deleteSetListFailed") });
        }
    }

    /**
     * Puts a score into the edited set list or takes it out again. The editor holds the change until its drafts are
     * saved, so the checkbox only moves the score in the composed list.
     *
     * @param score The card whose checkbox was clicked.
     */
    private handleToggleMembership = (score: ISbDmScore): void => {
        this.setListEditorRef.current?.toggleMember(score.id);
    };

    private handleTagsChanged = (): Promise<boolean> => {
        // A deleted tag stays in the filter and is reported: dropping it would answer a wider question than the user
        // asked. The catalogue and the scores' assignments may have changed with the tag, so both are read again.
        this.invalidateCatalogue();
        this.refreshView();

        return Promise.resolve(true);
    };

    private handleNewScoreClick = (): void => {
        void this.runAction("new", undefined, this.assignableTagIds());
    };

    private handleImportClick = (): void => {
        void this.runAction("import");
    };

    /**
     * Runs when the dialog closed itself, which Escape and a click beside it do. A close the app requested is
     * already known there, so only a self-close is reported.
     */
    private handleDialogClose = (): void => {
        const { open, onClose } = this.props;

        if (open) {
            onClose?.();
        }
    };

    private handleFilterTagAdd = (groupIndex: number, tagId: PortableId): void => {
        const groups = this.withFilterRow(this.state.manualFilter, groupIndex).map((group, index) => {
            if (index !== groupIndex || group.tags.includes(tagId)) {
                return group;
            }

            return { ...group, tags: [...group.tags, tagId] };
        });

        void this.setManualFilter(groups);
    };

    private handleFilterTagRemove = (groupIndex: number, tagId: PortableId): void => {
        const groups = this.state.manualFilter.map((group, index) => {
            if (index !== groupIndex) {
                return group;
            }

            const tags = group.tags.filter((id) => {
                return id !== tagId;
            });

            return { ...group, tags };
        });

        void this.setManualFilter(groups);
    };

    /**
     * Stores the title text of a row and queries the list for it once typing pauses. The text never names a tag, so
     * only the list's answer changes here.
     *
     * @param groupIndex The row that was typed into.
     * @param text The text the row now holds.
     */
    private handleFilterTextChange = (groupIndex: number, text: string): void => {
        // The backend rejects a longer text, so the row never holds more than it accepts.
        const limited = text.slice(0, TagCombination.maxTextLength);
        const trimmed = limited.trim();
        const groups = this.withFilterRow(this.state.manualFilter, groupIndex).map((group, index) => {
            if (index !== groupIndex) {
                return group;
            }

            return trimmed.length === 0 ? { tags: group.tags } : { tags: group.tags, text: limited };
        });

        this.setState({ manualFilter: groups });
        this.scheduleFilterQuery(groups);
    };

    private handleFilterGroupAdd = (groupIndex: number): void => {
        // The new row goes below the one whose button was pressed; it starts empty.
        const groups = this.withFilterRow(this.state.manualFilter, groupIndex);
        groups.splice(groupIndex + 1, 0, { tags: [] });

        void this.setManualFilter(groups);
    };

    private handleFilterGroupRemove = (groupIndex: number): void => {
        const { manualFilter } = this.state;

        // One row always stays, so there is always a field to pick a tag in.
        if (manualFilter.length <= 1) {
            return;
        }

        void this.setManualFilter(manualFilter.filter((group, index) => {
            return index !== groupIndex;
        }));
    };

    private handleFilterReset = (): void => {
        void this.setManualFilter([]);
    };

    private handleFilterRetry = (): void => {
        void this.applyFilter();
    };

    /**
     * @param groups The rows of the manual filter.
     * @param rowIndex The row that a change addresses.
     *
     * @returns A copy of the rows, with empty rows appended up to `rowIndex`. The first row exists in the UI before
     * the filter holds it, so a change may address a row the filter does not carry yet.
     */
    private withFilterRow(groups: readonly ITagFilterGroup[], rowIndex: number): ITagFilterGroup[] {
        const rows = [...groups];
        while (rows.length <= rowIndex) {
            rows.push({ tags: [] });
        }

        return rows;
    }

    /**
     * @returns The tag ids of the first row that the user may put on a score.
     */
    private assignableTagIds(): PortableId[] {
        const { dataModel } = this.props;
        const active = new Set(this.state.manualFilter[0]?.tags ?? []);

        return dataModel.tags.filter((tag) => {
            // An instrument tag follows the tracks the new score starts with, so it is never assigned by hand.
            return active.has(tag.id) && tag.assignable && tag.instrumentId === undefined;
        }).map((tag) => {
            return tag.id;
        });
    }

    /**
     * @param groups The AND groups a combination is built from; the manual filter by default.
     *
     * @returns The combination the collection queries with. The manual filter stands on its own here; a set list
     * adds a further AND restriction on top of it instead of replacing it.
     */
    private effectiveCombination(groups: readonly ITagFilterGroup[] = this.state.manualFilter): ITagCombination {
        return TagCombination.normalize({ groups: [...groups] });
    }

    /**
     * @param groups The AND groups the manual filter now holds.
     *
     * @returns The filter applied, once the list the filter produces is known.
     */
    private async setManualFilter(groups: ITagFilterGroup[]): Promise<void> {
        this.setState({ manualFilter: groups });

        // A query that is already scheduled would ask for the text of a row the user has moved on from.
        this.stopSearchTimer();

        // The query is started with the groups at hand: a state update is applied later, so the filter the list is
        // built for would otherwise still be the previous one.
        await this.applyFilter(groups);
    }

    /**
     * @param groups The groups of the manual filter as they stand now.
     */
    private scheduleFilterQuery(groups: ITagFilterGroup[]): void {
        this.stopSearchTimer();
        this.searchTimer = setTimeout(() => {
            this.searchTimer = undefined;
            void this.applyFilter(groups);
        }, ScoreLibrary.searchDelay);
    }

    /** Cancels a pending query for a title text that was typed, which a newer change makes pointless. */
    private stopSearchTimer(): void {
        if (this.searchTimer !== undefined) {
            clearTimeout(this.searchTimer);
            this.searchTimer = undefined;
        }
    }

    /**
     * @returns The completions the selector offers: every usable tag, with its owner so same-named tags can be told
     * apart.
     */
    private tagCompletions(): ITagCompletion[] {
        const { dataModel } = this.props;

        return dataModel.tags.map((tag) => {
            return {
                caption: tag.name,
                tagId: tag.id,
                owner: tagOwnerCaption(tag),
                colorIndex: tag.colorIndex,
            };
        });
    }

    /**
     * @returns The set list the cards are restricted to, or undefined while the collection shows every readable
     * score. The set-list edit mode needs the whole repertoire, so a score that is not a member yet can be ticked
     * into the edited list.
     */
    private activeSetList(): PortableId | undefined {
        return this.state.setListEditing ? undefined : this.state.activeSetListId;
    }

    /**
     * A closed library has its cards detached from the document, where they have no place to measure. Starting an
     * animation from there would make every card slide in from the corner, so a closed dialog reports no places.
     *
     * @returns Where the score cards stand right now, which is what the animation of a list change starts from, or
     * undefined while the dialog is not on screen.
     */
    private measureCards(): Map<string, DOMRect> | undefined {
        const host = this.cardsHostRef.current;
        if (host?.isConnected !== true) {
            return undefined;
        }

        const places = new Map<string, DOMRect>();
        host.querySelectorAll<HTMLElement>("[data-score-id]").forEach((card) => {
            places.set(`score:${card.dataset.scoreId}`, card.getBoundingClientRect());
        });

        return places;
    }

    /**
     * @param places Where the cards stood before the change.
     * @param scores The scores the view shows from now on.
     *
     * @returns The cards that the change drops, each with the place and the ordinal it held, so it can fade out right
     * there instead of simply vanishing. The places are taken relative to the card area, which positions and clips it.
     */
    private leavingCardsOf(places: Map<string, DOMRect> | undefined,
        scores: readonly ISbDmScore[]): ILeavingCard[] {
        const host = this.cardsHostRef.current;
        if (places === undefined || host === null) {
            return [];
        }

        const hostRect = host.getBoundingClientRect();
        if (hostRect.width === 0 || hostRect.height === 0) {
            return [];
        }

        const kept = new Set(scores.map((score) => {
            return score.id;
        }));

        const leaving: ILeavingCard[] = [];
        this.state.scores.forEach((score, index) => {
            const rect = kept.has(score.id) ? undefined : places.get(`score:${score.id}`);
            if (rect === undefined) {
                return;
            }

            // Only a card inside the visible area has a fade out worth showing; a card scrolled far out of view would
            // only add a copy that nobody sees and that could cover the cards remaining on screen.
            if (rect.bottom <= hostRect.top || rect.top >= hostRect.bottom) {
                return;
            }

            leaving.push({
                score,
                position: index + 1,
                left: rect.left - hostRect.left + host.scrollLeft,
                top: rect.top - hostRect.top + host.scrollTop,
                width: rect.width,
                height: rect.height,
            });
        });

        return leaving;
    }

    /**
     * @param pending Whether cards are fading out, which keeps the state that renders them.
     */
    private scheduleLeavingCleanup(pending: boolean): void {
        if (this.leavingTimer !== undefined) {
            clearTimeout(this.leavingTimer);
            this.leavingTimer = undefined;
        }

        if (pending) {
            this.leavingTimer = setTimeout(() => {
                this.leavingTimer = undefined;
                this.setState({ leavingCards: [] });
            }, ScoreLibrary.exitDuration);
        }
    }

    /**
     * Brings the cards of an activated list into place: a score card slides from where it stood before into the place
     * the list gives it, the elements of the list and the cards that are new to the view fade in where they are, and
     * the cards the list dropped fade out where they still stand. A reader who asked for reduced motion, and an
     * environment without the Web Animations API, get the cards without the animation.
     */
    private animateCards(): void {
        const places = this.placesBeforeListChange;
        this.placesBeforeListChange = undefined;

        const host = this.cardsHostRef.current;
        if (places === undefined || host === null || typeof host.animate !== "function"
            || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            return;
        }

        const fadeIn = [{ opacity: 0 }, { opacity: 1 }];
        const fadeOut = [{ opacity: 1 }, { opacity: 0 }];

        // The cards that the list dropped are still rendered, at the place they held, so they fade out as they are.
        host.querySelectorAll<HTMLElement>(".score-card-leaving").forEach((card) => {
            card.animate(fadeOut, { duration: ScoreLibrary.exitDuration, easing: "ease-in" });
        });

        host.querySelectorAll<HTMLElement>("[data-score-id]:not(.score-card-leaving), [data-element-id]")
            .forEach((card) => {
                const scoreId = card.dataset.scoreId;
                if (scoreId === undefined) {
                    card.animate(fadeIn, { duration: ScoreLibrary.elementFadeDuration, easing: "ease-out" });

                    return;
                }

                const before = places.get(`score:${scoreId}`);
                if (before === undefined) {
                    card.animate(fadeIn, { duration: ScoreLibrary.fadeDuration, easing: "ease-out" });

                    return;
                }

                const now = card.getBoundingClientRect();
                const offsetX = before.left - now.left;
                const offsetY = before.top - now.top;
                if (offsetX === 0 && offsetY === 0) {
                    return;
                }

                card.animate(
                    [{ transform: `translate(${offsetX}px, ${offsetY}px)` }, { transform: "none" }],
                    { duration: ScoreLibrary.slideDuration, easing: "cubic-bezier(0.2, 0, 0, 1)" },
                );
            });
    }

    /**
     * Shows the list for the current filter and set-list selection. The collection is read once when the library
     * opens; this method only filters that catalogue, so a filter or a list switch needs no request of its own. A
     * filter that names tags the catalogue does not hold is reported without touching the list.
     *
     * @param groups The AND groups of the manual filter.
     * @param setListId The set list to restrict the list to, or undefined for all readable scores.
     */
    private async queryList(groups: ITagFilterGroup[], setListId: PortableId | undefined): Promise<void> {
        const request = ++this.filterRequest;
        const combination = this.effectiveCombination(groups);

        this.stopLoadingTimer();

        const unavailable = this.unavailableTagIds(combination);
        if (unavailable.length > 0) {
            this.setState({ listState: ScoreListState.InvalidFilter, ignoredTagIds: unavailable });

            return;
        }

        // The filter is usable again, so a report about unavailable tags would be stale while the collection is read.
        if (this.state.listState === ScoreListState.InvalidFilter) {
            this.setState({ listState: ScoreListState.Ready, ignoredTagIds: [] });
        }

        if (this.scoreCatalogue === undefined || this.catalogueLoading !== undefined) {
            this.loadingTimer = setTimeout(() => {
                this.loadingTimer = undefined;

                if (request === this.filterRequest) {
                    this.setState({ listState: ScoreListState.Loading, ignoredTagIds: [] });
                }
            }, ScoreLibrary.loadingDelay);

            const loaded = await this.loadCatalogue();
            this.stopLoadingTimer();

            // A newer filter was applied while the collection was on its way; that call applies its own view.
            if (request !== this.filterRequest) {
                return;
            }

            if (!loaded) {
                this.setState({ listState: ScoreListState.Failed, ignoredTagIds: [] });

                return;
            }
        }

        // The cards change their sequence and their number with the list that is activated, so their places have to
        // be read while they still stand where the previous view put them. Without motion the places are of no use:
        // the cards then simply take their new places instead of sliding and fading.
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const places = setListId === undefined || reduceMotion ? undefined : this.measureCards();

        this.showCatalogueView(groups, setListId, places);
    }

    /**
     * @param groups The AND groups of the manual filter.
     * @param setListId The set list the view is restricted to, or undefined for all readable scores.
     * @param places Where the cards stood before the change, for the slide animation, or undefined without motion.
     */
    private showCatalogueView(groups: ITagFilterGroup[], setListId: PortableId | undefined,
        places: Map<string, DOMRect> | undefined): void {
        const { dataModel } = this.props;
        const list = setListId === undefined
            ? undefined
            : dataModel.setLists.find((candidate) => {
                return candidate.id === setListId;
            });

        if (setListId !== undefined && list === undefined) {
            // The list was deleted or left the caller's reach while the collection was cached. All scores are shown
            // again, with a note that names what happened instead of silently widening the list.
            this.setState({
                activeSetListId: undefined,
                setListRunningOrder: undefined,
                setListNotice: Messages.text("library.setListGone"),
            });

            this.showCatalogueView(groups, undefined, places);

            return;
        }

        const scores = this.filterCatalogue(groups, list?.tagId);
        const leavingCards = this.leavingCardsOf(places, scores);

        this.placesBeforeListChange = places;
        this.scheduleLeavingCleanup(leavingCards.length > 0);

        this.setState({
            listState: ScoreListState.Ready,
            ignoredTagIds: [],
            scores,
            setListRunningOrder: setListId === undefined ? undefined : this.setListOrders.get(setListId),
            leavingCards,
        });
    }

    /**
     * @param groups The AND groups of the manual filter.
     * @param listTagId The tag that makes a score a member of the active set list, or undefined for all scores.
     *
     * @returns The scores of the filter in the catalogue's order.
     */
    private filterCatalogue(groups: readonly ITagFilterGroup[], listTagId: PortableId | undefined): ISbDmScore[] {
        const catalogue = this.scoreCatalogue ?? [];
        const combination = this.effectiveCombination(groups);

        return catalogue.filter((score) => {
            if (listTagId !== undefined && !score.tagIds.includes(listTagId)) {
                return false;
            }

            return TagCombination.matches(combination, { tagIds: new Set(score.tagIds), name: score.name });
        });
    }

    /**
     * @returns The collection read once when the library opens, shared by queries that ask while it is on its way.
     */
    private loadCatalogue(): Promise<boolean> {
        const running = this.catalogueLoading;
        if (running?.generation === this.catalogueGeneration) {
            return running.promise;
        }

        const generation = this.catalogueGeneration;
        const promise = this.fetchCatalogue(generation);
        this.catalogueLoading = { generation, promise };

        return promise;
    }

    /**
     * @param generation The catalogue generation the read belongs to; an answer for an older one is dropped.
     *
     * @returns Whether the catalogue and the running orders are cached now.
     */
    private async fetchCatalogue(generation: number): Promise<boolean> {
        try {
            const outcome = await this.props.dataModel.queryScores(TagCombination.empty);

            if (generation !== this.catalogueGeneration || outcome.result !== ScoreQueryResult.Applied) {
                return false;
            }

            this.scoreCatalogue = [...this.props.dataModel.scores];
            await this.loadSetListOrders();

            return generation === this.catalogueGeneration;
        } catch {
            return false;
        } finally {
            if (this.catalogueLoading?.generation === generation) {
                this.catalogueLoading = undefined;
            }
        }
    }

    /**
     * Reads the running order of every set list the caller can reach, which the view applies from the cache later.
     */
    private async loadSetListOrders(): Promise<void> {
        const generation = this.catalogueGeneration;
        const { dataModel } = this.props;
        const lists = [...dataModel.setLists];

        const entries = await Promise.all(lists.map(async (list) => {
            const order = await dataModel.loadSetListScores(list.id);

            return [list.id, { elements: order.elements, order: order.order }] as const;
        }));

        // A catalogue read that replaced this one has its own orders, so an answer for an older generation is dropped.
        if (generation !== this.catalogueGeneration) {
            return;
        }

        this.setListOrders.clear();
        entries.forEach(([id, runningOrder]) => {
            this.setListOrders.set(id, runningOrder);
        });
    }

    /**
     * Drops the cached collection and the running orders, so the next query reads them from the backend again.
     */
    private invalidateCatalogue(): void {
        this.catalogueGeneration++;
        this.scoreCatalogue = undefined;
        this.setListOrders.clear();
        this.catalogueLoading = undefined;
    }

    /**
     * Applies the current filter and set list again while the library is open. A catalogue read that is still on
     * its way applies the view itself when it finishes.
     */
    private refreshView(): void {
        if (this.props.open && this.catalogueLoading === undefined) {
            void this.applyFilter();
        }
    }

    /**
     * Queries the list for the manual filter and the current set-list selection.
     *
     * @param groups The AND groups of the manual filter; the current filter by default.
     */
    private async applyFilter(groups: ITagFilterGroup[] = this.state.manualFilter): Promise<void> {
        await this.queryList(groups, this.activeSetList());
    }

    /** Cancels a pending delay that would announce a running query, which an answer makes pointless. */
    private stopLoadingTimer(): void {
        if (this.loadingTimer !== undefined) {
            clearTimeout(this.loadingTimer);
            this.loadingTimer = undefined;
        }
    }

    /**
     * @param combination The combination to inspect.
     *
     * @returns The ids it names that the usable catalogue does not hold.
     */
    private unavailableTagIds(combination: ITagCombination): PortableId[] {
        const { dataModel } = this.props;
        const usable = new Set(dataModel.tags.map((tag) => {
            return tag.id;
        }));

        return combination.groups.flatMap((group) => {
            return group.tags;
        }).filter((tagId) => {
            return !usable.has(tagId);
        });
    }

    /**
     * @param action The action to run.
     * @param score The score it applies to, if it needs one.
     * @param tagIds For a new score, the tags it starts with.
     *
     * @returns Whether the app handled the action.
     */
    private async runAction(action: string, score?: ISbDmScore, tagIds?: PortableId[]): Promise<boolean> {
        const { onAction } = this.props;

        return await onAction?.(action, score, tagIds) ?? false;
    }
}
