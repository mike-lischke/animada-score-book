/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { randomBytes } from "node:crypto";
import { type IncomingMessage, type ServerResponse } from "node:http";

import { NameText } from "../core/NameText.js";
import { builtInTagIds } from "../core/BuiltInIds.js";
import { ApiErrorCode } from "../core/types/api.js";
import { PortableIds, type PortableId } from "../supplement/PortableIds.js";
import { AccessLevel, EntityType, isValidEntityType } from "./Auth.js";
import { InstrumentTags } from "./InstrumentTags.js";
import { type RequestContext } from "./RequestContext.js";
import { ScoreLock } from "./ScoreLock.js";
import { TagRights } from "./TagRights.js";
import type { ITagRow } from "./TagAccess.js";

const tokenBytes = 32;

/** The longest name a score may carry; the `name` column holds exactly this many characters. */
const maxNameLength = 255;

export class ScoreRoutes {
    public constructor(private readonly ctx: RequestContext) { }

    public async handleGetScore(req: IncomingMessage, res: ServerResponse) {
        const user = this.ctx.getAuthUser(req);
        const url = this.ctx.getRequestUrl(req);
        const idStr = url.searchParams.get("id");
        const id = idStr === null ? undefined : PortableIds.parsePortableId(idStr);

        if (id === undefined) {
            this.ctx.sendError(res, ApiErrorCode.MissingParameter, 400, { name: "scoreId" });

            return;
        }

        const rows = await this.ctx.auth.adapter.query<{ id: PortableId; name: string; content: string; }>(
            "SELECT id, name, content FROM scores WHERE id = ?",
            [id],
        );

        if (rows.length === 0) {
            this.ctx.sendError(res, ApiErrorCode.ScoreNotFound, 404);

            return;
        }

        const score = rows[0];
        const summary = await this.ctx.auth.getPermissionSummary(user, EntityType.Score, score.id);

        if (!summary.canRead) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        const tagIds = (await TagRights.readable(this.ctx.auth, user, await this.tagsOfScore(score.id)))
            .map((tag) => {
                return tag.id;
            });

        this.ctx.sendJson(res, {
            id: score.id,
            name: score.name,
            content: score.content,
            tagIds,
            perm: summary,
        });
    };

    /**
     * Lists the scores of the demo catalog: the ones carrying the `Demo Score` tag that the World group may read. The
     * answer is the same for every caller, so no session can widen or narrow the catalog.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleListDemoScores(req: IncomingMessage, res: ServerResponse) {
        // Only a score every visitor can open belongs in the catalog; the World grant is what makes it public.
        const rows = await this.ctx.auth.adapter.query<{ id: PortableId; name: string; }>(
            `SELECT s.id, s.name FROM scores s
             JOIN score_tags st ON st.score_id = s.id AND st.tag_id = ?
             JOIN entity_groups eg ON eg.entity_type = ? AND eg.entity_id = s.id AND eg.group_id = ?`,
            [builtInTagIds.demo, EntityType.Score, await this.ctx.auth.getWorldGroupId() ?? null],
        );

        // The first entry is the score a demo opens, so the order has to be the one every score list uses.
        rows.sort((left, right) => {
            return NameText.compare(left.name, right.name);
        });

        this.ctx.sendJson(res, {
            scores: rows.map((row) => {
                return { id: row.id, name: row.name };
            }),
        });
    };

    public async handleAddScore(req: IncomingMessage, res: ServerResponse) {
        const user = this.ctx.getAuthUser(req);
        const body = await this.ctx.readJsonBody(req);
        const name = this.storableName(res, body.name);
        const content = String(body.content ?? "");

        if (name === undefined) {
            return;
        }

        if (!user) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        const { id: scoreId } = await PortableIds.withGeneratedIdRetry(async (id) => {
            await this.ctx.auth.adapter.execute(
                "INSERT INTO scores (id, name, content) VALUES (?, ?, ?)",
                [id, name, content],
            );
        });

        // A new score is private: sharing it is a deliberate act, so nothing is granted to World here.
        await this.ctx.auth.setOwner(EntityType.Score, scoreId, user.userId);
        await InstrumentTags.sync(this.ctx.auth.adapter, scoreId, content);

        this.ctx.sendJson(res, { success: true, id: scoreId });
    };

    public async handleRenameEntry(req: IncomingMessage, res: ServerResponse) {
        const user = this.ctx.getAuthUser(req);
        const body = await this.ctx.readJsonBody(req);
        const id = PortableIds.parsePortableId(body.id);

        if (id === undefined) {
            this.ctx.sendError(res, ApiErrorCode.MissingParameter, 400, { name: "id" });

            return;
        }

        const name = this.storableName(res, body.name);
        if (name === undefined) {
            return;
        }

        const allowed = await this.ctx.auth.checkPermission(user, EntityType.Score, id, AccessLevel.Write);

        if (!allowed) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        await this.ctx.auth.adapter.execute("UPDATE scores SET name = ? WHERE id = ?", [name, id]);

        this.ctx.sendJson(res, { success: true });
    };

    public async handleUpdateScore(req: IncomingMessage, res: ServerResponse) {
        const user = this.ctx.getAuthUser(req);
        const body = await this.ctx.readJsonBody(req);
        const id = PortableIds.parsePortableId(body.id);
        const content = body.content as string | undefined;
        const token = body.token as string | undefined;

        if (id === undefined || content === undefined || content.length === 0) {
            this.ctx.sendError(res, ApiErrorCode.MissingParameter, 400, { name: "id and content" });

            return;
        }

        const allowed = await this.ctx.auth.checkPermission(user, EntityType.Score, id, AccessLevel.Write);

        if (!allowed) {
            if (await this.scoreExists(id)) {
                this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);
            } else {
                this.ctx.sendError(res, ApiErrorCode.ScoreNotFound, 404);
            }

            return;
        }

        if (token) {
            const locks = await this.ctx.auth.adapter.query<{ lockToken: string; }>(
                "SELECT lock_token AS lockToken FROM score_locks WHERE score_id = ?",
                [id],
            );

            if (locks.length === 0 || locks[0].lockToken !== token) {
                if (await this.scoreExists(id)) {
                    this.ctx.sendError(res, ApiErrorCode.ScoreLocked, 409);
                } else {
                    this.ctx.sendError(res, ApiErrorCode.ScoreNotFound, 404);
                }

                return;
            }
        }

        const result = await this.ctx.auth.adapter.execute("UPDATE scores SET content = ? WHERE id = ?", [content, id]);

        if (result.affectedRows === 0) {
            this.ctx.sendError(res, ApiErrorCode.ScoreNotFound, 404);

            return;
        }

        await InstrumentTags.sync(this.ctx.auth.adapter, id, content);

        this.ctx.sendJson(res, { success: true });
    };

    public async handleDelete(req: IncomingMessage, res: ServerResponse) {
        const user = this.ctx.getAuthUser(req);
        const body = await this.ctx.readJsonBody(req);
        const type = body.type as string | undefined;
        const id = PortableIds.parsePortableId(body.id);

        if (!type || id === undefined) {
            this.ctx.sendError(res, ApiErrorCode.MissingParameter, 400, { name: "type and id" });

            return;
        }

        if (!isValidEntityType(type) || type !== EntityType.Score) {
            this.ctx.sendError(res, ApiErrorCode.InvalidParameter, 400, { name: "type" });

            return;
        }

        const allowed = await this.ctx.auth.checkPermission(user, EntityType.Score, id, AccessLevel.Write);

        if (!allowed) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        await this.ctx.auth.adapter.execute("DELETE FROM scores WHERE id = ?", [id]);
        await this.ctx.auth.adapter.execute(
            "DELETE FROM permissions WHERE entity_type = 'score' AND entity_id = ?", [id],
        );
        await this.ctx.auth.adapter.execute(
            "DELETE FROM entity_groups WHERE entity_type = 'score' AND entity_id = ?", [id],
        );

        this.ctx.sendJson(res, { success: true });
    };

    public async handleClearAll(req: IncomingMessage, res: ServerResponse) {
        const user = this.ctx.getAuthUser(req);

        if (!user || !(await this.ctx.auth.isUserInAdminGroup(user.userId))) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        if (!this.ctx.auth.adapter.isInitialized()) {
            this.ctx.sendError(res, ApiErrorCode.DatabaseNotInitialised, 500);

            return;
        }

        await this.ctx.auth.adapter.execute("DELETE FROM scores");

        this.ctx.sendJson(res, { success: true });
    };

    public async handleLockScore(req: IncomingMessage, res: ServerResponse) {
        const user = this.ctx.getAuthUser(req);

        if (!user) {
            this.ctx.sendError(res, ApiErrorCode.AuthenticationRequired, 401);

            return;
        }

        const body = await this.ctx.readJsonBody(req);
        const scoreId = PortableIds.parsePortableId(body.scoreId);
        const prevToken = body.prevToken as string | undefined;

        if (scoreId === undefined) {
            this.ctx.sendError(res, ApiErrorCode.MissingParameter, 400, { name: "scoreId" });

            return;
        }

        const allowed = await this.ctx.auth.checkPermission(user, EntityType.Score, scoreId, AccessLevel.Write);

        if (!allowed) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        if (!(await this.scoreExists(scoreId))) {
            this.ctx.sendError(res, ApiErrorCode.ScoreNotFound, 404);

            return;
        }

        const locks = await this.ctx.auth.adapter.query<{
            userId: PortableId; email: string; lockToken: string; lockedAt: string;
        }>(
            "SELECT user_id AS userId, email, lock_token AS lockToken, locked_at AS lockedAt "
            + "FROM score_locks WHERE score_id = ?",
            [scoreId],
        );

        if (locks.length > 0) {
            const lock = locks[0];
            const isExpired = ScoreLock.isExpired(lock.lockedAt);

            // Same user reclaiming their own lock — always allowed, even if not expired.
            if (lock.userId === user.userId) {
                const token = randomBytes(tokenBytes).toString("hex");

                await this.ctx.auth.adapter.execute(
                    "UPDATE score_locks SET lock_token = ?, locked_at = CURRENT_TIMESTAMP WHERE score_id = ?",
                    [token, scoreId],
                );

                this.ctx.sendJson(res, { success: true, token });

                return;
            }

            // Different user's lock — renew with prevToken only if expired.
            if (isExpired && prevToken && prevToken === lock.lockToken) {
                await this.ctx.auth.adapter.execute(
                    "UPDATE score_locks SET locked_at = CURRENT_TIMESTAMP WHERE score_id = ?",
                    [scoreId],
                );

                this.ctx.sendJson(res, { success: true, token: lock.lockToken, renewed: true });

                return;
            }

            if (!isExpired) {
                this.ctx.sendJson(res, {
                    success: false,
                    locked: true,
                    email: lock.email,
                    lockedAt: lock.lockedAt,
                }, 409);

                return;
            }

            await this.ctx.auth.adapter.execute("DELETE FROM score_locks WHERE score_id = ?", [scoreId]);
        }

        const token = randomBytes(tokenBytes).toString("hex");
        const email = user.email;

        await this.ctx.auth.adapter.execute(
            "INSERT INTO score_locks (score_id, user_id, email, lock_token) VALUES (?, ?, ?, ?)",
            [scoreId, user.userId, email, token],
        );

        this.ctx.sendJson(res, { success: true, token });
    };

    public async handleUnlockScore(req: IncomingMessage, res: ServerResponse) {
        const user = this.ctx.getAuthUser(req);

        if (!user) {
            this.ctx.sendError(res, ApiErrorCode.AuthenticationRequired, 401);

            return;
        }

        const body = await this.ctx.readJsonBody(req);
        const scoreId = PortableIds.parsePortableId(body.scoreId);
        const token = body.token as string | undefined;

        if (scoreId === undefined || !token) {
            this.ctx.sendError(res, ApiErrorCode.MissingParameter, 400, { name: "scoreId and token" });

            return;
        }

        const locks = await this.ctx.auth.adapter.query<{ lockToken: string; }>(
            "SELECT lock_token AS lockToken FROM score_locks WHERE score_id = ?",
            [scoreId],
        );

        if (locks.length === 0) {
            this.ctx.sendJson(res, { success: true });

            return;
        }

        if (locks[0].lockToken !== token) {
            this.ctx.sendError(res, ApiErrorCode.InvalidToken, 403);

            return;
        }

        await this.ctx.auth.adapter.execute("DELETE FROM score_locks WHERE score_id = ?", [scoreId]);

        this.ctx.sendJson(res, { success: true });
    };

    public async handleForceUnlockScore(req: IncomingMessage, res: ServerResponse) {
        const user = this.ctx.getAuthUser(req);

        if (!user || !(await this.ctx.auth.isUserInAdminGroup(user.userId))) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return;
        }

        const body = await this.ctx.readJsonBody(req);
        const scoreId = PortableIds.parsePortableId(body.scoreId);

        if (scoreId === undefined) {
            this.ctx.sendError(res, ApiErrorCode.MissingParameter, 400, { name: "scoreId" });

            return;
        }

        await this.ctx.auth.adapter.execute("DELETE FROM score_locks WHERE score_id = ?", [scoreId]);

        this.ctx.sendJson(res, { success: true });
    };

    /**
     * @param scoreId The score in question.
     *
     * @returns Whether the score still exists.
     */
    private async scoreExists(scoreId: PortableId): Promise<boolean> {
        const rows = await this.ctx.auth.adapter.query<{ id: PortableId; }>(
            "SELECT id FROM scores WHERE id = ?", [scoreId],
        );

        return rows.length > 0;
    }

    /**
     * @param scoreId The score in question.
     *
     * @returns All tags of the score, whoever may see them.
     */
    private async tagsOfScore(scoreId: PortableId): Promise<ITagRow[]> {
        return this.ctx.auth.adapter.query<ITagRow>(
            "SELECT t.id, t.name, t.color_index AS colorIndex, t.owner_user_id AS ownerUserId, "
            + "t.owner_group_id AS ownerGroupId, t.instrument_id AS instrumentId FROM score_tags st " +
            "JOIN tags t ON t.id = st.tag_id WHERE st.score_id = ?", [scoreId],
        );
    }

    /**
     * Reads a score name from a request and checks every rule a stored name has to meet. Writes the error response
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

        if (NameText.codePointCount(name) > maxNameLength) {
            this.ctx.sendError(res, ApiErrorCode.NameTooLong, 400, { max: maxNameLength });

            return undefined;
        }

        return name;
    }
}
