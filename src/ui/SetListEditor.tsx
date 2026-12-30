/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { type ComponentChild, createRef } from "preact";

import { Button } from "../components/ui/framework/Button.js";
import { Badge } from "../components/ui/framework/Badge.js";
import { ConfirmDialog } from "../components/ui/composites/ConfirmDialog.js";
import { Container } from "../components/ui/framework/Container.js";
import { Dialog, DialogResponseClosure } from "../components/ui/framework/Dialog.js";
import { Icon } from "../components/ui/framework/Icon.js";
import { Label } from "../components/ui/framework/Label.js";
import { Popup } from "../components/ui/framework/Popup.js";
import { PortalCloseReason, type IPortalProperties } from "../components/ui/framework/Portal.js";
import { UIIcon } from "../components/ui/framework/UIIcon.js";
import { ComponentPlacement, UIComponent, type ICommonUIProperties } from "../components/ui/framework/UIComponent.js";
import { ChildAlignment, ChildWrap, Orientation } from "../components/ui/framework/ui-types.js";
import type {
    IScoreListEntry, IScoreMeta, ISetListElement, ISetListInfo, ISetListOrder, ISetListOrderEntry,
} from "../core/DatabaseTypes.js";
import { setListEntryNoteLimit, SetListEntryKind } from "../core/DatabaseTypes.js";
import { Messages } from "../i18n/Messages.js";
import { PortableIds, type PortableId } from "../supplement/PortableIds.js";
import type { ISbDmScore, ScoreBookDataModel } from "../core/ScoreBookDataModel.js";
import {
    defaultSetListIconKey, isSetListIconKey, setListIconGroups, type SetListIconKey,
} from "../core/SetListIcons.js";
import { requisitions } from "../supplement/Requisitions.js";
import { ScoreMetaBadges } from "./ScoreMetaBadges.js";
import { elementLengthCaption } from "./SetListElementCard.js";
import { SetListPermissionEditor } from "./SetListPermissionEditor.js";
import { setListGlyphOf, setListIconGlyphs } from "./SetListIconGlyphs.js";

const createDraftId = (): PortableId => {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    let binary = "";
    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }

    const encoded = btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
    const id = PortableIds.parsePortableId(encoded);
    if (id === undefined) {
        throw new Error("Could not create a set-list draft id.");
    }

    return id;
};

export interface ISetListEditorProperties extends ICommonUIProperties {
    dataModel: ScoreBookDataModel;

    /** The list to edit. Its revision is read on every save, so a change made in the meantime is reported. */
    list: ISetListInfo;

    /**
     * The scores the collection shows while the editor is open. A member that was only just ticked is not part of the
     * stored list yet, so its row takes its name and facts from here.
     */
    repertoire: readonly ISbDmScore[];

    /**
     * Counts the requests to leave the edit mode. The collection raises it when the edit switch is pressed, so the
     * editor can ask about pending changes before it goes.
     */
    closeRequest: number;

    /** Called with the ids of the members the editor is composing, which the cards' checkboxes follow. */
    onMembershipChanged: (memberIds: ReadonlySet<PortableId>) => void;

    /**
     * Called when the collection starts or stops holding something that is not stored yet: a composed order, a changed
     * membership or an edited description. The collection keeps the library open while that is the case, so a click
     * beside it cannot throw the work away.
     */
    onDraftChanged: (pending: boolean) => void;

    /** Asks the collection for the small form that renames the list, which it owns like the one that creates one. */
    onRename: (list: ISetListInfo) => void;

    /** Called when the editor is done, either after saving or when the user leaves it without the changes. */
    onClose: () => void;
}

/** The description of one entry, as the mini editor holds it while the editor is open. */
interface IEntryDraft {
    note: string;
    icon: SetListIconKey;
}

/**
 * An element the user put into the running order. It has no place in the database yet, which is why the composed order
 * carries it under a placeholder id until the changes are saved.
 */
interface IElementDraft {
    note: string;
    icon?: SetListIconKey;
    durationSeconds?: number;
}

/** What a row shows about its score: the name and the facts it states about itself. */
interface IRowSource {
    name: string;
    meta?: IScoreMeta;
}

interface ISetListEditorState {
    /** The running order as the backend holds it: its score rows, its elements and the sequence of both. */
    stored: ISetListOrder;

    /**
     * What the user is composing, as entry keys: an entry being in this list is the membership, its order is the
     * running order. Nothing of it reaches the backend before the changes are saved.
     */
    orderDraft: ISetListOrderEntry[];

    /** The descriptions the user wrote, by score id; an entry without one keeps what the list has stored. */
    entryDrafts: Map<PortableId, IEntryDraft>;

    /**
     * The elements the user added, by the placeholder id the composed order carries them with. Nothing of them reaches
     * the backend before the changes are saved.
     */
    pendingElements: Map<PortableId, IElementDraft>;

    /** The stored elements the user took out; they are removed when the changes are saved. */
    removedElements: Set<PortableId>;

    /** The entry whose mini editor is open, if any. */
    editingEntryId?: PortableId;

    /** The element whose values are entered while the form the drop opened is on screen. */
    insertDraft?: IInsertDraft;

    /** The key of the row being dragged, if any. */
    draggingId?: string;

    /** The key of the row the pointer is over while another row is dragged, which marks where it would land. */
    dropTargetId?: string;

    /** Whether the element card is the thing being dragged, which turns a drop into an insertion. */
    inserting: boolean;

    busy: boolean;

    /** What the last change answered, or that it was refused. */
    message?: string;

    /** The change was refused because somebody else had changed the list first. */
    conflict: boolean;
}

/** What the form asks for before an element is put into the running order. */
interface IInsertDraft {
    /** The score row the element is to precede. */
    before: ISetListOrderEntry;

    note: string;

    /** The icon it is to wear, the same catalogue the descriptions of the scores use. */
    icon: SetListIconKey;

    /** The length in minutes, as the field holds it. */
    minutes: string;
}

/**
 * The running order of a set list, shown beside the score cards while the collection is in set-list edit mode. Its
 * rows are the members in the order the user composes, and membership itself is ticked on the cards. Everything the
 * editor holds stays local: leaving the edit mode asks whether to save it, to drop it or to keep on editing, the same
 * question the score editor asks.
 */
export class SetListEditor extends UIComponent<ISetListEditorProperties, ISetListEditorState> {
    private readonly entryPopupRef = createRef<Popup | null>();
    private readonly confirmDialogRef = createRef<ConfirmDialog | null>();
    private readonly insertDialogRef = createRef<Dialog | null>();
    private readonly permissionEditorRef = createRef<SetListPermissionEditor | null>();

    /** Set while the drafts are on their way to the backend, so a reload cannot replace them in between. */
    private saving = false;

    /** Set while the question about the unsaved drafts is on screen, so it cannot be stacked. */
    private asking = false;

    /** What the collection last heard about pending changes, so only a change of that answer is reported. */
    private reportedDraft = false;

    /** The membership the collection last heard, in a comparable form. */
    private reportedMembers = "";

    /**
     * The edit switch, while a draft is open. A press there leaves the edit mode, which asks about the draft, so it
     * must not count as the press beside the mini editor that stores it.
     */
    private entryAnchorArea?: HTMLElement;

    public constructor(props: ISetListEditorProperties) {
        super(props);

        this.state = {
            stored: { scores: [], elements: [], order: [] },
            orderDraft: [],
            entryDrafts: new Map(),
            pendingElements: new Map(),
            removedElements: new Set(),
            inserting: false,
            busy: false,
            conflict: false,
        };
    }

    public override componentDidMount(): void {
        requisitions.register("setListsChanged", this.handleSetListsChanged);
        void this.loadEntries();
    }

    public override componentDidUpdate(previousProperties: ISetListEditorProperties): void {
        const { closeRequest } = this.props;

        if (closeRequest !== previousProperties.closeRequest) {
            this.handleCloseRequest();
        }

        this.reportDraft();
        this.reportMembership();
    }

    public override componentWillUnmount(): void {
        requisitions.unregister("setListsChanged", this.handleSetListsChanged);

        // The editor goes away with a draft in it, so the collection must not stay blocked by it.
        if (this.reportedDraft) {
            this.reportedDraft = false;
            this.props.onDraftChanged(false);
        }
    }

    /**
     * Puts a score into the composed list or takes it out again. The change is only held here until the editor is
     * left, so a tick can be revoked without anything having reached the backend.
     *
     * @param scoreId The score whose card checkbox was ticked.
     */
    public toggleMember(scoreId: PortableId): void {
        const { busy, orderDraft } = this.state;

        if (busy) {
            return;
        }

        const key = SetListEditor.keyOf({ kind: SetListEntryKind.Score, id: scoreId });
        const member = orderDraft.some((entry) => {
            return SetListEditor.keyOf(entry) === key;
        });

        const order = member
            ? orderDraft.filter((entry) => {
                return SetListEditor.keyOf(entry) !== key;
            })
            : [...orderDraft, { kind: SetListEntryKind.Score, id: scoreId }];

        this.setState({ orderDraft: order, message: undefined, conflict: false });
    }

    public render(): ComponentChild {
        const { message, conflict } = this.state;

        const cards = this.renderCards();
        const banner = this.renderBanner(message, conflict);
        const rows = this.renderRows();
        const entryEditor = this.renderEntryEditor();
        const insertForm = this.renderInsertForm();
        const preview = this.renderInsertPreview();

        return (
            <Container id="setListEditor" className="set-list-editor" orientation={Orientation.TopDown}>
                {cards}
                {banner}
                {rows}
                {entryEditor}
                {insertForm}
                {preview}
                <ConfirmDialog ref={this.confirmDialogRef} />
                <SetListPermissionEditor ref={this.permissionEditorRef} dataModel={this.props.dataModel} />
            </Container>
        );
    }

    /**
     * @param draft The order the user composed so far.
     * @param order The entries the list holds right now, in their stored order.
     * @param keep The keys of the entries the user added, which the stored order cannot know yet.
     * @param drop The keys of the entries the user took out, which must not come back.
     *
     * @returns The draft without the entries that left the list, followed by the stored entries that are new to it.
     * The composed order of the remaining rows stays, so a change elsewhere does not undo the work done so far.
     */
    private static reconcile(draft: readonly ISetListOrderEntry[], order: readonly ISetListOrderEntry[],
        keep: ReadonlySet<string>, drop: ReadonlySet<string>): ISetListOrderEntry[] {
        const present = new Set(order.map((entry) => {
            return SetListEditor.keyOf(entry);
        }));
        const known = new Set(draft.map((entry) => {
            return SetListEditor.keyOf(entry);
        }));

        const kept = draft.filter((entry) => {
            const key = SetListEditor.keyOf(entry);

            return present.has(key) || keep.has(key);
        });
        const added = order.filter((entry) => {
            const key = SetListEditor.keyOf(entry);

            return !known.has(key) && !drop.has(key);
        });

        return [...kept, ...added];
    }

    /**
     * @param entry One place of the running order.
     *
     * @returns Its key, which survives the two id spaces a row can come from.
     */
    private static keyOf(entry: ISetListOrderEntry): string {
        return `${entry.kind}:${entry.id}`;
    }

    /**
     * @param entry The stored member, if the list holds it.
     *
     * @returns The icon it wears, or the catalogue's default while it names none.
     */
    private static iconOf(entry: IScoreListEntry | undefined): SetListIconKey {
        const stored = entry?.icon;

        return isSetListIconKey(stored) ? stored : defaultSetListIconKey;
    }

    /**
     * @returns The two cards above the rows: what the list is, and where an element between the scores would be put.
     */
    private renderCards(): ComponentChild {
        return (
            <Container className="set-list-editor-cards" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Start}>
                {this.renderInfoCard()}
                {this.renderInsertCard()}
            </Container>
        );
    }

    /**
     * @returns The card that names the list, offers the button that renames it, and sums up what the composed running
     * order holds.
     */
    private renderInfoCard(): ComponentChild {
        const { list, onRename } = this.props;
        const { count, length } = this.factsOf(this.state.orderDraft);

        let permissionButton: ComponentChild = undefined;
        if (list.managesAccess) {
            permissionButton = (
                <Button
                    id="setListPermissionsButton"
                    className="set-list-editor-card-action"
                    imageOnly={true}
                    round={true}
                    title={Messages.text("perm.groupAccess")}
                    onClick={this.handlePermissionsClick}
                >
                    <Icon src={UIIcon.Key} />
                </Button>
            );
        }

        const renameButton = (
            <Button className="set-list-editor-card-action" imageOnly={true} round={true}
                title={Messages.text("setLists.renameTitle")}
                onClick={() => {
                    onRename(list);
                }}>
                <Icon src={UIIcon.Pencil} />
            </Button>
        );

        return (
            <Container className="set-list-editor-card set-list-editor-card-info" orientation={Orientation.TopDown}>
                <Container className="set-list-editor-card-title" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <span className="set-list-editor-card-name" title={list.name}>{list.name}</span>
                    {permissionButton}
                    {renameButton}
                </Container>
                <Container className="set-list-editor-card-facts" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    {this.renderFact(UIIcon.PlaylistMusic, count)}
                    <span className="set-list-editor-card-fact-separator">·</span>
                    {this.renderFact(UIIcon.Clock, length)}
                </Container>
            </Container>
        );
    }

    /**
     * @param icon The icon that stands for the fact.
     * @param caption What the fact says.
     *
     * @returns One fact of the list's card: its icon followed by its caption.
     */
    private renderFact(icon: UIIcon, caption: string): ComponentChild {
        return (
            <Container className="set-list-editor-card-fact" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Icon src={icon} className="set-list-editor-card-fact-icon" />
                <span className="set-list-editor-card-fact-caption">{caption}</span>
            </Container>
        );
    }

    /**
     * @returns The card that puts an element between the scores. It is dragged onto a score row: the form that opens
     * there asks for the text and the length, and the element then takes the place above that row.
     */
    private renderInsertCard(): ComponentChild {
        const { inserting } = this.state;

        const className = inserting
            ? "set-list-editor-card set-list-editor-card-insert is-dragging"
            : "set-list-editor-card set-list-editor-card-insert";

        return (
            <Container className={className} orientation={Orientation.TopDown} draggable={true}
                title={Messages.text("setList.dragHint")} onDragStart={this.handleInsertDragStart}
                onDragEnd={this.handleInsertDragEnd}>
                <Icon src={UIIcon.TimerOutline} className="set-list-editor-card-insert-icon" />
                <Container className="set-list-editor-card-insert-body" orientation={Orientation.TopDown}>
                    <span className="set-list-editor-card-insert-title">{Messages.text("setList.insertTitle")}</span>
                    <span className="set-list-editor-card-insert-hint">{Messages.text("setList.dragMe")}</span>
                </Container>
            </Container>
        );
    }

    /**
     * @returns The shape the pointer carries while the card is dragged: what an element looks like, with the places
     * its values take.
     */
    private renderInsertPreview(): ComponentChild {
        return (
            <Container id="setListElementPreview" className="set-list-editor-row set-list-editor-row-preview"
                orientation={Orientation.LeftToRight} crossAlignment={ChildAlignment.Center}>
                <Icon src={UIIcon.DragVertical} className="set-list-editor-handle" />
                <Badge className="set-list-editor-position" caption="1" />
                <Icon src={UIIcon.TimerOutline} className="set-list-editor-element-icon" />
                <Container className="set-list-editor-identity" orientation={Orientation.TopDown}>
                    <span className="set-list-editor-name">{Messages.text("setList.previewName")}</span>
                    <span className="set-list-editor-element-length">{Messages.text("setList.previewLength")}</span>
                </Container>
            </Container>
        );
    }

    /**
     * @param orderDraft The composed entries.
     *
     * @returns How many scores the list holds and how long they play in sum, the elements between them included.
     * Entries that state no length are left out of the sum, so an incomplete order reports no length at all.
     */
    private factsOf(orderDraft: readonly ISetListOrderEntry[]): { count: string; length: string; } {
        let seconds = 0;
        let known = 0;
        let scores = 0;

        for (const entry of orderDraft) {
            if (entry.kind === SetListEntryKind.Score) {
                scores += 1;
            }

            const duration = this.durationOf(entry);
            if (duration !== undefined) {
                seconds += duration;
                known += 1;
            }
        }

        const count = Messages.format("filter.scoreCount", { count: scores });
        const length = known === 0
            ? Messages.text("setList.lengthUnknown")
            : Messages.format("elements.minutes", { minutes: Math.max(1, Math.round(seconds / 60)) });

        return { count, length };
    }

    /**
     * @param entry One place of the running order.
     *
     * @returns How long it takes, as far as it is known: the facts of a score, the entered length of an element.
     */
    private durationOf(entry: ISetListOrderEntry): number | undefined {
        if (entry.kind === SetListEntryKind.Element) {
            return this.elementOf(entry.id)?.durationSeconds;
        }

        return this.rowSourceOf(entry.id).meta?.durationSeconds;
    }

    /**
     * @param elementId The element in question.
     *
     * @returns The element, taken from the drafts while the user added it and from the stored order otherwise.
     */
    private elementOf(elementId: PortableId): ISetListElement | undefined {
        const pending = this.state.pendingElements.get(elementId);
        if (pending !== undefined) {
            return { id: elementId, ...pending };
        }

        return this.state.stored.elements.find((element) => {
            return element.id === elementId;
        });
    }

    /**
     * @param scoreId The score in question.
     *
     * @returns The stored score row, or undefined when the list does not hold it yet.
     */
    private scoreEntryOf(scoreId: PortableId): IScoreListEntry | undefined {
        return this.state.stored.scores.find((entry) => {
            return entry.id === scoreId;
        });
    }

    /**
     * @param message What the last change answered, if anything.
     * @param conflict Whether the change was refused because the list had changed in the meantime.
     *
     * @returns The note above the rows, or nothing while there is nothing to report.
     */
    private renderBanner(message: string | undefined, conflict: boolean): ComponentChild {
        if (message === undefined) {
            return undefined;
        }

        const className = conflict
            ? "set-list-editor-message set-list-editor-conflict"
            : "set-list-editor-message";

        return <Label className={className} caption={message} wrap={true} />;
    }

    /**
     * @returns The scrolling area of the editor: the composed entries in their order, or a hint when nothing is
     * composed yet. While an entry is dragged, the area tells the stylesheet to let the drag events through to the
     * rows themselves, so the highlight follows the pointer instead of flickering over the parts of a row.
     */
    private renderRows(): ComponentChild {
        const { orderDraft, draggingId, inserting } = this.state;

        let content: ComponentChild;
        if (orderDraft.length === 0) {
            content = (
                <Label className="set-list-editor-empty" wrap={true}
                    caption={Messages.text("setList.empty")} />
            );
        } else {
            content = orderDraft.map((entry, index) => {
                return this.renderRow(entry, index, orderDraft.length);
            });
        }

        const className = draggingId === undefined && !inserting
            ? "set-list-editor-rows"
            : "set-list-editor-rows is-dragging";

        return (
            <Container className={className} orientation={Orientation.TopDown}>
                {content}
            </Container>
        );
    }

    /**
     * @param scoreId The score in question.
     *
     * @returns Its name and facts: from the stored entry while the list holds it, otherwise from the repertoire, since
     * a score that was only just ticked is not part of the stored list yet.
     */
    private rowSourceOf(scoreId: PortableId): IRowSource {
        const entry = this.scoreEntryOf(scoreId);

        if (entry !== undefined) {
            return { name: entry.name, meta: entry.meta };
        }

        const score = this.props.repertoire.find((candidate) => {
            return candidate.id === scoreId;
        });

        return { name: score?.name ?? `#${scoreId}`, meta: score?.meta };
    }

    /**
     * @param entry The composed place to render.
     * @param index Its position in the composed order.
     * @param count How many entries the list holds.
     *
     * @returns One row: a score with its facts and its description line, or an element with its text and its length.
     * The arrows are the alternative to dragging, so the order also changes without a pointer.
     */
    private renderRow(entry: ISetListOrderEntry, index: number, count: number): ComponentChild {
        const { busy, draggingId, dropTargetId } = this.state;
        const key = SetListEditor.keyOf(entry);
        const name = entry.kind === SetListEntryKind.Score
            ? this.rowSourceOf(entry.id).name
            : this.elementOf(entry.id)?.note ?? Messages.text("elements.pause");

        const classes = ["set-list-editor-row"];
        if (entry.kind === SetListEntryKind.Element) {
            classes.push("set-list-editor-row-element");
        }

        if (draggingId === key) {
            classes.push("set-list-editor-row-dragging");
        }

        if (dropTargetId === key) {
            classes.push("set-list-editor-row-target");
        }

        const content = entry.kind === SetListEntryKind.Score
            ? this.renderScoreRow(entry.id, name, index, count, busy)
            : this.renderElementRow(entry.id, name, index, count, busy);

        return (
            <Container
                key={key}
                className={classes.join(" ")}
                orientation={Orientation.TopDown}
                data-entry-key={key}
                draggable={!busy}
                onDragStart={(event) => {
                    this.handleDragStart(event, key);
                }}
                onDragEnter={() => {
                    this.handleDragEnter(key);
                }}
                onDragOver={(event) => {
                    event.preventDefault();
                }}
                onDragLeave={() => {
                    this.handleDragLeave(key);
                }}
                onDrop={(event) => {
                    event.preventDefault();
                    this.handleDrop(entry);
                }}
                onDragEnd={this.handleDragEnd}
            >
                {content}
            </Container>
        );
    }

    /**
     * @param scoreId The score to render.
     * @param name The name the controls name it by.
     * @param index Its position in the composed order.
     * @param count How many entries the list holds.
     * @param busy Whether a save is on its way.
     *
     * @returns The two lines of a score row and its description line.
     */
    private renderScoreRow(scoreId: PortableId, name: string, index: number, count: number,
        busy: boolean): ComponentChild {
        const head = this.renderRowHead(scoreId, this.rowSourceOf(scoreId), name, index, count, busy);
        const foot = this.renderRowFoot(scoreId, name, busy);

        return (
            <>
                {head}
                {foot}
            </>
        );
    }

    /**
     * @param elementId The element to render.
     * @param name The text it carries.
     * @param index Its position in the composed order.
     * @param count How many entries the list holds.
     * @param busy Whether a save is on its way.
     *
     * @returns The one line of an element: its text, the length it takes and the button that removes it again.
     */
    private renderElementRow(elementId: PortableId, name: string, index: number, count: number,
        busy: boolean): ComponentChild {
        const entry: ISetListOrderEntry = { kind: SetListEntryKind.Element, id: elementId };
        const length = elementLengthCaption(this.durationOf(entry));
        const icon = setListGlyphOf(this.elementOf(elementId)?.icon);

        return (
            <Container className="set-list-editor-entry" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Icon src={UIIcon.DragVertical} className="set-list-editor-handle" />
                <Badge className="set-list-editor-position" caption={String(index + 1)} />
                <Icon src={icon} className="set-list-editor-element-icon" />
                <Container className="set-list-editor-identity" orientation={Orientation.TopDown}>
                    <span className="set-list-editor-name" title={name}>{name}</span>
                    <span className="set-list-editor-element-length">{length}</span>
                </Container>
                <Container className="set-list-editor-row-actions" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Button imageOnly={true} title={Messages.format("setList.moveUp", { name })}
                        disabled={busy || index === 0}
                        onClick={() => {
                            this.move(entry, -1);
                        }}>
                        <Icon src={UIIcon.ArrowUp} />
                    </Button>
                    <Button imageOnly={true} title={Messages.format("setList.moveDown", { name })}
                        disabled={busy || index === count - 1}
                        onClick={() => {
                            this.move(entry, 1);
                        }}>
                        <Icon src={UIIcon.ArrowDown} />
                    </Button>
                    <Button imageOnly={true} title={Messages.format("setList.removeFromList", { name })}
                        disabled={busy}
                        onClick={() => {
                            this.deleteElement(elementId);
                        }}>
                        <Icon src={UIIcon.Close} />
                    </Button>
                </Container>
            </Container>
        );
    }

    /**
     * @param scoreId The score to render.
     * @param source Its name and facts.
     * @param name The name the controls name it by.
     * @param index Its position in the composed order.
     * @param count How many entries the list holds.
     * @param busy Whether a save is on its way.
     *
     * @returns The two lines of the entry: its position and name, then the facts the score states about itself.
     */
    private renderRowHead(scoreId: PortableId, source: IRowSource, name: string, index: number, count: number,
        busy: boolean): ComponentChild {
        const { meta } = source;

        return (
            <Container className="set-list-editor-entry" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Icon src={UIIcon.DragVertical} className="set-list-editor-handle" />
                <Badge className="set-list-editor-position" caption={String(index + 1)} />
                <Container className="set-list-editor-identity" orientation={Orientation.TopDown}>
                    <span className="set-list-editor-name" title={name}>{name}</span>
                    <ScoreMetaBadges meta={meta} />
                </Container>
                <Container className="set-list-editor-row-actions" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Button imageOnly={true} title={Messages.format("setList.moveUp", { name })}
                        disabled={busy || index === 0}
                        onClick={() => {
                            this.move({ kind: SetListEntryKind.Score, id: scoreId }, -1);
                        }}>
                        <Icon src={UIIcon.ArrowUp} />
                    </Button>
                    <Button imageOnly={true} title={Messages.format("setList.moveDown", { name })}
                        disabled={busy || index === count - 1}
                        onClick={() => {
                            this.move({ kind: SetListEntryKind.Score, id: scoreId }, 1);
                        }}>
                        <Icon src={UIIcon.ArrowDown} />
                    </Button>
                    <Button imageOnly={true} title={Messages.format("setList.removeFromList", { name })}
                        disabled={busy}
                        onClick={() => {
                            this.removeFromDraft(scoreId);
                        }}>
                        <Icon src={UIIcon.Close} />
                    </Button>
                </Container>
            </Container>
        );
    }

    /**
     * @param scoreId The member whose description the line belongs to.
     * @param name The name the edit button names the score by.
     * @param busy Whether a save is on its way.
     *
     * @returns The line under the entry: its icon, its description or a hint that there is none, and the button that
     * opens the mini editor. What that editor holds stays local until the changes are saved.
     */
    private renderRowFoot(scoreId: PortableId, name: string, busy: boolean): ComponentChild {
        const draft = this.draftOf(scoreId);
        const note = draft.note;
        const icon = setListGlyphOf(draft.icon === defaultSetListIconKey ? undefined : draft.icon);
        const buttonTitle = Messages.format("setList.editDescription", { name });

        let caption: ComponentChild;
        if (note.length > 0) {
            caption = <span className="set-list-editor-note" title={note}>{note}</span>;
        } else {
            caption = <span className="set-list-editor-note set-list-editor-note-empty">
                {Messages.text("setList.addDescription")}
            </span>;
        }

        return (
            <Container className="set-list-editor-foot" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Icon src={icon} className="set-list-editor-foot-icon" />
                {caption}
                <Button id={`setListEntryEdit-${scoreId}`} className="set-list-editor-foot-edit" plain={true}
                    title={buttonTitle} disabled={busy}
                    onClick={(event) => {
                        this.handleEntryEdit(scoreId, event);
                    }}>
                    <span>{Messages.text("setList.edit")}</span>
                </Button>
            </Container>
        );
    }

    /**
     * @returns The mini editor of one entry: its description and the icon catalogue. The foot line's button opens it,
     * a press beside it keeps what it holds for the save, and Escape drops that entry's draft. The popup stays
     * mounted, so its ref can open it; it shows nothing while no entry is being edited.
     */
    /**
     * @returns The small form a drop opens: the text of the element, the icon it wears and how long it takes. Escape
     * and a press beside it close the form without inserting anything.
     */
    private renderInsertForm(): ComponentChild {
        const { insertDraft, busy } = this.state;
        const before = insertDraft?.before;
        const name = before === undefined ? "" : this.rowSourceOf(before.id).name;

        let noteField: ComponentChild = undefined;
        let minutesField: ComponentChild = undefined;
        let iconGroups: ComponentChild = undefined;
        if (insertDraft !== undefined) {
            noteField = (
                <input
                    id="setListElementNote"
                    className="set-list-element-note"
                    type="text"
                    aria-label={Messages.text("setList.whatHappensAria")}
                    placeholder={Messages.text("setList.announcementPlaceholder")}
                    value={insertDraft.note}
                    onInput={this.handleInsertNoteInput}
                    onKeyDown={this.handleInsertKeyDown}
                />
            );

            minutesField = (
                <input
                    id="setListElementMinutes"
                    className="set-list-element-minutes"
                    type="number"
                    min="1"
                    max="120"
                    aria-label={Messages.text("setList.minutesAria")}
                    value={insertDraft.minutes}
                    onInput={this.handleInsertMinutesInput}
                    onKeyDown={this.handleInsertKeyDown}
                />
            );

            const chosen = insertDraft.icon;
            iconGroups = setListIconGroups.map((group) => {
                return this.renderIconGroup(Messages.text(group.captionKey), group.keys, chosen, (icon) => {
                    this.pickInsertIcon(icon);
                });
            });
        }

        return (
            <Dialog id="setListElementDialog" ref={this.insertDialogRef} className="set-list-element-dialog"
                ariaLabel={Messages.text("setList.insertTitle")} closeOnBackdropClick={true}
                onClose={this.handleInsertClosed}>
                <Container className="set-list-element-form" orientation={Orientation.TopDown}>
                    <Label caption={Messages.format("setList.insertBefore", { name })} />
                    {noteField}
                    <Label caption={Messages.text("setList.minutesLabel")} />
                    {minutesField}
                    <Label caption={Messages.text("setList.iconLabel")} />
                    <Container className="set-list-element-icons" orientation={Orientation.TopDown}>
                        {iconGroups}
                    </Container>
                    <Container className="set-list-element-actions" orientation={Orientation.LeftToRight}
                        mainAlignment={ChildAlignment.End}>
                        <Button id="setListElementConfirm" isDefault={true} disabled={busy}
                            onClick={this.handleInsertClick}>
                            <span>{Messages.text("setList.insert")}</span>
                        </Button>
                    </Container>
                </Container>
            </Dialog>
        );
    }

    private renderEntryEditor(): ComponentChild {
        const { editingEntryId } = this.state;

        let content: ComponentChild = undefined;
        if (editingEntryId !== undefined) {
            const draft = this.draftOf(editingEntryId);
            const iconGroups = setListIconGroups.map((group) => {
                return this.renderIconGroup(Messages.text(group.captionKey), group.keys, draft.icon, (icon) => {
                    this.pickEntryIcon(icon);
                });
            });

            content = (
                <Container className="set-list-entry-editor" orientation={Orientation.TopDown}>
                    <textarea
                        id="setListEntryNote"
                        className="set-list-entry-editor-note"
                        aria-label={Messages.text("setList.descriptionAria")}
                        placeholder={Messages.text("setList.descriptionPlaceholder")}
                        rows={3}
                        maxLength={setListEntryNoteLimit}
                        value={draft.note}
                        onInput={this.handleEntryNoteInput}
                    />
                    <Container className="set-list-entry-editor-icons" orientation={Orientation.TopDown}>
                        {iconGroups}
                    </Container>
                </Container>
            );
        }

        return (
            <Popup
                id="setListEntryEditor"
                ref={this.entryPopupRef}
                showArrow={true}
                focusOnOpen={true}
                placement={ComponentPlacement.BottomLeft}
                offset={6}
                anchorArea={this.entryAnchorArea}
                header={<Label caption={Messages.text("setList.descriptionHeader")} />}
                onClose={this.handleEntryEditorClosed}
            >
                {content}
            </Popup>
        );
    }

    /**
     * @param caption The caption of the block.
     * @param keys The icons of that block.
     * @param chosen The icon the draft currently names.
     * @param pick Called with the icon the user presses.
     *
     * @returns One block of the icon picker.
     */
    private renderIconGroup(caption: string, keys: readonly SetListIconKey[], chosen: SetListIconKey,
        pick: (icon: SetListIconKey) => void): ComponentChild {
        const buttons = keys.map((key) => {
            const selected = key === chosen;
            const className = selected ? "set-list-icon-choice is-selected" : "set-list-icon-choice";

            return (
                <Button key={key} className={className} imageOnly={true} plain={true} title={key}
                    aria-pressed={selected}
                    onClick={() => {
                        pick(key);
                    }}>
                    <Icon src={setListIconGlyphs[key]} />
                </Button>
            );
        });

        return (
            <Container key={caption} className="set-list-icon-group" orientation={Orientation.TopDown}>
                <Label className="set-list-icon-group-caption" caption={caption} />
                <Container className="set-list-icon-row" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center} wrap={ChildWrap.Wrap}>
                    {buttons}
                </Container>
            </Container>
        );
    }

    /**
     * @param scoreId The entry in question.
     *
     * @returns The description the entry is to carry: the one the user wrote, or what the list has stored for it. A
     * score that is only ticked but not stored yet carries no description.
     */
    private draftOf(scoreId: PortableId): IEntryDraft {
        const { entryDrafts } = this.state;
        const draft = entryDrafts.get(scoreId);
        if (draft !== undefined) {
            return draft;
        }

        const entry = this.scoreEntryOf(scoreId);

        return { note: entry?.note ?? "", icon: SetListEditor.iconOf(entry) };
    }

    /**
     * Reads the running order again. The drafts stay, since they are the work the user did; only entries that left the
     * list lose their row.
     */
    private async loadEntries(): Promise<void> {
        const { dataModel, list } = this.props;
        const stored = await dataModel.loadSetListScores(list.id);

        this.setState((previous) => {
            // The stored order does not know the elements the user added, and it still knows the ones they took out.
            const keep = new Set([...previous.pendingElements.keys()].map((id) => {
                return SetListEditor.keyOf({ kind: SetListEntryKind.Element, id });
            }));
            const drop = new Set([...previous.removedElements].map((id) => {
                return SetListEditor.keyOf({ kind: SetListEntryKind.Element, id });
            }));

            return {
                stored,
                orderDraft: SetListEditor.reconcile(previous.orderDraft, stored.order, keep, drop),
            };
        });
    }

    /**
     * @param entry The entry to move.
     * @param delta How far it moves; a negative value moves it up.
     */
    private move(entry: ISetListOrderEntry, delta: number): void {
        const { orderDraft } = this.state;
        const key = SetListEditor.keyOf(entry);
        const index = orderDraft.findIndex((candidate) => {
            return SetListEditor.keyOf(candidate) === key;
        });
        const target = index + delta;

        if (index < 0 || target < 0 || target >= orderDraft.length) {
            return;
        }

        const next = [...orderDraft];
        next.splice(index, 1);
        next.splice(target, 0, entry);

        this.setState({ orderDraft: next, message: undefined, conflict: false });
    }

    /**
     * Takes a score out of the composed list, which is what the save then applies. The row goes right away, so the list
     * reads as it will be.
     *
     * @param scoreId The score to take out.
     */
    private removeFromDraft(scoreId: PortableId): void {
        this.toggleMember(scoreId);
    }

    /**
     * Takes an element out of the composed order. An element the user added themselves leaves it without a trace, while
     * one the list holds is remembered until the changes are saved.
     *
     * @param elementId The element to remove.
     */
    private deleteElement(elementId: PortableId): void {
        this.setState((previous) => {
            const orderDraft = previous.orderDraft.filter((entry) => {
                return entry.kind !== SetListEntryKind.Element || entry.id !== elementId;
            });

            const pendingElements = new Map(previous.pendingElements);
            const removedElements = new Set(previous.removedElements);

            if (!pendingElements.delete(elementId)) {
                removedElements.add(elementId);
            }

            return { orderDraft, pendingElements, removedElements, message: undefined, conflict: false };
        });
    }

    /**
     * @returns Whether the composed list differs from the stored one, in its membership or in its order.
     */
    private hasOrderChanges(): boolean {
        const { stored, orderDraft } = this.state;
        const saved = stored.order.map((entry) => {
            return SetListEditor.keyOf(entry);
        });

        return orderDraft.length !== saved.length
            || orderDraft.some((entry, index) => {
                return SetListEditor.keyOf(entry) !== saved[index];
            });
    }

    /**
     * @returns Whether one of the written descriptions says something the stored entry does not have. An entry that
     * was merely opened and left untouched holds nothing that is worth a question.
     */
    private hasEntryChanges(): boolean {
        const { entryDrafts } = this.state;

        for (const [scoreId, draft] of entryDrafts) {
            const entry = this.scoreEntryOf(scoreId);

            if (draft.note.trim() !== (entry?.note ?? "")
                || draft.icon !== SetListEditor.iconOf(entry)) {
                return true;
            }
        }

        return false;
    }

    /**
     * @returns Whether leaving the edit mode would drop a composed list or an edited description.
     */
    private hasChanges(): boolean {
        return this.hasOrderChanges() || this.hasEntryChanges();
    }

    /**
     * Tells the collection whether the editor holds something that is not stored yet. It changes with every tick, with
     * every drag and with a typed description, so it is compared before it is reported.
     */
    private reportDraft(): void {
        const pending = this.hasChanges();

        if (pending !== this.reportedDraft) {
            this.reportedDraft = pending;
            this.props.onDraftChanged(pending);
        }
    }

    /**
     * Tells the collection which scores the editor is composing, so the cards' checkboxes follow the draft instead of
     * the backend. The order is ignored: only the membership matters here, and an element is no membership.
     */
    private reportMembership(): void {
        const { orderDraft } = this.state;
        const memberIds = orderDraft.filter((entry) => {
            return entry.kind === SetListEntryKind.Score;
        }).map((entry) => {
            return entry.id;
        });
        const key = [...memberIds].sort((left, right) => {
            return left < right ? -1 : left > right ? 1 : 0;
        }).join(",");

        if (key === this.reportedMembers) {
            return;
        }

        this.reportedMembers = key;
        this.props.onMembershipChanged(new Set(memberIds));
    }

    private handlePermissionsClick = (event: MouseEvent | KeyboardEvent): void => {
        const { list } = this.props;
        const button = event.currentTarget;

        if (button instanceof HTMLElement) {
            this.permissionEditorRef.current?.open(button.getBoundingClientRect(), list);
        }
    };

    /**
     * Runs when the collection asks to leave the edit mode. Without a change the editor simply goes; otherwise it asks
     * whether to save the drafts, to drop them or to keep on editing - the same question the score editor asks. The
     * mini editor is closed first, so the question is not covered by its popup.
     */
    private handleCloseRequest(): void {
        if (!this.hasChanges()) {
            this.props.onClose();

            return;
        }

        this.entryPopupRef.current?.close(true);
        void this.askToLeave();
    }

    /**
     * Puts the three ways out to the user: saving the drafts and leaving, leaving without them, or staying.
     */
    private async askToLeave(): Promise<void> {
        if (this.asking) {
            return;
        }

        this.asking = true;

        const actions = {
            accept: Messages.text("setList.saveChanges"),
            refuse: Messages.text("setList.stayInEditMode"),
            alternative: Messages.text("setList.ignoreChanges"),
            default: Messages.text("setList.stayInEditMode"),
        };

        const closure = await this.confirmDialogRef.current?.show(
            Messages.text("setList.unsavedQuestion"), actions);

        this.asking = false;

        if (closure === DialogResponseClosure.Cancel || closure === DialogResponseClosure.Decline) {
            return;
        }

        if (closure === DialogResponseClosure.Accept) {
            if (await this.saveDrafts()) {
                this.props.onClose();
            }

            return;
        }

        this.props.onClose();
    }

    /**
     * Writes what the editor holds, in an order that keeps the writes valid: the membership first, since a description
     * can only be stored for a score the list holds, then the descriptions and finally the composed order.
     *
     * @returns Whether everything reached the backend. A refusal keeps the editor open with a note about it.
     */
    private async saveDrafts(): Promise<boolean> {
        const { dataModel, list } = this.props;
        const { stored, orderDraft, entryDrafts } = this.state;

        this.saving = true;
        this.setState({ busy: true, message: undefined, conflict: false });

        const stop = (message?: string, conflict = false): false => {
            this.saving = false;
            this.setState({
                busy: false,
                message: message ?? Messages.text("setList.saveFailed"),
                conflict,
            });

            return false;
        };

        const composedIds = orderDraft.filter((entry) => {
            return entry.kind === SetListEntryKind.Score;
        }).map((entry) => {
            return entry.id;
        });
        const savedIds = stored.scores.map((entry) => {
            return entry.id;
        });
        const removed = savedIds.filter((scoreId) => {
            return !composedIds.includes(scoreId);
        });
        const added = composedIds.filter((scoreId) => {
            return !savedIds.includes(scoreId);
        });

        for (const scoreId of removed) {
            if (!await dataModel.unassignTag(scoreId, list.tagId)) {
                return stop(Messages.text("setList.removeScoreFailed"));
            }
        }

        for (const scoreId of added) {
            if (!await dataModel.assignTag(scoreId, list.tagId)) {
                return stop(Messages.text("setList.addScoreFailed"));
            }
        }

        for (const [scoreId, draft] of entryDrafts) {
            // A score that was taken out of the list takes its description with it.
            if (!composedIds.includes(scoreId)) {
                continue;
            }

            const entry = this.scoreEntryOf(scoreId);
            const note = draft.note.trim();
            if (note === (entry?.note ?? "") && draft.icon === SetListEditor.iconOf(entry)) {
                continue;
            }

            const icon = draft.icon === defaultSetListIconKey ? undefined : draft.icon;
            if (!await dataModel.saveSetListEntry(list.id, scoreId, note, icon)) {
                // The data model already reported why it was refused.
                return stop(Messages.text("setList.descriptionSaveFailed"));
            }
        }

        const elements = await this.saveElements(orderDraft);
        if (elements.error !== undefined) {
            return stop(elements.error);
        }

        const elementIds = elements.elementIds ?? new Map<PortableId, PortableId>();

        if (this.hasOrderChanges()) {
            // The membership and the element writes bumped the revision, so the order is stored against the one the
            // list has now.
            await dataModel.reloadSetLists();
            const revision = dataModel.setLists.find((candidate) => {
                return candidate.id === list.id;
            })?.revision ?? list.revision;

            // The composed order names the elements the user added by their placeholder; they answer to the ids the
            // list gave them now.
            const composed = orderDraft.map((entry): ISetListOrderEntry => {
                const storedId = entry.kind === SetListEntryKind.Element ? elementIds.get(entry.id) : undefined;

                return storedId === undefined ? entry : { kind: entry.kind, id: storedId };
            });

            const result = await dataModel.reorderSetList(list.id, revision, composed);
            if (!result.success) {
                if (result.conflict) {
                    await this.loadEntries();

                    return stop(Messages.text("setList.changedMeanwhile"), true);
                }

                return stop(result.error ?? Messages.text("setList.orderSaveFailed"));
            }
        }

        this.saving = false;
        this.setState({ busy: false });

        return true;
    }

    /**
     * Writes the elements the drafts hold: the ones the user took out are removed, the ones they added are inserted at
     * the place they stand in the composed order.
     *
     * @param orderDraft The composed order.
     *
     * @returns The stored id of every element the user added, by its placeholder, or the reason a write failed.
     */
    private async saveElements(orderDraft: readonly ISetListOrderEntry[]): Promise<{
        elementIds?: Map<PortableId, PortableId>;
        error?: string;
    }> {
        const { dataModel, list } = this.props;
        const { pendingElements, removedElements } = this.state;

        const elementIds = new Map<PortableId, PortableId>();
        for (const elementId of removedElements) {
            const removed = await dataModel.deleteSetListElement(list.id, elementId);
            if (!removed.success) {
                return { error: removed.error ?? Messages.text("setList.removePauseFailed") };
            }
        }

        for (const [index, entry] of orderDraft.entries()) {
            const draft = entry.kind === SetListEntryKind.Element ? pendingElements.get(entry.id) : undefined;
            if (draft === undefined) {
                continue;
            }

            // The element takes the place above the next entry the list already holds; with none after it, it is
            // appended. Elements the user added in a row keep their sequence because each one is inserted in turn.
            const anchor = orderDraft.slice(index + 1).find((candidate) => {
                return candidate.kind === SetListEntryKind.Score || !pendingElements.has(candidate.id);
            });

            const result = await dataModel.addSetListElement(list.id, anchor, draft.note, draft.icon,
                draft.durationSeconds);
            if (!result.success || result.entryId === undefined) {
                return { error: result.error ?? Messages.text("setList.insertPauseFailed") };
            }

            elementIds.set(entry.id, result.entryId);
        }

        return { elementIds };
    }

    private handleDragStart(event: DragEvent, key: string): void {
        // The data has to be set for a drag to start at all; what it holds does not matter, the editor keeps the key.
        event.dataTransfer?.setData("text/plain", key);
        this.setState({ draggingId: key, inserting: false, dropTargetId: undefined });
    }

    /**
     * Starts dragging the element card. The pointer carries a preview of an element, so the drop reads as "this is
     * what lands here".
     *
     * @param event The drag start of the card.
     */
    private handleInsertDragStart = (event: DragEvent): void => {
        const preview = document.getElementById("setListElementPreview");
        const dataTransfer = event.dataTransfer ?? undefined;

        if (dataTransfer !== undefined) {
            dataTransfer.effectAllowed = "copy";
            dataTransfer.setData("text/plain", "element");
            if (preview !== null) {
                dataTransfer.setDragImage(preview, 16, 16);
            }
        }

        this.setState({ inserting: true, draggingId: undefined, dropTargetId: undefined });
    };

    private handleInsertDragEnd = (): void => {
        this.setState({ inserting: false, dropTargetId: undefined });
    };

    /**
     * @param event The input in the text field of the insert form.
     */
    private handleInsertNoteInput = (event: Event): void => {
        const { insertDraft } = this.state;

        if (insertDraft !== undefined) {
            this.setState({ insertDraft: { ...insertDraft, note: (event.currentTarget as HTMLInputElement).value } });
        }
    };

    /**
     * @param event The input in the minutes field of the insert form.
     */
    private handleInsertMinutesInput = (event: Event): void => {
        const { insertDraft } = this.state;

        if (insertDraft !== undefined) {
            const minutes = (event.currentTarget as HTMLInputElement).value;

            this.setState({ insertDraft: { ...insertDraft, minutes } });
        }
    };

    /**
     * @param event The key press in one of the form's fields. Enter inserts the element, so the form needs no second
     * click.
     */
    private handleInsertKeyDown = (event: KeyboardEvent): void => {
        if (event.key === "Enter") {
            event.preventDefault();
            this.insertElement();
        }
    };

    private handleInsertClick = (): void => {
        this.insertElement();
    };

    /**
     * Puts the element the form describes into the composed order, right above the score it was dropped on. It stays a
     * draft: the list gets it when the changes are saved, together with the order that such an entry has no stored id
     * for yet.
     */
    private insertElement(): void {
        const { insertDraft } = this.state;

        if (insertDraft === undefined) {
            return;
        }

        const minutes = Number(insertDraft.minutes);
        const duration = Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes * 60) : undefined;
        const id = createDraftId();
        const element: ISetListOrderEntry = { kind: SetListEntryKind.Element, id };
        const beforeKey = SetListEditor.keyOf(insertDraft.before);

        this.setState((previous) => {
            const orderDraft = [...previous.orderDraft];
            const index = orderDraft.findIndex((entry) => {
                return SetListEditor.keyOf(entry) === beforeKey;
            });

            orderDraft.splice(index < 0 ? orderDraft.length : index, 0, element);

            const pendingElements = new Map(previous.pendingElements);
            pendingElements.set(id, {
                note: insertDraft.note.trim(),
                icon: insertDraft.icon === defaultSetListIconKey ? undefined : insertDraft.icon,
                durationSeconds: duration,
            });

            return { orderDraft, pendingElements, insertDraft: undefined, message: undefined, conflict: false };
        });

        this.insertDialogRef.current?.close(false);
    }

    /**
     * Runs when the form closed itself, which Escape and a press beside it do: the element is not inserted.
     */
    private handleInsertClosed = (): void => {
        if (this.state.insertDraft !== undefined) {
            this.setState({ insertDraft: undefined });
            this.setState({ message: undefined });
        }
    };

    /**
     * Opens the mini editor for one entry, or closes the one that is open. What it holds stays local either way; only
     * the save writes it.
     *
     * @param scoreId The score whose description is edited.
     * @param event The click on the button, which names the element the popup anchors to.
     */
    private handleEntryEdit(scoreId: PortableId, event: MouseEvent | KeyboardEvent): void {
        const { editingEntryId } = this.state;

        if (editingEntryId === scoreId) {
            this.setState({ editingEntryId: undefined });
            this.entryPopupRef.current?.close(true);

            return;
        }

        const target = event.currentTarget as HTMLElement | null;

        this.entryAnchorArea = document.getElementById("setListsEdit") ?? undefined;
        this.setState({ editingEntryId: scoreId });
        if (target !== null) {
            this.entryPopupRef.current?.open(target);
        }
    }

    private handleEntryNoteInput = (event: Event): void => {
        this.writeDraft((draft) => {
            return { ...draft, note: (event.currentTarget as HTMLTextAreaElement).value };
        });
    };

    /**
     * @param icon The icon the entry is to wear.
     */
    private pickEntryIcon(icon: SetListIconKey): void {
        this.writeDraft((draft) => {
            return { ...draft, icon };
        });
    }

    /**
     * @param icon The icon the element that is being inserted is to wear.
     */
    private pickInsertIcon(icon: SetListIconKey): void {
        this.setState((previous) => {
            const { insertDraft } = previous;

            return insertDraft === undefined ? {} : { insertDraft: { ...insertDraft, icon } };
        });
    }

    /**
     * Changes the draft of the entry the mini editor is open for.
     *
     * @param change Builds the new draft from the current one.
     */
    private writeDraft(change: (draft: IEntryDraft) => IEntryDraft): void {
        const { editingEntryId } = this.state;

        if (editingEntryId === undefined) {
            return;
        }

        const draft = change(this.draftOf(editingEntryId));
        this.setState((previous) => {
            const entryDrafts = new Map(previous.entryDrafts);
            entryDrafts.set(editingEntryId, draft);

            return { entryDrafts };
        });
    }

    /**
     * Runs when the mini editor closed itself. A press beside it keeps the draft for the save, Escape drops it, and a
     * close the editor asked for leaves the state to the code that closed it.
     *
     * @param cancelled Whether the close counts as a cancellation for the popup itself.
     * @param portalProperties The properties the portal closed with.
     * @param reason What made the popup go away.
     */
    private handleEntryEditorClosed = (cancelled: boolean, portalProperties: IPortalProperties,
        reason: PortalCloseReason): void => {
        if (reason === PortalCloseReason.Programmatic) {
            return;
        }

        const { editingEntryId } = this.state;
        this.setState((previous) => {
            const entryDrafts = new Map(previous.entryDrafts);
            if (reason === PortalCloseReason.Escape && editingEntryId !== undefined) {
                // Escape takes back what was written for this entry; the stored description counts again.
                entryDrafts.delete(editingEntryId);
            }

            return { entryDrafts, editingEntryId: undefined };
        });
    };

    private handleDragEnter(key: string): void {
        const { draggingId, inserting, dropTargetId } = this.state;

        if ((inserting || draggingId !== undefined) && key !== dropTargetId) {
            this.setState({ dropTargetId: key });
        }
    }

    private handleDragLeave(key: string): void {
        if (this.state.dropTargetId === key) {
            this.setState({ dropTargetId: undefined });
        }
    }

    private handleDragEnd = (): void => {
        this.setState({ draggingId: undefined, dropTargetId: undefined, inserting: false });
    };

    /**
     * Handles a drop on one row: a dragged row takes its place, while the element card opens the form that inserts a
     * pause or an announcement above that row. Inserting needs a score row to drop on, so nothing can be appended to
     * the end of the list.
     *
     * @param target The entry the drop landed on.
     */
    private handleDrop(target: ISetListOrderEntry): void {
        const { orderDraft, draggingId, inserting } = this.state;
        const targetKey = SetListEditor.keyOf(target);

        this.setState({ draggingId: undefined, dropTargetId: undefined });

        if (inserting) {
            this.setState({ inserting: false });

            if (target.kind === SetListEntryKind.Score) {
                this.setState({
                    insertDraft: { before: target, note: "", icon: defaultSetListIconKey, minutes: "1" },
                });
                this.insertDialogRef.current?.open();
            }

            return;
        }

        if (draggingId === undefined || draggingId === targetKey) {
            return;
        }

        const dragged = orderDraft.find((entry) => {
            return SetListEditor.keyOf(entry) === draggingId;
        });

        if (dragged === undefined) {
            return;
        }

        const next = orderDraft.filter((entry) => {
            return SetListEditor.keyOf(entry) !== draggingId;
        });
        const targetIndex = next.findIndex((entry) => {
            return SetListEditor.keyOf(entry) === targetKey;
        });
        next.splice(targetIndex, 0, dragged);

        this.setState({ orderDraft: next, message: undefined, conflict: false });
    }

    private handleSetListsChanged = (): Promise<boolean> => {
        // While the drafts are being written, a reload would replace them halfway through.
        if (!this.saving) {
            void this.loadEntries();
        }

        return Promise.resolve(true);
    };
}
