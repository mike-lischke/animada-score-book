/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { type IncomingMessage, type ServerResponse } from "node:http";

import { NameText } from "../core/NameText.js";
import { ApiErrorCode } from "../core/types/api.js";
import { PortableIds, type PortableId } from "../supplement/PortableIds.js";
import { TagPalette } from "../core/TagPalette.js";
import type { ITagFilterGroup, ITagOwnerScope } from "../core/types/tags.js";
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

    /** Whether the tag belongs to a single account, which is the case for the tag that defines a set list. */
    userOwned: boolean;

    /** The name of the account the tag belongs to; absent for every tag no user owns. */
    ownerName?: string;

    /** The instrument the tag stands for; set for instrument tags only. */
    instrumentId?: PortableId;

    /** The set list this tag defines; absent for an ordinary metadata tag. */
    setListId?: PortableId;

    /** The groups the tag is shared with; present for a tag the caller may manage. */
    sharedGroupIds?: PortableId[];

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
        const userNames = await this.userNames(usable);
        const setListIds = await SetListAccess.listIdsByTag(this.ctx.auth.adapter);
        const rights = await TagRights.of(this.ctx.auth, user, usable);
        const usage = await this.usageCounts(user, usable.map((tag) => {
            return tag.id;
        }));
        const shares = await this.audiences(usable, setListIds);

        const entries = usable.map((tag) => {
            return TagActions.tagJson(tag, rights.get(tag.id), groupNames, userNames, setListIds, shares,
                usage.get(tag.id) ?? 0);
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
        if (!TagAccess.canCreate(context) || context.userId === undefined) {
            this.ctx.sendJson(res, { scopes: [] });

            return;
        }

        const rows = await this.ctx.auth.adapter.query<{ id: PortableId; name: string; }>(
            "SELECT id, name FROM `groups`", [],
        );

        // The account itself comes first, because that is where a new tag starts.
        const scopes: ITagOwnerScope[] = [{ userId: context.userId, name: TagAccess.privateScopeName }];
        for (const row of rows) {
            scopes.push({ groupId: row.id, name: row.name });
        }

        this.ctx.sendJson(res, { scopes });
    }

    /**
     * Creates a tag. Only an administrator may, and the tag belongs to the caller's own account unless the request
     * moves it to the installation's vocabulary or to a group. The request may name the groups the tag is shared
     * with, which may use it read-only. A name the caller can already use returns the existing tag instead.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleCreateTag(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = this.ctx.getAuthUser(req);
        const context = await TagAccess.contextFor(this.ctx.auth, user);

        if (!TagAccess.canCreate(context)) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        const body = await this.ctx.readJsonBody(req);
        const name = this.storableName(res, body.name);

        // A new tag starts with the account that creates it, until the request names another owner.
        const requestedOwner = body.owner === undefined ? { userId: context.userId } : body.owner;
        const owner = await this.storableOwnerValue(res, context, requestedOwner);
        const colourIndex = TagPalette.optionalIndex(body.colorIndex);

        if (name === undefined || owner === undefined) {
            return;
        }

        if (body.colorIndex !== undefined && colourIndex === undefined) {
            this.ctx.sendError(res, ApiErrorCode.InvalidColour);

            return;
        }

        const ownerUserId = owner.userId ?? null;
        const ownerGroupId = owner.groupId ?? null;
        const sharedGroupIds = body.sharedGroupIds === undefined
            ? []
            : await this.storableShares(res, body.sharedGroupIds, ownerGroupId);

        if (sharedGroupIds === undefined) {
            return;
        }

        const existing = await this.usableTagNamed(user, name);
        if (existing !== undefined) {
            const setListIds = await SetListAccess.listIdsByTag(this.ctx.auth.adapter);
            const rights = await TagRights.of(this.ctx.auth, user, [existing]);
            const shares = await this.audiences([existing], setListIds);
            this.ctx.sendJson(res, {
                success: true, created: false,
                tag: TagActions.tagJson(existing, rights.get(existing.id), await this.groupNames(),
                    await this.userNames([existing]), setListIds, shares, 0),
            });

            return;
        }

        // The name is unique per owner, and the generated scope columns are what the unique key runs on.
        const taken = await this.ctx.auth.adapter.query<{ id: PortableId; }>(
            "SELECT id FROM tags WHERE name = ? AND name_user_scope = IFNULL(?, '') "
            + "AND name_group_scope = IFNULL(?, '')",
            [name, ownerUserId, ownerGroupId],
        );

        if (taken.length > 0) {
            this.ctx.sendError(res, ApiErrorCode.TagNameTaken, 409);

            return;
        }

        const { id: tagId } = await PortableIds.withGeneratedIdRetry(async (id) => {
            await this.ctx.auth.adapter.execute(
                "INSERT INTO tags (id, name, color_index, owner_user_id, owner_group_id, name_user_scope, "
                + "name_group_scope) VALUES (?, ?, ?, ?, ?, ?, ?)",
                [id, name, colourIndex ?? 0, ownerUserId, ownerGroupId, ownerUserId ?? "", ownerGroupId ?? ""],
            );
        });

        if (colourIndex === undefined) {
            await this.ctx.auth.adapter.execute("UPDATE tags SET color_index = ? WHERE id = ?",
                [TagActions.colourIndexForId(tagId), tagId]);
        }

        await this.writeShares(tagId, sharedGroupIds);

        const created = await this.tagById(tagId);
        if (created === undefined) {
            this.ctx.sendError(res, ApiErrorCode.TagNotFound, 404);

            return;
        }

        const rights = await TagRights.of(this.ctx.auth, user, [created]);
        const listIds = await SetListAccess.listIdsByTag(this.ctx.auth.adapter);
        this.ctx.sendJson(res, {
            success: true,
            created: true,
            tag: TagActions.tagJson(created, rights.get(created.id), await this.groupNames(),
                await this.userNames([created]), listIds, await this.audiences([created], listIds), 0),
        });
    }

    /**
     * Renames a tag, changes its colour, replaces the groups it is shared with or moves it to another owner.
     * Reserved for the owner of the tag's scope; moving a tag is reserved for an administrator.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleUpdateTag(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const body = await this.ctx.readJsonBody(req);
        const tagId = TagActions.optionalId(body.id);
        const tag = tagId === undefined ? undefined : await this.tagById(tagId);

        if (tagId === undefined || tag === undefined) {
            this.ctx.sendError(res, ApiErrorCode.TagNotFound, 404);

            return;
        }

        const user = this.ctx.getAuthUser(req);
        const context = await TagAccess.contextFor(this.ctx.auth, user);
        const setListIds = await SetListAccess.listIdsByTag(this.ctx.auth.adapter);
        const rights = await TagRights.of(this.ctx.auth, user, [tag]);

        if (rights.get(tag.id)?.editable !== true) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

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
            this.ctx.sendError(res, ApiErrorCode.InvalidColour);

            return;
        }

        const listId = setListIds.get(tagId);
        let ownerUserId = tag.ownerUserId;
        let ownerGroupId = tag.ownerGroupId;

        if (body.owner !== undefined) {
            const owner = await this.storableOwner(res, context, tag, listId, body.owner);

            if (owner === undefined) {
                return;
            }

            ownerUserId = owner.userId ?? null;
            ownerGroupId = owner.groupId ?? null;
        }

        const duplicate = await this.ctx.auth.adapter.query<{ id: PortableId; }>(
            "SELECT id FROM tags WHERE name = ? AND name_user_scope = IFNULL(?, '') "
            + "AND name_group_scope = IFNULL(?, '') AND id != ?",
            [name, ownerUserId, ownerGroupId, tagId],
        );

        if (duplicate.length > 0) {
            this.ctx.sendError(res, ApiErrorCode.TagNameTaken, 409);

            return;
        }

        let sharedGroupIds: PortableId[] | undefined;
        if (body.sharedGroupIds !== undefined) {
            // A set-list tag carries the audience of its list, so the requested groups are the list's grants.
            sharedGroupIds = await this.storableShares(res, body.sharedGroupIds,
                listId === undefined ? ownerGroupId : null);

            if (sharedGroupIds === undefined) {
                return;
            }

            if (listId !== undefined && !await this.storableListAudience(res, listId, name, sharedGroupIds)) {
                return;
            }
        }

        const previousName = tag.name;
        const ownerChanged = ownerUserId !== tag.ownerUserId || ownerGroupId !== tag.ownerGroupId;

        if (ownerChanged) {
            await this.ctx.auth.adapter.execute(
                "UPDATE tags SET name = ?, color_index = ?, owner_user_id = ?, owner_group_id = ?, "
                + "name_user_scope = ?, name_group_scope = ? WHERE id = ?",
                [name, colourIndex, ownerUserId, ownerGroupId, ownerUserId ?? "", ownerGroupId ?? "", tagId],
            );
        } else {
            await this.ctx.auth.adapter.execute("UPDATE tags SET name = ?, color_index = ? WHERE id = ?",
                [name, colourIndex, tagId]);
        }

        if (sharedGroupIds !== undefined) {
            if (listId === undefined) {
                await this.writeShares(tagId, sharedGroupIds);
            } else {
                await this.writeListShares(listId, sharedGroupIds);
            }
        }

        // A set list carries its tag's name, so renaming the tag renames the list and is a change of the list.
        if (listId !== undefined && name !== previousName) {
            await this.ctx.auth.adapter.execute("UPDATE set_lists SET revision = revision + 1 WHERE id = ?", [listId]);
        }

        const updated = await this.tagById(tagId);
        const updatedRights = updated === undefined
            ? undefined
            : await TagRights.of(this.ctx.auth, user, [updated]);
        const shares = await this.audiences(updated === undefined ? [] : [updated], setListIds);
        const tagJson = updated === undefined
            ? undefined
            : TagActions.tagJson(updated, updatedRights?.get(updated.id), await this.groupNames(),
                await this.userNames([updated]), setListIds, shares, 0);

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
            this.ctx.sendError(res, ApiErrorCode.TagNotFound, 404);

            return;
        }

        const user = this.ctx.getAuthUser(req);
        const rights = await TagRights.of(this.ctx.auth, user, [tag]);

        if (rights.get(tag.id)?.editable !== true) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        if (tag.instrumentId !== null) {
            this.ctx.sendError(res, ApiErrorCode.InstrumentTagNotDeletable, 409);

            return;
        }

        const list = await SetListAccess.forTag(this.ctx.auth.adapter, tagId);

        // The tag, its assignments and - for a set list - the list rows vanish through their foreign keys. The sharing
        // rows carry no key, so they are removed here in the same transaction, together with the tag's own grants.
        const statements = [
            {
                sql: "DELETE FROM entity_groups WHERE entity_type = ? AND entity_id = ?",
                params: [EntityType.Tag, tagId],
            },
            {
                sql: "DELETE FROM permissions WHERE entity_type = ? AND entity_id = ?",
                params: [EntityType.Tag, tagId],
            },
        ];

        if (list !== undefined) {
            statements.push(
                {
                    sql: "DELETE FROM permissions WHERE entity_type = ? AND entity_id = ?",
                    params: [EntityType.SetList, list.id],
                },
                {
                    sql: "DELETE FROM entity_groups WHERE entity_type = ? AND entity_id = ?",
                    params: [EntityType.SetList, list.id],
                },
            );
        }

        statements.push({ sql: "DELETE FROM tags WHERE id = ?", params: [tagId] });

        await this.ctx.auth.adapter.executeTransaction(statements);

        this.ctx.sendJson(res, list === undefined ? { success: true } : { success: true, setListId: list.id });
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
            this.ctx.sendError(res, ApiErrorCode.InstrumentTagNotAssignable, 400);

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
            this.ctx.sendError(res, ApiErrorCode.TagInUse, 409, { tag: tag.name });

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
            this.ctx.sendError(res, ApiErrorCode.InvalidTagCombination);

            return;
        }

        // A tag the caller cannot use would narrow the request. Answering with the scores that remain would show a
        // wider list than asked for, so the request is rejected instead.
        if (reading.ignoredTagIds.length > 0) {
            this.ctx.sendJson(res, {
                code: ApiErrorCode.TagFilterUnavailable,
                error: this.ctx.errorText(ApiErrorCode.TagFilterUnavailable),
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
     * @param userNames The names of the accounts that own tags, keyed by user id.
     * @param setListIds The list id of every set-list tag, keyed by tag id.
     * @param shares The groups each tag is shared with, keyed by tag id.
     * @param usageCount How many readable scores carry the tag.
     *
     * @returns The tag as the client expects it.
     */
    private static tagJson(tag: ITagRow, rights: ITagRights | undefined,
        groupNames: Map<PortableId, string>, userNames: Map<PortableId, string>,
        setListIds: Map<PortableId, PortableId>, shares: Map<PortableId, PortableId[]>,
        usageCount: number): ITagJson {
        const groupId = tag.ownerGroupId ?? undefined;
        const editable = rights?.editable === true;

        return {
            id: tag.id,
            name: tag.name,
            colorIndex: tag.colorIndex,
            groupId,
            groupName: groupId === undefined ? undefined : groupNames.get(groupId),
            userOwned: tag.ownerUserId !== null,
            ownerName: tag.ownerUserId === null ? undefined : userNames.get(tag.ownerUserId),
            instrumentId: tag.instrumentId ?? undefined,
            setListId: setListIds.get(tag.id),
            sharedGroupIds: editable ? shares.get(tag.id) ?? [] : undefined,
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
            this.ctx.sendError(res, ApiErrorCode.NameRequired);

            return undefined;
        }

        if (!NameText.isWellFormed(name)) {
            this.ctx.sendError(res, ApiErrorCode.NameInvalid);

            return undefined;
        }

        if (NameText.codePointCount(name) > TagAccess.maxNameLength) {
            this.ctx.sendError(res, ApiErrorCode.NameTooLong, 400, { max: TagAccess.maxNameLength });

            return undefined;
        }

        return name;
    }

    /**
     * Reads the groups a request wants a tag shared with and checks every rule a stored share has to meet. Writes the
     * error response itself when a rule does not hold.
     *
     * @param res The response to write a rejection to.
     * @param value The `sharedGroupIds` field of the request body.
     * @param ownerGroupId The group that owns the tag. It needs no share row, because its members already inherit the
     * tag's rights.
     *
     * @returns The group ids to store, in the order the request named them, or undefined when the request was
     * rejected.
     */
    private async storableShares(res: ServerResponse, value: unknown,
        ownerGroupId: PortableId | null): Promise<PortableId[] | undefined> {
        if (!Array.isArray(value)) {
            this.ctx.sendError(res, ApiErrorCode.InvalidParameter, 400, { name: "sharedGroupIds" });

            return undefined;
        }

        const groupIds: PortableId[] = [];
        for (const entry of value) {
            const groupId = TagActions.optionalId(entry);

            if (groupId === undefined) {
                this.ctx.sendError(res, ApiErrorCode.InvalidId, 400, { name: "groupId" });

                return undefined;
            }

            if (groupId !== ownerGroupId && !groupIds.includes(groupId)) {
                groupIds.push(groupId);
            }
        }

        if (groupIds.length === 0) {
            return groupIds;
        }

        const placeholders = groupIds.map(() => {
            return "?";
        }).join(", ");
        const existing = await this.ctx.auth.adapter.query<{ id: PortableId; }>(
            `SELECT id FROM \`groups\` WHERE id IN (${placeholders})`, groupIds,
        );

        if (existing.length !== groupIds.length) {
            this.ctx.sendError(res, ApiErrorCode.UnknownGroup);

            return undefined;
        }

        return groupIds;
    }

    /**
     * Makes the stored shares of a tag match the given group ids. A share grants reading only, so every row is stored
     * read-only and the owner of the tag's scope stays the one who decides about it.
     *
     * @param tagId The tag whose audience is set.
     * @param groupIds The groups the tag is to be shared with.
     */
    private async writeShares(tagId: PortableId, groupIds: readonly PortableId[]): Promise<void> {
        const rows = await this.ctx.auth.adapter.query<{ groupId: PortableId; }>(
            "SELECT group_id AS groupId FROM entity_groups WHERE entity_type = ? AND entity_id = ?",
            [EntityType.Tag, tagId],
        );

        const stored = new Set(rows.map((row) => {
            return row.groupId;
        }));
        const desired = new Set(groupIds);

        for (const groupId of stored) {
            if (!desired.has(groupId)) {
                await this.ctx.auth.removeEntityGroup(EntityType.Tag, tagId, groupId);
            }
        }

        for (const groupId of desired) {
            if (!stored.has(groupId)) {
                await this.ctx.auth.addEntityGroup(EntityType.Tag, tagId, groupId, false);
            }
        }
    }

    /**
     * Makes the audience of a set list match the given group ids. The tag of the list follows that audience, so this
     * is how the rights of a set-list tag change. A share grants reading only, and the list's owner keeps the writing
     * rights. Every change of the audience is a change of the list, which its readers notice by its revision.
     *
     * @param listId The list whose audience is set.
     * @param groupIds The groups the list is to be shared with.
     */
    private async writeListShares(listId: PortableId, groupIds: readonly PortableId[]): Promise<void> {
        const rows = await this.ctx.auth.adapter.query<{ groupId: PortableId; }>(
            "SELECT group_id AS groupId FROM entity_groups WHERE entity_type = ? AND entity_id = ?",
            [EntityType.SetList, listId],
        );

        const stored = new Set(rows.map((row) => {
            return row.groupId;
        }));
        const desired = new Set(groupIds);
        let changed = false;

        for (const groupId of stored) {
            if (!desired.has(groupId)) {
                await this.ctx.auth.removeEntityGroup(EntityType.SetList, listId, groupId);
                changed = true;
            }
        }

        for (const groupId of desired) {
            if (!stored.has(groupId)) {
                await this.ctx.auth.addEntityGroup(EntityType.SetList, listId, groupId, false);
                changed = true;
            }
        }

        if (changed) {
            await this.ctx.auth.adapter.execute("UPDATE set_lists SET revision = revision + 1 WHERE id = ?", [listId]);
        }
    }

    /**
     * Checks the audience a set list is about to gain. There is no World share of a list, and no group may end up
     * holding two lists of one name. Writes the error response itself when a rule does not hold.
     *
     * @param res The response to write a rejection to.
     * @param listId The list whose audience changes.
     * @param name The name the list carries after the change.
     * @param groupIds The groups the list is to be shared with.
     *
     * @returns Whether the audience may be stored.
     */
    private async storableListAudience(res: ServerResponse, listId: PortableId, name: string,
        groupIds: readonly PortableId[]): Promise<boolean> {
        const worldGroupId = await this.ctx.auth.getWorldGroupId();

        if (worldGroupId !== undefined && groupIds.includes(worldGroupId)) {
            this.ctx.sendError(res, ApiErrorCode.WorldGroupSetList, 400);

            return false;
        }

        const conflicting = await SetListAccess.sharedNameConflict(this.ctx.auth.adapter, name, groupIds, listId);
        if (conflicting !== undefined) {
            this.ctx.sendError(res, ApiErrorCode.GroupSetListNameTaken, 409, { group: conflicting });

            return false;
        }

        return true;
    }

    /**
     * Reads the owner a request wants a tag moved to and checks every rule such a move has to meet. Writes the error
     * response itself when a rule does not hold.
     *
     * @param res The response to write a rejection to.
     * @param context What the caller may do with tags.
     * @param tag The tag that is about to change owner.
     * @param listId The list the tag defines, if it defines one.
     * @param value The `owner` field of the request body: `null` for the installation's own vocabulary, `{ groupId }`
     * for a group and `{ userId }` for a single account.
     *
     * @returns The new owner, or undefined when the request was rejected. An owner without a group and without a user
     * is the installation.
     */
    private async storableOwner(res: ServerResponse, context: ITagAccessContext, tag: ITagRow,
        listId: PortableId | undefined, value: unknown): Promise<{ groupId?: PortableId; userId?: PortableId; }
        | undefined> {
        // Instrument tags belong to the administrators, and the tag of a set list to the account that created it.
        if (tag.instrumentId !== null || DemoScores.isDemoTag(tag.id) || listId !== undefined) {
            this.ctx.sendError(res, ApiErrorCode.TagOwnerImmutable, 409);

            return undefined;
        }

        if (!context.isAdmin) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return undefined;
        }

        return this.storableOwnerValue(res, context, value);
    }

    /**
     * Reads the owner a request names and checks the rules that hold for any tag: exactly one owner, a group that
     * exists and - for a personal tag - the caller's own account.
     *
     * @param res The response to write a rejection to.
     * @param context What the caller may do with tags.
     * @param value The `owner` field of the request body: `{ groupId }` for a group and `{ userId }` for a single
     * account. A tag has no unowned state, so neither `null` nor an empty object is an owner.
     *
     * @returns The owner, or undefined when the request was rejected.
     */
    private async storableOwnerValue(res: ServerResponse, context: ITagAccessContext,
        value: unknown): Promise<{ groupId?: PortableId; userId?: PortableId; } | undefined> {
        if (value === undefined || value === null || typeof value !== "object") {
            this.ctx.sendError(res, ApiErrorCode.TagOwnerRequired);

            return undefined;
        }

        const record = value as Record<string, unknown>;
        const groupId = TagActions.optionalId(record.groupId);
        const userId = TagActions.optionalId(record.userId);

        if (record.groupId !== undefined && groupId === undefined) {
            this.ctx.sendError(res, ApiErrorCode.InvalidId, 400, { name: "groupId" });

            return undefined;
        }

        if (record.userId !== undefined && userId === undefined) {
            this.ctx.sendError(res, ApiErrorCode.InvalidId, 400, { name: "userId" });

            return undefined;
        }

        if (groupId !== undefined && userId !== undefined) {
            this.ctx.sendError(res, ApiErrorCode.TagSingleOwner);

            return undefined;
        }

        if (groupId === undefined && userId === undefined) {
            this.ctx.sendError(res, ApiErrorCode.TagOwnerRequired);

            return undefined;
        }

        if (groupId !== undefined) {
            const groups = await this.ctx.auth.adapter.query<{ id: PortableId; }>(
                "SELECT id FROM `groups` WHERE id = ?", [groupId],
            );

            if (groups.length === 0) {
                this.ctx.sendError(res, ApiErrorCode.UnknownGroup);

                return undefined;
            }

            return { groupId };
        }

        // A personal tag belongs to the account that edits it; handing it to another account is not a tag edit.
        if (userId !== context.userId) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return undefined;
        }

        return { userId };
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
            this.ctx.sendError(res, ApiErrorCode.AuthenticationRequired, 401);

            return undefined;
        }

        const body = await this.ctx.readJsonBody(req);
        const scoreId = TagActions.optionalId(body.scoreId);
        const tagId = TagActions.optionalId(body.tagId);

        if (scoreId === undefined || tagId === undefined) {
            this.ctx.sendError(res, ApiErrorCode.MissingParameter, 400, { name: "scoreId and tagId" });

            return undefined;
        }

        const tag = await this.tagById(tagId);

        if (tag === undefined) {
            this.ctx.sendError(res, ApiErrorCode.TagNotFound, 404);

            return undefined;
        }

        // Both answers come from one place: a set-list tag follows its list, every other tag its own rules.
        const rights = (await TagRights.of(this.ctx.auth, user, [tag])).get(tag.id);

        if (rights?.readable !== true) {
            this.ctx.sendError(res, ApiErrorCode.TagNotFound, 404);

            return undefined;
        }

        const scores = await this.ctx.auth.adapter.query<{ id: PortableId; }>(
            "SELECT id FROM scores WHERE id = ?", [scoreId],
        );

        // A score the caller cannot read answers like an unknown one, so tagging never touches invisible content.
        const readable = await this.ctx.auth.checkPermission(user, EntityType.Score, scoreId, AccessLevel.Read);

        if (scores.length === 0 || !readable) {
            this.ctx.sendError(res, ApiErrorCode.ScoreNotFound, 404);

            return undefined;
        }

        // A tag is its own entity: changing it on a score follows the tag, not the score.
        if (!rights.editable) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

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

        this.ctx.sendError(res, ApiErrorCode.DemoTagRestricted, 403);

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
                sql: "INSERT IGNORE INTO set_list_entries (id, set_list_id, kind, score_id, position) "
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

    /**
     * @param tags The tags whose owners are wanted.
     *
     * @returns The name of the account that owns each tag of a user, keyed by user id. Tags without an owner, and
     * tags a group owns, contribute nothing.
     */
    private async userNames(tags: readonly ITagRow[]): Promise<Map<PortableId, string>> {
        const userIds = Array.from(new Set(tags.map((tag) => {
            return tag.ownerUserId;
        }).filter((userId): userId is PortableId => {
            return userId !== null;
        })));

        if (userIds.length === 0) {
            return new Map();
        }

        const placeholders = userIds.map(() => {
            return "?";
        }).join(", ");
        const rows = await this.ctx.auth.adapter.query<{ id: PortableId; name: string; }>(
            `SELECT id, COALESCE(NULLIF(display_name, ''), email) AS name FROM users WHERE id IN (${placeholders})`,
            userIds,
        );

        return new Map(rows.map((row) => {
            return [row.id, row.name] as [PortableId, string];
        }));
    }

    /**
     * @param tags The tags whose audience is wanted.
     * @param setListIds The list id of every set-list tag, keyed by tag id.
     *
     * @returns The groups each tag is shared with, keyed by tag id. A set-list tag carries the audience of its list,
     * because the share rows of the tag itself are never used for it.
     */
    private async audiences(tags: readonly ITagRow[],
        setListIds: Map<PortableId, PortableId>): Promise<Map<PortableId, PortableId[]>> {
        const audience = await TagRights.sharedGroups(this.ctx.auth, tags.map((tag) => {
            return tag.id;
        }));

        const listTagIds = tags.map((tag) => {
            return tag.id;
        }).filter((tagId) => {
            return setListIds.has(tagId);
        });

        if (listTagIds.length === 0) {
            return audience;
        }

        const rows = await this.ctx.auth.adapter.query<{ entityId: PortableId; groupId: PortableId; }>(
            "SELECT entity_id AS entityId, group_id AS groupId FROM entity_groups WHERE entity_type = ?",
            [EntityType.SetList],
        );

        const listAudiences = new Map<PortableId, PortableId[]>();
        for (const row of rows) {
            const groups = listAudiences.get(row.entityId) ?? [];
            groups.push(row.groupId);
            listAudiences.set(row.entityId, groups);
        }

        for (const tagId of listTagIds) {
            const listId = setListIds.get(tagId);
            audience.set(tagId, listId === undefined ? [] : listAudiences.get(listId) ?? []);
        }

        return audience;
    }
}
