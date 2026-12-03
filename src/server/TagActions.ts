/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { type IncomingMessage, type ServerResponse } from "node:http";

import { NameText } from "../core/NameText.js";
import { PortableIds, type PortableId } from "../supplement/PortableIds.js";
import { TagPalette } from "../core/TagPalette.js";
import type { ITagFilterGroup } from "../core/types/tags.js";
import { AccessLevel, EntityType, type ITokenPayload } from "./Auth.js";
import { DemoScores } from "./DemoScores.js";
import { InstrumentTags } from "./InstrumentTags.js";
import { type RequestContext } from "./RequestContext.js";
import { ScoreEntries } from "./ScoreEntries.js";
import { SetListAccess, type ISetListRow } from "./SetListAccess.js";
import { SetListEntryKind } from "./SetListEntries.js";
import { TagFilter } from "./TagFilter.js";
import { TagRights, type ITagRights } from "./TagRights.js";
import { TagAccess, type ITagAccessContext, type ITagRow } from "./TagAccess.js";

/** A tag as the client receives it. */
interface ITagJson {
    id: PortableId;
    name: string;
    colorIndex: number;
    groupId?: PortableId;
    groupName?: string;

    /** The instrument the tag stands for; set for instrument tags only. */
    instrumentId?: PortableId;

    /** The set list this tag defines; absent for an ordinary metadata tag. */
    setListId?: PortableId;

    editable: boolean;
    assignable: boolean;
    usageCount: number;
}

/**
 * What reading a requested combination yields: the groups the backend can use, and the tag ids it had to leave
 * out. A filter is never widened silently, so an id the caller cannot use turns the request into an explicit
 * rejection.
 */
interface IFilterReading {
    groups: ITagFilterGroup[];

    /** Tag ids the caller cannot use, whether they are unknown or belong to a scope the caller has no access to. */
    ignoredTagIds: PortableId[];
}

/**
 * The handlers behind the tag and score-list actions. `Router` dispatches to them by `?action=`, so this class is
 * the tag counterpart of `ScoreRoutes`: it serves the tag catalogue, the assignments and the score list that a tag
 * combination matches. The rules themselves live in `TagAccess`; these handlers enforce them and build the JSON.
 */
export class TagActions {
    public constructor(private readonly ctx: RequestContext) { }

    /**
     * Lists the tags the caller can use, with everything the drawer needs to show and complete them.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleListTags(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = this.ctx.getAuthUser(req);
        const context = await TagAccess.contextFor(this.ctx.auth, user);
        const usable = await this.usableTags(context, user);

        if (usable.length === 0) {
            this.ctx.sendJson(res, { tags: [] });

            return;
        }

        const groupNames = await this.groupNames();
        const setListIds = await SetListAccess.listIdsByTag(this.ctx.auth.adapter);
        const rights = await TagRights.of(this.ctx.auth, user, usable);
        const usage = await this.usageCounts(user, usable.map((tag) => {
            return tag.id;
        }));

        const entries = usable.map((tag) => {
            return TagActions.tagJson(tag, rights.get(tag.id), groupNames, setListIds, usage.get(tag.id) ?? 0);
        }).sort((left, right) => {
            return NameText.compare(left.name, right.name);
        });

        this.ctx.sendJson(res, { tags: entries });
    }

    /**
     * Lists the owner scopes the caller may create tags in. An empty list means the caller cannot create tags.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleListTagOwnerScopes(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = this.ctx.getAuthUser(req);
        const context = await TagAccess.contextFor(this.ctx.auth, user);

        // Only an administrator creates tags, and every group may be the owner of one.
        if (!TagAccess.canCreate(context)) {
            this.ctx.sendJson(res, { scopes: [] });

            return;
        }

        const rows = await this.ctx.auth.adapter.query<{ id: PortableId; name: string; }>(
            "SELECT id, name FROM `groups`", [],
        );

        const scopes: Array<{ groupId?: PortableId; name: string; }> = [{ name: TagAccess.globalScopeName }];
        for (const row of rows) {
            scopes.push({ groupId: row.id, name: row.name });
        }

        this.ctx.sendJson(res, { scopes });
    }

    /**
     * Creates a tag. Only an administrator may, and the tag is either the installation's own (no owner) or belongs
     * to a group. A name the caller can already use returns the existing tag instead.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleCreateTag(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = this.ctx.getAuthUser(req);
        const context = await TagAccess.contextFor(this.ctx.auth, user);

        if (!TagAccess.canCreate(context)) {
            this.ctx.sendError(res, "Forbidden", 403);

            return;
        }

        const body = await this.ctx.readJsonBody(req);
        const name = this.storableName(res, body.name);
        const ownerGroupId = TagActions.optionalId(body.groupId);
        const colourIndex = TagPalette.optionalIndex(body.colorIndex);

        if (name === undefined) {
            return;
        }

        if (body.colorIndex !== undefined && colourIndex === undefined) {
            this.ctx.sendError(res, "Invalid colour index");

            return;
        }

        if (body.groupId !== undefined && body.groupId !== null && ownerGroupId === undefined) {
            this.ctx.sendError(res, "Invalid group id");

            return;
        }

        const existing = await this.usableTagNamed(user, name);
        if (existing !== undefined) {
            const setListIds = await SetListAccess.listIdsByTag(this.ctx.auth.adapter);
            const rights = await TagRights.of(this.ctx.auth, user, [existing]);
            this.ctx.sendJson(res, {
                success: true, created: false,
                tag: TagActions.tagJson(existing, rights.get(existing.id), await this.groupNames(), setListIds, 0),
            });

            return;
        }

        // The name is unique per owner, and the generated scope columns are what the unique key runs on.
        const taken = await this.ctx.auth.adapter.query<{ id: PortableId; }>(
            "SELECT id FROM tags WHERE name = ? AND name_user_scope = '' AND name_group_scope = IFNULL(?, '')",
            [name, ownerGroupId ?? ""],
        );

        if (taken.length > 0) {
            this.ctx.sendError(res, "A tag with that name already exists.", 409);

            return;
        }

        const { id: tagId } = await PortableIds.withGeneratedIdRetry(async (id) => {
            await this.ctx.auth.adapter.execute(
                "INSERT INTO tags (id, name, color_index, owner_group_id, name_group_scope) "
                + "VALUES (?, ?, ?, ?, ?)",
                [id, name, colourIndex ?? 0, ownerGroupId ?? null, ownerGroupId ?? ""],
            );
        });

        if (colourIndex === undefined) {
            await this.ctx.auth.adapter.execute("UPDATE tags SET color_index = ? WHERE id = ?",
                [TagActions.colourIndexForId(tagId), tagId]);
        }

        const created = await this.tagById(tagId);
        if (created === undefined) {
            this.ctx.sendError(res, "Tag not found", 404);

            return;
        }

        const rights = await TagRights.of(this.ctx.auth, user, [created]);
        this.ctx.sendJson(res, {
            success: true,
            created: true,
            tag: TagActions.tagJson(created, rights.get(created.id), await this.groupNames(),
                await SetListAccess.listIdsByTag(this.ctx.auth.adapter), 0),
        });
    }

    /**
     * Renames a tag or changes its colour. Reserved for the owner of the tag's scope.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleUpdateTag(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const body = await this.ctx.readJsonBody(req);
        const tagId = TagActions.optionalId(body.id);
        const tag = tagId === undefined ? undefined : await this.tagById(tagId);

        if (tagId === undefined || tag === undefined) {
            this.ctx.sendError(res, "Tag not found", 404);

            return;
        }

        const user = this.ctx.getAuthUser(req);
        const setListIds = await SetListAccess.listIdsByTag(this.ctx.auth.adapter);
        const rights = await TagRights.of(this.ctx.auth, user, [tag]);

        if (rights.get(tag.id)?.editable !== true) {
            this.ctx.sendError(res, "Forbidden", 403);

            return;
        }

        let name = tag.name;
        if (body.name !== undefined) {
            const requested = this.storableName(res, body.name);
            if (requested === undefined) {
                return;
            }

            name = requested;
        }

        const colourIndex = body.colorIndex === undefined
            ? tag.colorIndex
            : TagPalette.optionalIndex(body.colorIndex);

        if (colourIndex === undefined) {
            this.ctx.sendError(res, "Invalid colour index");

            return;
        }

        const duplicate = await this.ctx.auth.adapter.query<{ id: PortableId; }>(
            "SELECT id FROM tags WHERE name = ? AND name_user_scope = IFNULL(?, '') "
            + "AND name_group_scope = IFNULL(?, '') AND id != ?",
            [name, tag.ownerUserId, tag.ownerGroupId, tagId],
        );

        if (duplicate.length > 0) {
            this.ctx.sendError(res, "A tag with that name already exists.", 409);

            return;
        }

        const previousName = tag.name;

        await this.ctx.auth.adapter.execute("UPDATE tags SET name = ?, color_index = ? WHERE id = ?",
            [name, colourIndex, tagId]);

        // A set list carries its tag's name, so renaming the tag renames the list and is a change of the list.
        const listId = setListIds.get(tagId);
        if (listId !== undefined && name !== previousName) {
            await this.ctx.auth.adapter.execute("UPDATE set_lists SET revision = revision + 1 WHERE id = ?", [listId]);
        }

        const updated = await this.tagById(tagId);
        const updatedRights = updated === undefined
            ? undefined
            : await TagRights.of(this.ctx.auth, user, [updated]);
        const tagJson = updated === undefined
            ? undefined
            : TagActions.tagJson(updated, updatedRights?.get(updated.id), await this.groupNames(), setListIds, 0);

        this.ctx.sendJson(res, { success: true, tag: tagJson });
    }

    /**
     * Deletes a tag and, through the foreign key, all of its assignments. System tags cannot be deleted.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleDeleteTag(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const body = await this.ctx.readJsonBody(req);
        const tagId = TagActions.optionalId(body.id);
        const tag = tagId === undefined ? undefined : await this.tagById(tagId);

        if (tagId === undefined || tag === undefined) {
            this.ctx.sendError(res, "Tag not found", 404);

            return;
        }

        const user = this.ctx.getAuthUser(req);
        const rights = await TagRights.of(this.ctx.auth, user, [tag]);

        if (rights.get(tag.id)?.editable !== true) {
            this.ctx.sendError(res, "Forbidden", 403);

            return;
        }

        if (tag.instrumentId !== null) {
            this.ctx.sendError(res, "Instrument tags cannot be deleted.", 409);

            return;
        }

        const list = await SetListAccess.forTag(this.ctx.auth.adapter, tagId);
        if (list === undefined) {
            await this.ctx.auth.adapter.execute("DELETE FROM tags WHERE id = ?", [tagId]);

            this.ctx.sendJson(res, { success: true });

            return;
        }

        // Deleting a set-list tag deletes the list with it. The tag, its assignments and the list rows vanish through
        // their foreign keys; the sharing rows carry no key, so they are removed here in the same transaction.
        await this.ctx.auth.adapter.executeTransaction([
            { sql: "DELETE FROM tags WHERE id = ?", params: [tagId] },
            {
                sql: "DELETE FROM permissions WHERE entity_type = ? AND entity_id = ?",
                params: [EntityType.SetList, list.id],
            },
            {
                sql: "DELETE FROM entity_groups WHERE entity_type = ? AND entity_id = ?",
                params: [EntityType.SetList, list.id],
            },
        ]);

        this.ctx.sendJson(res, { success: true, setListId: list.id });
    }

    /**
     * Assigns a tag to a score.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleAssignTag(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const resolved = await this.resolveAssignment(req, res);

        if (resolved === undefined) {
            return;
        }

        const { tag, scoreId, list } = resolved;

        // An instrument tag follows the tracks of the score and is maintained by the backend; it is never assigned
        // by hand, even though the Admins group owns it.
        if (tag.instrumentId !== null) {
            this.ctx.sendError(res, "Instrument tags follow the tracks of a score and cannot be assigned.", 400);

            return;
        }

        if (DemoScores.isDemoTag(tag.id)) {
            if (await this.refuseDemoChange(req, res, scoreId)) {
                return;
            }

            await DemoScores.publish(this.ctx.auth, scoreId);
            this.ctx.sendJson(res, { success: true });

            return;
        }

        if (list === undefined) {
            await this.ctx.auth.adapter.execute("INSERT IGNORE INTO score_tags (score_id, tag_id) VALUES (?, ?)",
                [scoreId, tag.id]);

            this.ctx.sendJson(res, { success: true });

            return;
        }

        await this.assignSetListMember(list.id, scoreId, tag.id);

        this.ctx.sendJson(res, { success: true, setListId: list.id });
    }

    /**
     * Removes a tag from a score. An instrument tag whose instrument the score still uses stays.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleUnassignTag(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const resolved = await this.resolveAssignment(req, res);

        if (resolved === undefined) {
            return;
        }

        const { tag, scoreId, list } = resolved;

        if (tag.instrumentId !== null
            && await InstrumentTags.isInUse(this.ctx.auth.adapter, scoreId, tag.id)) {
            this.ctx.sendError(res, `The score still uses the instrument of "${tag.name}".`, 409);

            return;
        }

        if (DemoScores.isDemoTag(tag.id)) {
            if (await this.refuseDemoChange(req, res, scoreId)) {
                return;
            }

            await DemoScores.withdraw(this.ctx.auth, scoreId);
            this.ctx.sendJson(res, { success: true });

            return;
        }

        if (list === undefined) {
            await this.ctx.auth.adapter.execute("DELETE FROM score_tags WHERE score_id = ? AND tag_id = ?",
                [scoreId, tag.id]);

            this.ctx.sendJson(res, { success: true });

            return;
        }

        await this.unassignSetListMember(list.id, scoreId, tag.id);

        this.ctx.sendJson(res, { success: true, setListId: list.id });
    }

    /**
     * Lists the scores a tag combination matches. Every group is an AND of its tags and its title text, the groups
     * are OR-ed, and an empty combination returns every readable score.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleListScores(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const body = await this.ctx.readJsonBody(req);
        const reading = await this.effectiveFilterGroups(req, body.groups);

        if (reading === undefined) {
            this.ctx.sendError(res, "Invalid tag combination");

            return;
        }

        // A tag the caller cannot use would narrow the request. Answering with the scores that remain would show a
        // wider list than asked for, so the request is rejected instead.
        if (reading.ignoredTagIds.length > 0) {
            this.ctx.sendJson(res, {
                error: "The filter names tags that are not available.",
                ignoredTagIds: reading.ignoredTagIds,
            }, 409);

            return;
        }

        const user = this.ctx.getAuthUser(req);
        const scores = await this.readableScores(user, reading.groups);
        const entries = await ScoreEntries.list(this.ctx.auth, user, scores.map((score) => {
            return score.id;
        }));

        this.ctx.sendJson(res, { scores: entries });
    }

    /**
     * @param tag The tag to describe.
     * @param rights What the caller may do with it, or undefined when the caller has no rights on it.
     * @param groupNames The group names, keyed by id.
     * @param setListIds The list id of every set-list tag, keyed by tag id.
     * @param usageCount How many readable scores carry the tag.
     *
     * @returns The tag as the client expects it.
     */
    private static tagJson(tag: ITagRow, rights: ITagRights | undefined,
        groupNames: Map<PortableId, string>, setListIds: Map<PortableId, PortableId>,
        usageCount: number): ITagJson {
        const groupId = tag.ownerGroupId ?? undefined;
        const editable = rights?.editable === true;

        return {
            id: tag.id,
            name: tag.name,
            colorIndex: tag.colorIndex,
            groupId,
            groupName: groupId === undefined ? undefined : groupNames.get(groupId),
            instrumentId: tag.instrumentId ?? undefined,
            setListId: setListIds.get(tag.id),
            editable,
            assignable: editable,
            usageCount,
        };
    }

    /**
     * @param value A request field that names an id.
     *
     * @returns The id, or undefined when the field is missing or not a positive integer.
     */
    private static optionalId(value: unknown): PortableId | undefined {
        if (value === undefined || value === null || value === "") {
            return undefined;
        }

        return PortableIds.parsePortableId(value);
    }

    /**
     * @param tagId The id of a tag that was just created.
     *
     * @returns The palette colour a new tag gets when the caller named none. Consecutive ids land on different
     * colours, so the tags of one owner stay tellable apart.
     */
    private static colourIndexForId(tagId: PortableId): number {
        return PortableIds.toDatabaseId(tagId).readUInt8(0) % TagPalette.count;
    }

    /**
     * Reads a tag name from a request and checks every rule a stored name has to meet. Writes the error response
     * itself when a rule does not hold.
     *
     * @param res The response to write a rejection to.
     * @param value The `name` field of the request body.
     *
     * @returns The name as it must be stored, or undefined when the request was rejected.
     */
    private storableName(res: ServerResponse, value: unknown): string | undefined {
        const name = NameText.normalize(String(value ?? ""));

        if (name.length === 0) {
            this.ctx.sendError(res, "Name required");

            return undefined;
        }

        if (!NameText.isWellFormed(name)) {
            this.ctx.sendError(res, "A tag name must be valid Unicode.");

            return undefined;
        }

        if (NameText.codePointCount(name) > TagAccess.maxNameLength) {
            this.ctx.sendError(res, `A tag name may hold at most ${TagAccess.maxNameLength} characters.`);

            return undefined;
        }

        return name;
    }

    /**
     * Reads the score and the tag of an assign request and checks every rule that guards the change. Writes the
     * error response itself when a rule does not hold.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     *
     * @returns The score id, the tag and the set list that tag defines, or undefined when the response is already
     * written.
     */
    private async resolveAssignment(req: IncomingMessage, res: ServerResponse): Promise<{
        scoreId: PortableId; tag: ITagRow; list?: ISetListRow;
    } | undefined> {
        const user = this.ctx.getAuthUser(req);

        if (!user) {
            this.ctx.sendError(res, "Authentication required.", 401);

            return undefined;
        }

        const body = await this.ctx.readJsonBody(req);
        const scoreId = TagActions.optionalId(body.scoreId);
        const tagId = TagActions.optionalId(body.tagId);

        if (scoreId === undefined || tagId === undefined) {
            this.ctx.sendError(res, "scoreId and tagId required");

            return undefined;
        }

        const tag = await this.tagById(tagId);

        if (tag === undefined) {
            this.ctx.sendError(res, "Tag not found", 404);

            return undefined;
        }

        // Both answers come from one place: a set-list tag follows its list, every other tag its own rules.
        const rights = (await TagRights.of(this.ctx.auth, user, [tag])).get(tag.id);

        if (rights?.readable !== true) {
            this.ctx.sendError(res, "Tag not found", 404);

            return undefined;
        }

        const scores = await this.ctx.auth.adapter.query<{ id: PortableId; }>(
            "SELECT id FROM scores WHERE id = ?", [scoreId],
        );

        // A score the caller cannot read answers like an unknown one, so tagging never touches invisible content.
        const readable = await this.ctx.auth.checkPermission(user, EntityType.Score, scoreId, AccessLevel.Read);

        if (scores.length === 0 || !readable) {
            this.ctx.sendError(res, "Score not found", 404);

            return undefined;
        }

        // A tag is its own entity: changing it on a score follows the tag, not the score.
        if (!rights.editable) {
            this.ctx.sendError(res, "Forbidden", 403);

            return undefined;
        }

        const list = await SetListAccess.forTag(this.ctx.auth.adapter, tag.id);

        return { scoreId, tag, list };
    }

    /**
     * The `Demo` tag changes who may read a score, so changing it needs the right to change the score's permissions,
     * on top of the right to edit the tag.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write a refusal to.
     * @param scoreId The score whose `Demo` tag changes.
     *
     * @returns Whether the change was refused and the response is already written.
     */
    private async refuseDemoChange(req: IncomingMessage, res: ServerResponse, scoreId: PortableId): Promise<boolean> {
        const user = this.ctx.getAuthUser(req);

        if (user !== undefined && await DemoScores.mayPublish(this.ctx.auth, user, scoreId)) {
            return false;
        }

        this.ctx.sendError(res, "Only the owner of the score or an administrator can change its Demo tag.", 403);

        return true;
    }

    /**
     * Reads the filter of a request and reports the tag ids it names that the caller cannot use.
     *
     * @param req The incoming HTTP request.
     * @param rawGroups The `groups` value of the request body.
     *
     * @returns The effective groups, or undefined when the request is not a valid combination.
     */
    private async effectiveFilterGroups(req: IncomingMessage,
        rawGroups: unknown): Promise<IFilterReading | undefined> {
        if (rawGroups === undefined) {
            return { groups: [], ignoredTagIds: [] };
        }

        const groups = TagFilter.readGroups(rawGroups);
        if (groups === undefined) {
            return undefined;
        }

        const user = this.ctx.getAuthUser(req);
        const context = await TagAccess.contextFor(this.ctx.auth, user);
        const usableIds = new Set((await this.usableTags(context, user)).map((tag) => {
            return tag.id;
        }));

        const ignoredTagIds = TagFilter.tagIds(groups).filter((tagId) => {
            return !usableIds.has(tagId);
        });

        return { groups, ignoredTagIds };
    }

    /**
     * @param user The authenticated caller, or undefined for a visitor.
     * @param groups The effective AND groups of a combination; empty for every readable score.
     *
     * @returns The readable scores the combination matches, ordered by name.
     */
    private async readableScores(user: ITokenPayload | undefined,
        groups: readonly ITagFilterGroup[]): Promise<Array<{ id: PortableId; name: string; }>> {
        const condition = TagFilter.scoreCondition(groups);
        const where = condition.sql.length === 0 ? "" : ` WHERE ${condition.sql}`;
        const rows = await this.ctx.auth.adapter.query<{ id: PortableId; name: string; }>(
            `SELECT s.id, s.name FROM scores s${where}`, condition.params,
        );

        const summaries = await this.ctx.auth.getPermissionSummaries(user, EntityType.Score, rows.map((row) => {
            return row.id;
        }));

        return rows.filter((row) => {
            return summaries.get(row.id)?.canRead ?? false;
        }).sort((left, right) => {
            return NameText.compare(left.name, right.name);
        });
    }

    /**
     * @param user The authenticated caller, or undefined for a visitor.
     * @param tagIds The tags to count.
     *
     * @returns How many scores the caller can read carry each tag.
     */
    private async usageCounts(user: ITokenPayload | undefined,
        tagIds: PortableId[]): Promise<Map<PortableId, number>> {
        const counts = new Map<PortableId, number>();

        if (tagIds.length === 0) {
            return counts;
        }

        const readable = new Set((await this.readableScores(user, [])).map((score) => {
            return score.id;
        }));

        const placeholders = tagIds.map(() => {
            return "?";
        }).join(", ");
        const rows = await this.ctx.auth.adapter.query<{ tagId: PortableId; scoreId: PortableId; }>(
            `SELECT tag_id AS tagId, score_id AS scoreId FROM score_tags WHERE tag_id IN (${placeholders})`,
            tagIds,
        );

        for (const row of rows) {
            if (!readable.has(row.scoreId)) {
                continue;
            }

            counts.set(row.tagId, (counts.get(row.tagId) ?? 0) + 1);
        }

        return counts;
    }

    /**
     * Adds a score to a set list: the tag assignment and the appended place are stored together, so the list never
     * holds a member without a position. A score that already carries the tag keeps its place.
     *
     * @param listId The list of the assigned tag.
     * @param scoreId The score that receives the tag.
     * @param tagId The set-list tag.
     */
    private async assignSetListMember(listId: PortableId, scoreId: PortableId, tagId: PortableId): Promise<void> {
        const assigned = await this.ctx.auth.adapter.query<{ scoreId: PortableId; }>(
            "SELECT score_id AS scoreId FROM score_tags WHERE score_id = ? AND tag_id = ?", [scoreId, tagId],
        );

        if (assigned.length > 0) {
            return;
        }

        // A newly tagged score is appended; the position is read before the transaction so the insert stays a
        // single statement. A tie can only come from two simultaneous assignments and is broken by the score id.
        const rows = await this.ctx.auth.adapter.query<{ position: number; }>(
            "SELECT COALESCE(MAX(position), 0) + 1 AS position FROM set_list_entries WHERE set_list_id = ?",
            [listId],
        );
        const position = rows[0]?.position ?? 1;

        await this.ctx.auth.adapter.executeTransaction([
            { sql: "INSERT IGNORE INTO score_tags (score_id, tag_id) VALUES (?, ?)", params: [scoreId, tagId] },
            {
                sql:                 "INSERT IGNORE INTO set_list_entries (id, set_list_id, kind, score_id, position) "
                    + "VALUES (?, ?, ?, ?, ?)",
                params: [PortableIds.createPortableId(), listId, SetListEntryKind.Score, scoreId, position],
            },
            { sql: "UPDATE set_lists SET revision = revision + 1 WHERE id = ?", params: [listId] },
        ]);
    }

    /**
     * Removes a score from a set list: the tag assignment and the place go together, so a score that is tagged
     * again later starts at the end.
     *
     * @param listId The list of the removed tag.
     * @param scoreId The score that loses the tag.
     * @param tagId The set-list tag.
     */
    private async unassignSetListMember(listId: PortableId, scoreId: PortableId, tagId: PortableId): Promise<void> {
        const assigned = await this.ctx.auth.adapter.query<{ scoreId: PortableId; }>(
            "SELECT score_id AS scoreId FROM score_tags WHERE score_id = ? AND tag_id = ?", [scoreId, tagId],
        );

        if (assigned.length === 0) {
            return;
        }

        await this.ctx.auth.adapter.executeTransaction([
            {
                sql: "DELETE FROM score_tags WHERE score_id = ? AND tag_id = ?", params: [scoreId, tagId],
            },
            {
                sql: "DELETE FROM set_list_entries WHERE set_list_id = ? AND score_id = ?",
                params: [listId, scoreId],
            },
            { sql: "UPDATE set_lists SET revision = revision + 1 WHERE id = ?", params: [listId] },
        ]);
    }

    /**
     * @param context The rules of the caller.
     * @param user The caller the list rules are read for, which decide about the set-list tags.
     *
     * @returns The tags the caller can use.
     */
    private async usableTags(context: ITagAccessContext,
        user: ITokenPayload | undefined): Promise<ITagRow[]> {
        if (!context.isSignedIn) {
            return [];
        }

        const tags = await this.ctx.auth.adapter.query<ITagRow>(
            "SELECT id, name, color_index AS colorIndex, owner_user_id AS ownerUserId, "
            + "owner_group_id AS ownerGroupId, instrument_id AS instrumentId FROM tags", [],
        );

        return TagRights.readable(this.ctx.auth, user, tags);
    }

    /**
     * @param user The authenticated caller, or undefined for a visitor.
     * @param name The name to look for.
     *
     * @returns The tag with that name the caller can use, if there is one. The name is compared by the column
     * collation, which ignores case.
     */
    private async usableTagNamed(user: ITokenPayload | undefined, name: string): Promise<ITagRow | undefined> {
        const rows = await this.ctx.auth.adapter.query<ITagRow>(
            "SELECT id, name, color_index AS colorIndex, owner_user_id AS ownerUserId, "
            + "owner_group_id AS ownerGroupId, instrument_id AS instrumentId FROM tags WHERE name = ?", [name],
        );

        // A set-list tag is never adopted as an ordinary one, so a list never enters the catalogue by its name.
        const listIds = await SetListAccess.listIdsByTag(this.ctx.auth.adapter);
        const catalogue = rows.filter((tag) => {
            return !listIds.has(tag.id);
        });

        return (await TagRights.readable(this.ctx.auth, user, catalogue))[0];
    }

    /**
     * @param tagId The tag to read.
     *
     * @returns The tag, or undefined when there is none with that id.
     */
    private async tagById(tagId: PortableId): Promise<ITagRow | undefined> {
        const rows = await this.ctx.auth.adapter.query<ITagRow>(
            "SELECT id, name, color_index AS colorIndex, owner_user_id AS ownerUserId, "
            + "owner_group_id AS ownerGroupId, instrument_id AS instrumentId FROM tags WHERE id = ?", [tagId],
        );

        return rows.length > 0 ? rows[0] : undefined;
    }

    /**
     * @returns The names of all groups, keyed by id, for the owner caption of a tag.
     */
    private async groupNames(): Promise<Map<PortableId, string>> {
        const rows = await this.ctx.auth.adapter.query<{ id: PortableId; name: string; }>(
            "SELECT id, name FROM `groups`",
        );

        return new Map(rows.map((row) => {
            return [row.id, row.name] as [PortableId, string];
        }));
    }
}
