/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { type IncomingMessage, type ServerResponse } from "node:http";

import { NameText } from "../core/NameText.js";
import { isSetListIconKey } from "../core/SetListIcons.js";
import { setListEntryNoteLimit } from "../core/DatabaseTypes.js";
import { ApiErrorCode } from "../core/types/api.js";
import { PortableIds, type PortableId } from "../supplement/PortableIds.js";
import { TagPalette } from "../core/TagPalette.js";
import { Auth, EntityType, type ITokenPayload } from "./Auth.js";
import type { IDbStatement } from "./database.js";
import { type RequestContext } from "./RequestContext.js";
import { SetListAccess, type ISetListRights, type ISetListRow } from "./SetListAccess.js";
import { SetListEntries, SetListEntryKind, type ISetListEntryRow } from "./SetListEntries.js";
import { SetListMembership } from "./SetListMembership.js";
import { SetListOrder } from "./SetListOrder.js";
import { ScoreEntries, type IScoreEntryJson } from "./ScoreEntries.js";
import { TagAccess, type ITagAccessContext, type ITagRow } from "./TagAccess.js";
import { TagFilter, TagFilterProblem } from "./TagFilter.js";

/** A score of a set list as the client receives it: the card's description plus what the list added to the entry. */
interface ISetListScoreJson extends IScoreEntryJson {
    /** The description the entry carries in this list, if it has one. */
    note?: string;

    /** The key of the icon the entry shows, if its author picked one. */
    icon?: string;
}

/** A pause or an announcement between two scores, as the client receives it. */
interface ISetListElementJson {
    /** The row of the running order, which an edit submits back in its order. */
    id: PortableId;

    /** The text of the element. */
    note?: string;

    /** The key of the icon it shows. */
    icon?: string;

    /** How long it takes. */
    durationSeconds?: number;
}

/** One place of a running order: a score of the list, or an element between the scores. */
interface ISetListOrderEntryJson {
    kind: SetListEntryKind;
    id: PortableId;
}

/** A set list as the client receives it. */
interface ISetListJson {
    id: PortableId;
    name: string;
    tagId: PortableId;
    revision: number;

    /** How many member scores the caller may read, which is what the selector's pill shows. */
    memberCount: number;

    /** The groups the list is granted to, with the write flag the permission rows hold. */
    groups: Array<{ groupId: PortableId; writable: boolean; }>;

    /** The owner of the list, exactly as a score has one. */
    ownerId?: PortableId;
    ownerName?: string;

    /** Whether the caller may change the list. */
    editable: boolean;

    /** Whether the caller may grant the list to groups: its owner and the administrators. */
    managesAccess: boolean;
}

/**
 * The handlers behind the set-list actions. A set list is defined by one tag: a score belongs to it while that tag is
 * assigned, so the list copies no score and grants no score access. A list belongs to the administrator who created
 * it, sharing it with a group grants reading only, and the administrators of the instance reach every list; the rules
 * themselves live in `SetListAccess`. These handlers
 * own the list itself - its name, its group grants, its revision and its saved order. `SetListMembership` resolves
 * which scores it holds and `SetListOrder` how they are placed, so neither a grant nor an order can widen what a
 * caller may see.
 */
export class SetListRoutes {
    public constructor(private readonly ctx: RequestContext) { }

    /**
     * Lists the set lists the caller may select, with the number of member scores they may read.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleListSetLists(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = this.ctx.getAuthUser(req);
        const rows = await this.ctx.auth.adapter.query<ISetListRow>(
            "SELECT id, tag_id AS tagId, revision FROM set_lists", [],
        );

        const tags = await this.tagRows(rows.map((row) => {
            return row.tagId;
        }));
        const shares = await this.sharingRows();
        const owners = await this.ownerRows();
        const access = await SetListAccess.rights(this.ctx.auth, user, rows.map((row) => {
            return row.id;
        }));
        const counts = await this.memberCounts(user, rows, tags, access);

        const entries: ISetListJson[] = [];
        for (const row of rows) {
            const tag = tags.get(row.tagId);
            const rights = access.get(row.id);
            if (tag === undefined || rights === undefined) {
                continue;
            }

            const owner = owners.get(row.id);

            entries.push(this.listJson(row, tag, rights.editable, rights.editable,
                shares.get(row.id) ?? [], owner?.ownerId, counts.get(row.id) ?? 0, owner?.ownerName));
        }

        entries.sort((left, right) => {
            return NameText.compare(left.name, right.name);
        });

        this.ctx.sendJson(res, {
            setLists: entries,
            readableScoreCount: await this.readableScoreCount(user),
            canCreate: SetListRoutes.createsLists(await TagAccess.contextFor(this.ctx.auth, user)),
        });
    }

    /**
     * Reads one set list with its scores: the visible members in the list's saved order, narrowed by the optional
     * manual filter. Scores the caller cannot read stay out of the result and never influence its count.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleGetSetList(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = this.ctx.getAuthUser(req);
        const body = await this.ctx.readJsonBody(req);
        const queryId = this.ctx.getRequestUrl(req).searchParams.get("id");
        const rawId = queryId ?? body.id;
        const listId = PortableIds.parsePortableId(rawId);

        if (listId === undefined) {
            this.ctx.sendError(res, ApiErrorCode.MissingParameter, 400, { name: "id" });

            return;
        }

        const entry = await SetListAccess.load(this.ctx.auth.adapter, listId);
        const access = user === undefined
            ? new Map<PortableId, ISetListRights>()
            : await SetListAccess.rights(this.ctx.auth, user, [listId]);
        const rights = access.get(listId);
        if (entry === undefined || user === undefined || rights === undefined) {
            this.ctx.sendError(res, ApiErrorCode.SetListNotFound, 404);

            return;
        }

        const sharedGroups = await SetListAccess.sharedGroups(this.ctx.auth, listId);
        const ownerId = await this.ctx.auth.getExplicitOwner(EntityType.SetList, listId) ?? undefined;
        const ownerName = await this.ownerName(ownerId);

        const extraGroups = body.groups === undefined ? TagFilter.empty : TagFilter.readGroups(body.groups);
        if (extraGroups === undefined) {
            this.ctx.sendError(res, ApiErrorCode.InvalidTagCombination);

            return;
        }

        const extraProblem = await TagFilter.problem(this.ctx.auth, user, extraGroups);
        if (extraProblem !== undefined) {
            this.sendFilterProblem(res, extraProblem);

            return;
        }

        const rows = await SetListEntries.read(this.ctx.auth.adapter, listId);
        const storedIds = SetListEntries.scoreIdsOf(rows);

        // The count belongs to the list itself, not to the manual filter the caller currently uses.
        const members = await SetListMembership.resolve(this.ctx.auth, user, storedIds, entry.tag.id, TagFilter.empty);
        const membership = extraGroups.length === 0
            ? members
            : await SetListMembership.resolve(this.ctx.auth, user, storedIds, entry.tag.id, extraGroups);
        const scores = await ScoreEntries.list(this.ctx.auth, user, membership.visible);
        const notes = await this.entryNotes(listId);

        const described = scores.map((score): ISetListScoreJson => {
            const extra = notes.get(score.id);

            return extra === undefined ? score : { ...score, ...extra };
        });

        const elements = rows.filter((row) => {
            return row.kind === SetListEntryKind.Element;
        }).map((row): ISetListElementJson => {
            return { id: row.id, note: row.note, icon: row.icon, durationSeconds: row.durationSeconds };
        });

        // The order names what the caller sees, elements and score rows alike, which is what an edit submits back.
        const shownScoreIds = new Set(scores.map((score) => {
            return score.id;
        }));
        const order = rows.filter((row) => {
            return row.kind === SetListEntryKind.Element
                || (row.scoreId !== undefined && shownScoreIds.has(row.scoreId));
        }).map((row): ISetListOrderEntryJson => {
            return { kind: row.kind, id: row.kind === SetListEntryKind.Element ? row.id : row.scoreId! };
        });

        const json = this.listJson(entry.row, entry.tag, rights.editable, rights.editable, sharedGroups, ownerId,
            members.visible.length, ownerName);

        this.ctx.sendJson(res, { ...json, scores: described, elements, order });
    }

    /**
     * Stores the description and the icon of one entry. They belong to the entry, not to the score, so the same score
     * may read differently in two lists. The order and the revision stay untouched.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleSaveSetListEntry(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = this.ctx.getAuthUser(req);

        if (!user) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        const body = await this.ctx.readJsonBody(req);
        const listId = PortableIds.parsePortableId(body.id);
        const scoreId = PortableIds.parsePortableId(body.scoreId);

        if (listId === undefined || scoreId === undefined) {
            this.ctx.sendError(res, ApiErrorCode.MissingParameter, 400, { name: "id and scoreId" });

            return;
        }

        const note = String(body.note ?? "").trim();
        if (NameText.codePointCount(note) > setListEntryNoteLimit) {
            this.ctx.sendError(res, ApiErrorCode.NoteTooLong, 400, { max: setListEntryNoteLimit });

            return;
        }

        // An icon the catalogue does not know is refused instead of stored, so no entry ends up without an
        // appearance after the catalogue changed.
        const icon = body.icon ?? undefined;
        if (icon !== undefined && !isSetListIconKey(icon)) {
            this.ctx.sendError(res, ApiErrorCode.UnknownIcon);

            return;
        }

        const allowed = await SetListAccess.canEdit(this.ctx.auth, user, listId);
        if (!allowed) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        const rows = await this.ctx.auth.adapter.query<{ scoreId: PortableId; }>(
            "SELECT score_id AS scoreId FROM set_list_entries WHERE set_list_id = ? AND score_id = ? AND kind = ?",
            [listId, scoreId, SetListEntryKind.Score],
        );

        if (rows.length === 0) {
            this.ctx.sendError(res, ApiErrorCode.ScoreNotInSetList, 404);

            return;
        }

        await this.ctx.auth.adapter.execute(
            "UPDATE set_list_entries SET note = ?, icon = ? WHERE set_list_id = ? AND score_id = ?",
            [note.length === 0 ? null : note, icon ?? null, listId, scoreId],
        );

        this.ctx.sendJson(res, { success: true });
    }

    /**
     * Puts a pause or an announcement into the running order, right before the entry it was dropped on. The values
     * come from the small form the drop opens, and the entry keeps them until it is deleted.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleAddSetListElement(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = this.ctx.getAuthUser(req);

        if (!user) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        const body = await this.ctx.readJsonBody(req);
        const listId = PortableIds.parsePortableId(body.id);
        const hasBefore = body.before !== undefined && body.before !== null;
        const beforeKey = hasBefore ? SetListRoutes.orderKeys([body.before])?.[0] : undefined;
        const duration = body.durationSeconds === undefined || body.durationSeconds === null
            ? undefined
            : Number(body.durationSeconds);

        if (listId === undefined
            || (hasBefore && beforeKey === undefined)
            || (duration !== undefined && (!Number.isInteger(duration) || duration < 0))) {
            this.ctx.sendError(res, ApiErrorCode.MissingParameter, 400, { name: "id, before and durationSeconds" });

            return;
        }

        const note = String(body.note ?? "").trim();
        if (NameText.codePointCount(note) > setListEntryNoteLimit) {
            this.ctx.sendError(res, ApiErrorCode.NoteTooLong, 400, { max: setListEntryNoteLimit });

            return;
        }

        const icon = body.icon ?? undefined;
        if (icon !== undefined && !isSetListIconKey(icon)) {
            this.ctx.sendError(res, ApiErrorCode.UnknownIcon);

            return;
        }

        const allowed = await SetListAccess.canEdit(this.ctx.auth, user, listId);
        const entry = allowed ? await SetListAccess.load(this.ctx.auth.adapter, listId) : undefined;
        if (!allowed || entry === undefined) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        // The caller drops the element on an entry it sees, so it names that entry by its key; the position is taken
        // from the row the key stands for.
        const rows = beforeKey === undefined ? [] : await SetListEntries.read(this.ctx.auth.adapter, listId);
        const before = rows.find((row) => {
            return SetListRoutes.keyOf(row) === beforeKey;
        });
        if (beforeKey !== undefined && before === undefined) {
            this.ctx.sendError(res, ApiErrorCode.EntryNotInSetList, 404);

            return;
        }

        let elementId: PortableId;
        try {
            elementId = await SetListEntries.insertElement(this.ctx.auth.adapter, listId, before?.id,
                note.length === 0 ? undefined : note, icon, duration);
        } catch {
            // The entry the element was dropped on is not part of this list any more.
            this.ctx.sendError(res, ApiErrorCode.EntryNotInSetList, 404);

            return;
        }

        await this.ctx.auth.adapter.execute("UPDATE set_lists SET revision = revision + 1 WHERE id = ?", [listId]);

        this.ctx.sendJson(res, { success: true, id: elementId, revision: entry.row.revision + 1 });
    }

    /**
     * Takes a pause or an announcement out of the running order again. Score rows are never removed here: their
     * membership is the list's tag on the score.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleDeleteSetListElement(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = this.ctx.getAuthUser(req);

        if (!user) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        const body = await this.ctx.readJsonBody(req);
        const listId = PortableIds.parsePortableId(body.id);
        const elementId = PortableIds.parsePortableId(body.entryId);

        if (listId === undefined || elementId === undefined) {
            this.ctx.sendError(res, ApiErrorCode.MissingParameter, 400, { name: "id and entryId" });

            return;
        }

        const allowed = await SetListAccess.canEdit(this.ctx.auth, user, listId);
        const entry = allowed ? await SetListAccess.load(this.ctx.auth.adapter, listId) : undefined;
        if (!allowed || entry === undefined) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        const removed = await SetListEntries.removeElement(this.ctx.auth.adapter, listId, elementId);
        if (!removed) {
            this.ctx.sendError(res, ApiErrorCode.SetListElementMissing, 404);

            return;
        }

        await this.ctx.auth.adapter.execute("UPDATE set_lists SET revision = revision + 1 WHERE id = ?", [listId]);

        this.ctx.sendJson(res, { success: true, revision: entry.row.revision + 1 });
    }

    /**
     * Stores the order a caller wants for the members it can read. Members it cannot read keep their places, so
     * nothing is lost when only a part of the list is visible. The revision has to be the stored one, so two people
     * cannot overwrite each other's order.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleReorderSetList(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = this.ctx.getAuthUser(req);

        if (!user) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        const body = await this.ctx.readJsonBody(req);
        const listId = PortableIds.parsePortableId(body.id);
        const revision = body.revision !== undefined ? Number(body.revision) : undefined;

        if (listId === undefined
            || revision === undefined || !Number.isInteger(revision)) {
            this.ctx.sendError(res, ApiErrorCode.MissingParameter, 400, { name: "id and revision" });

            return;
        }

        const order = SetListRoutes.orderKeys(body.order);
        if (order === undefined) {
            this.ctx.sendError(res, ApiErrorCode.MissingParameter, 400, { name: "order" });

            return;
        }

        const allowed = await SetListAccess.canEdit(this.ctx.auth, user, listId);
        const entry = allowed ? await SetListAccess.load(this.ctx.auth.adapter, listId) : undefined;
        if (!allowed || entry === undefined) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        if (entry.row.revision !== revision) {
            this.sendConflict(res, entry.row.revision);

            return;
        }

        const rows = await SetListEntries.read(this.ctx.auth.adapter, listId);
        const membership = await SetListMembership.resolve(this.ctx.auth, user, SetListEntries.scoreIdsOf(rows),
            entry.tag.id, TagFilter.empty);

        // Reordering starts without a manual filter, so the submitted order names exactly the entries the caller can
        // see: the elements of the list and the scores it may read. Anything else would silently move entries the
        // caller does not know about.
        const canonical = rows.map((row) => {
            return SetListRoutes.keyOf(row);
        });
        const visible = rows.filter((row) => {
            return row.kind === SetListEntryKind.Element
                || (row.scoreId !== undefined && membership.visible.includes(row.scoreId));
        }).map((row) => {
            return SetListRoutes.keyOf(row);
        });
        const nextOrder = SetListOrder.applyVisibleOrder(canonical, visible, order);

        if (nextOrder === undefined) {
            this.ctx.sendJson(res, {
                code: ApiErrorCode.SetListOrderMismatch,
                error: this.ctx.errorText(ApiErrorCode.SetListOrderMismatch),
                revision: entry.row.revision,
            }, 409);

            return;
        }

        const claimed = await this.ctx.auth.adapter.execute(
            "UPDATE set_lists SET revision = revision + 1 WHERE id = ? AND revision = ?", [listId, revision],
        );

        if (claimed.affectedRows === 0) {
            const current = await SetListAccess.find(this.ctx.auth.adapter, listId);
            this.sendConflict(res, current?.revision ?? revision);

            return;
        }

        const entryIds = new Map(rows.map((row) => {
            return [SetListRoutes.keyOf(row), row.id];
        }));
        await SetListEntries.storeOrder(this.ctx.auth.adapter, listId, nextOrder.map((key) => {
            return entryIds.get(key)!;
        }));

        this.ctx.sendJson(res, { success: true, revision: revision + 1 });
    }

    /**
     * Creates a set list together with its tag. Only administrators create lists. A new list and its tag are private
     * to their creator: the tag sits in no catalogue, and the name only has to be free in the creator's own namespace.
     * Sharing the list with groups is a change the running-order editor makes on a list that exists already.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleCreateSetList(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = this.ctx.getAuthUser(req);

        if (!user) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        const body = await this.ctx.readJsonBody(req);
        const name = this.storableName(res, body.name);
        if (name === undefined) {
            return;
        }

        const context = await TagAccess.contextFor(this.ctx.auth, user);
        if (!SetListRoutes.createsLists(context)) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        const clash = await this.ctx.auth.adapter.query<{ id: PortableId; }>(
            "SELECT id FROM tags WHERE name = ? AND name_user_scope = ? AND name_group_scope = ''",
            [name, user.userId],
        );

        if (clash.length > 0) {
            this.ctx.sendError(res, ApiErrorCode.SetListNameTaken, 409);

            return;
        }

        const { id: listId } = await PortableIds.withGeneratedIdRetry(async (newListId) => {
            const { id: newTagId } = await PortableIds.withGeneratedIdRetry(async (generatedTagId) => {
                const colorIndex = PortableIds.toDatabaseId(generatedTagId).readUInt8(0) % TagPalette.count;
                const statements: IDbStatement[] = [
                    {
                        sql: "INSERT INTO tags (id, name, color_index, owner_user_id, name_user_scope) "
                            + "VALUES (?, ?, ?, ?, ?)",
                        params: [generatedTagId, name, colorIndex, user.userId, user.userId],
                    },
                    {
                        sql: "INSERT INTO set_lists (id, tag_id) VALUES (?, ?)",
                        params: [newListId, generatedTagId],
                    },
                    {
                        sql: "INSERT INTO permissions (entity_type, entity_id, owner_id) VALUES (?, ?, ?) "
                            + "ON DUPLICATE KEY UPDATE owner_id = VALUES(owner_id)",
                        params: [EntityType.SetList, newListId, user.userId],
                    },
                ];
                await this.ctx.auth.adapter.executeTransaction(statements);
            });

            return newTagId;
        });

        const entry = await SetListAccess.find(this.ctx.auth.adapter, listId);

        this.ctx.sendJson(res, { success: true, id: listId, revision: entry?.revision });
    }

    /**
     * Lists the groups a set list may be shared with. An administrator shares with any group, a group administrator
     * with the groups they administer, and everybody else with none - which is why the same call answers whether the
     * caller may create a list at all. The two system groups stay out: the administrators read and change every list
     * without a grant, and the World group cannot be a recipient.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleListShareGroups(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = this.ctx.getAuthUser(req);
        const context = user === undefined
            ? undefined
            : await TagAccess.contextFor(this.ctx.auth, user);

        if (user === undefined || context === undefined || (!context.isAdmin && context.adminGroupIds.length === 0)) {
            this.ctx.sendJson(res, { groups: [] });

            return;
        }

        const rows = context.isAdmin
            ? await this.ctx.auth.adapter.query<{ id: PortableId; name: string; }>(
                "SELECT id, name FROM `groups`", [])
            : await this.ctx.auth.adapter.query<{ id: PortableId; name: string; }>(
                "SELECT id, name FROM `groups` WHERE admin_id = ?", [user.userId]);

        const groups = rows.filter((row) => {
            return row.name !== Auth.adminGroupName && row.name !== Auth.worldGroupName;
        }).map((row) => {
            return { id: row.id, name: row.name };
        }).sort((left, right) => {
            return NameText.compare(left.name, right.name);
        });

        this.ctx.sendJson(res, { groups });
    }

    /**
     * Renames a set list, which renames its tag. The revision the caller edited has to be the stored one, so two
     * people cannot overwrite each other's change.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleUpdateSetList(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = this.ctx.getAuthUser(req);

        if (!user) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        const body = await this.ctx.readJsonBody(req);
        const listId = PortableIds.parsePortableId(body.id);
        const revision = body.revision !== undefined ? Number(body.revision) : undefined;

        if (listId === undefined
            || revision === undefined || !Number.isInteger(revision)) {
            this.ctx.sendError(res, ApiErrorCode.MissingParameter, 400, { name: "id and revision" });

            return;
        }

        const allowed = await SetListAccess.canEdit(this.ctx.auth, user, listId);
        const entry = allowed ? await SetListAccess.load(this.ctx.auth.adapter, listId) : undefined;
        if (!allowed || entry === undefined) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        if (entry.row.revision !== revision) {
            this.sendConflict(res, entry.row.revision);

            return;
        }

        const name = this.storableName(res, body.name);
        if (name === undefined) {
            return;
        }

        const duplicate = await this.ctx.auth.adapter.query<{ id: PortableId; }>(
            "SELECT id FROM tags WHERE name = ? AND name_user_scope = IFNULL(?, '') "
            + "AND name_group_scope = IFNULL(?, '') AND id != ?",
            [name, entry.tag.ownerUserId, entry.tag.ownerGroupId, entry.tag.id],
        );

        if (duplicate.length > 0) {
            this.ctx.sendError(res, ApiErrorCode.SetListNameTaken, 409);

            return;
        }

        // A group the list is shared with must not end up with two lists of this name either.
        const groups = (await SetListAccess.sharedGroups(this.ctx.auth, listId)).map((grant) => {
            return grant.groupId;
        });
        const conflicting = await SetListAccess.sharedNameConflict(this.ctx.auth.adapter, name, groups, listId);
        if (conflicting !== undefined) {
            this.ctx.sendError(res, ApiErrorCode.GroupSetListNameTaken, 409, { group: conflicting });

            return;
        }

        const claimed = await this.ctx.auth.adapter.execute(
            "UPDATE set_lists SET revision = revision + 1 WHERE id = ? AND revision = ?", [listId, revision],
        );

        if (claimed.affectedRows === 0) {
            const current = await SetListAccess.find(this.ctx.auth.adapter, listId);
            this.sendConflict(res, current?.revision ?? revision);

            return;
        }

        await this.ctx.auth.adapter.execute("UPDATE tags SET name = ? WHERE id = ?", [name, entry.tag.id]);

        this.ctx.sendJson(res, { success: true, revision: revision + 1 });
    }

    /**
     * Deletes a set list by deleting its tag: the catalog loses the tag, the scores lose the assignment and the list
     * with its order and sharing goes with it.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleDeleteSetList(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = this.ctx.getAuthUser(req);
        const body = await this.ctx.readJsonBody(req);
        const listId = PortableIds.parsePortableId(body.id);

        if (listId === undefined) {
            this.ctx.sendError(res, ApiErrorCode.MissingParameter, 400, { name: "id" });

            return;
        }

        const allowed = await SetListAccess.canEdit(this.ctx.auth, user, listId);
        const entry = allowed ? await SetListAccess.load(this.ctx.auth.adapter, listId) : undefined;
        if (!allowed || entry === undefined) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        const statements: IDbStatement[] = [
            { sql: "DELETE FROM tags WHERE id = ?", params: [entry.tag.id] },
            {
                sql: "DELETE FROM permissions WHERE entity_type = ? AND entity_id = ?",
                params: [EntityType.SetList, listId],
            },
            {
                sql: "DELETE FROM entity_groups WHERE entity_type = ? AND entity_id = ?",
                params: [EntityType.SetList, listId],
            },
        ];

        await this.ctx.auth.adapter.executeTransaction(statements);

        this.ctx.sendJson(res, { success: true });
    }

    /**
     * @param context The rules of the caller.
     *
     * @returns Whether the caller may create a set list at all: only an administrator of the installation or of a
     * group does.
     */
    private static createsLists(context: ITagAccessContext): boolean {
        return context.isSignedIn && (context.isAdmin || context.adminGroupIds.length > 0);
    }

    /**
     * @param row One entry of a running order.
     *
     * @returns Its key: the score it shows, or the element it is. Keys survive the id spaces, so a caller submits the
     * order it read instead of internal row ids.
     */
    private static keyOf(row: ISetListEntryRow): string {
        return row.kind === SetListEntryKind.Element ? `element:${row.id}` : `score:${row.scoreId ?? ""}`;
    }

    /**
     * @param value The `order` field of the request body.
     *
     * @returns The keys it names, or undefined when it is not a list of distinct known entry kinds with positive ids.
     */
    private static orderKeys(value: unknown): string[] | undefined {
        if (!Array.isArray(value)) {
            return undefined;
        }

        const keys: string[] = [];
        for (const entry of value) {
            if (entry === null || typeof entry !== "object") {
                return undefined;
            }

            const kind = (entry as { kind?: unknown; }).kind;
            const id = PortableIds.parsePortableId((entry as { id?: unknown; }).id);
            if ((kind !== SetListEntryKind.Score && kind !== SetListEntryKind.Element)
                || id === undefined) {
                return undefined;
            }

            keys.push(`${kind}:${id}`);
        }

        return new Set(keys).size === keys.length ? keys : undefined;
    }

    /**
     * @param user The authenticated caller, or undefined for a visitor.
     *
     * @returns How many scores the caller may read, which is the count of the All Scores pill.
     */
    private async readableScoreCount(user: ITokenPayload | undefined): Promise<number> {
        const rows = await this.ctx.auth.adapter.query<{ id: PortableId; }>("SELECT id FROM scores", []);
        const summaries = await this.ctx.auth.getPermissionSummaries(user, EntityType.Score, rows.map((row) => {
            return row.id;
        }));

        return rows.filter((row) => {
            return summaries.get(row.id)?.canRead === true;
        }).length;
    }

    /**
     * @returns The owner of every set list that has one, keyed by list id, with the name the dialog shows.
     */
    private async ownerRows(): Promise<Map<PortableId, { ownerId: PortableId; ownerName: string; }>> {
        const rows = await this.ctx.auth.adapter.query<{
            entityId: PortableId; ownerId: PortableId; ownerName: string;
        }>(
            "SELECT p.entity_id AS entityId, p.owner_id AS ownerId, "
            + "COALESCE(NULLIF(u.display_name, ''), u.email) AS ownerName FROM permissions p "
            + "LEFT JOIN users u ON u.id = p.owner_id WHERE p.entity_type = ? AND p.owner_id IS NOT NULL",
            [EntityType.SetList],
        );

        return new Map(rows.map((row) => {
            return [row.entityId, { ownerId: row.ownerId, ownerName: row.ownerName }] as
                [PortableId, { ownerId: PortableId; ownerName: string; }];
        }));
    }

    /**
     * @param ownerId The owner in question.
     *
     * @returns The display name of that user, or undefined when the list has no owner.
     */
    private async ownerName(ownerId: PortableId | undefined): Promise<string | undefined> {
        if (ownerId === undefined) {
            return undefined;
        }

        const rows = await this.ctx.auth.adapter.query<{ ownerName: string; }>(
            "SELECT COALESCE(NULLIF(display_name, ''), email) AS ownerName FROM users WHERE id = ?", [ownerId],
        );

        return rows.length > 0 ? rows[0].ownerName : undefined;
    }

    /**
     * @param tagIds The tags to read.
     *
     * @returns The tag rows, keyed by id.
     */
    private async tagRows(tagIds: PortableId[]): Promise<Map<PortableId, ITagRow>> {
        if (tagIds.length === 0) {
            return new Map();
        }

        const placeholders = tagIds.map(() => {
            return "?";
        }).join(", ");
        const rows = await this.ctx.auth.adapter.query<ITagRow>(
            "SELECT id, name, color_index AS colorIndex, owner_user_id AS ownerUserId, "
            + "owner_group_id AS ownerGroupId, instrument_id AS instrumentId "
            + `FROM tags WHERE id IN (${placeholders})`, tagIds,
        );

        return new Map(rows.map((row) => {
            return [row.id, row] as [PortableId, ITagRow];
        }));
    }

    /**
     * @returns The group grants of every set list, keyed by list id.
     */
    private async sharingRows(): Promise<Map<PortableId, Array<{ groupId: PortableId; writable: boolean; }>>> {
        const rows = await this.ctx.auth.adapter.query<{
            entityId: PortableId; groupId: PortableId; writable: number;
        }>(
            "SELECT entity_id AS entityId, group_id AS groupId, writable FROM entity_groups WHERE entity_type = ?",
            [EntityType.SetList],
        );

        const result = new Map<PortableId, Array<{ groupId: PortableId; writable: boolean; }>>();
        for (const row of rows) {
            const groups = result.get(row.entityId) ?? [];
            groups.push({ groupId: row.groupId, writable: Boolean(row.writable) });
            result.set(row.entityId, groups);
        }

        return result;
    }

    /**
     * @param user The authenticated caller, or undefined for a visitor.
     * @param rows Every stored list; unreadable ones produce no count.
     * @param tags The tags of those lists, keyed by tag id.
     * @param listAccess The caller's access to those lists, keyed by list id.
     *
     * @returns How many members of each list the caller may read, keyed by list id.
     */
    private async memberCounts(user: ITokenPayload | undefined, rows: ISetListRow[],
        tags: Map<PortableId, ITagRow>, listAccess: Map<PortableId, ISetListRights>): Promise<Map<PortableId, number>> {
        const readable = rows.filter((row) => {
            return tags.has(row.tagId) && listAccess.get(row.id)?.readable === true;
        });

        const counts = new Map<PortableId, number>();
        if (readable.length === 0) {
            return counts;
        }

        const tagIds = readable.map((row) => {
            return row.tagId;
        });
        const placeholders = tagIds.map(() => {
            return "?";
        }).join(", ");
        const assignments = await this.ctx.auth.adapter.query<{ tagId: PortableId; scoreId: PortableId; }>(
            `SELECT tag_id AS tagId, score_id AS scoreId FROM score_tags WHERE tag_id IN (${placeholders})`, tagIds,
        );

        const scoreIds = Array.from(new Set(assignments.map((entry) => {
            return entry.scoreId;
        })));
        const summaries = await this.ctx.auth.getPermissionSummaries(user, EntityType.Score, scoreIds);

        for (const row of readable) {
            const members = assignments.filter((entry) => {
                return entry.tagId === row.tagId && summaries.get(entry.scoreId)?.canRead === true;
            });

            counts.set(row.id, members.length);
        }

        return counts;
    }

    /**
     * @param row The stored list.
     * @param tag The tag that defines it.
     * @param editable Whether the caller may change the list.
     * @param managesAccess Whether the caller may grant the list to groups.
     * @param groups The group grants of the list.
     * @param ownerId The owner of the list, if it has one.
     * @param memberCount How many members the caller may read.
     * @param ownerName The owner's display name, if it has one.
     *
     * @returns The list as the client receives it.
     */
    private listJson(
        row: ISetListRow,
        tag: ITagRow,
        editable: boolean,
        managesAccess: boolean,
        groups: Array<{ groupId: PortableId; writable: boolean; }>,
        ownerId: PortableId | undefined,
        memberCount: number,
        ownerName?: string,
    ): ISetListJson {
        return {
            id: row.id,
            name: tag.name,
            tagId: tag.id,
            revision: row.revision,
            memberCount,
            groups,
            ownerId,
            ownerName,
            editable,
            managesAccess,
        };
    }

    /**
     * @param listId The list to read the descriptions of.
     *
     * @returns What each score row of that list carries beyond the score itself, keyed by score id. Entries without a
     * description and without an icon are left out; elements are not part of this map, since they carry their own
     * text.
     */
    private async entryNotes(listId: PortableId): Promise<Map<PortableId, { note?: string; icon?: string; }>> {
        const rows = await this.ctx.auth.adapter.query<{
            scoreId: PortableId; note: string | null; icon: string | null;
        }>(
            "SELECT score_id AS scoreId, note, icon FROM set_list_entries WHERE set_list_id = ? AND kind = ?",
            [listId, SetListEntryKind.Score],
        );

        const result = new Map<PortableId, { note?: string; icon?: string; }>();
        for (const row of rows) {
            const note = row.note ?? undefined;
            const icon = row.icon ?? undefined;
            if (note !== undefined || icon !== undefined) {
                result.set(row.scoreId, { note, icon });
            }
        }

        return result;
    }

    /**
     * @param res The response to write a rejection to.
     * @param value The `name` field of the request body.
     *
     * @returns The name as it must be stored, or undefined when the request was rejected.
     */
    private storableName(res: ServerResponse, value: unknown): string | undefined {
        const name = NameText.normalize(String(value ?? ""));

        if (name.length === 0) {
            this.ctx.sendError(res, ApiErrorCode.NameRequired);

            return undefined;
        }

        if (!NameText.isWellFormed(name)) {
            this.ctx.sendError(res, ApiErrorCode.NameInvalid);

            return undefined;
        }

        if (NameText.codePointCount(name) > SetListAccess.maxNameLength) {
            this.ctx.sendError(res, ApiErrorCode.NameTooLong, 400, { max: SetListAccess.maxNameLength });

            return undefined;
        }

        return name;
    }

    private sendFilterProblem(res: ServerResponse, problem: TagFilterProblem): void {
        let code: ApiErrorCode;
        switch (problem) {
            case TagFilterProblem.UnavailableTag: {
                code = ApiErrorCode.TagFilterUnavailable;

                break;
            }

            case TagFilterProblem.NotUsable: {
                code = ApiErrorCode.TagFilterNotUsable;

                break;
            }

            default: {
                code = ApiErrorCode.TagFilterMalformed;

                break;
            }
        }

        this.ctx.sendJson(res, { code, error: this.ctx.errorText(code), filterProblem: problem }, 409);
    }

    private sendConflict(res: ServerResponse, revision: number): void {
        this.ctx.sendJson(res, {
            code: ApiErrorCode.SetListChanged,
            error: this.ctx.errorText(ApiErrorCode.SetListChanged),
            conflict: true,
            revision,
        }, 409);
    }
}
