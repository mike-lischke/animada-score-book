/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { Readable } from "node:stream";
import { type IncomingMessage, type ServerResponse } from "node:http";

import { describe, expect, it } from "vitest";

import { builtInTagIds } from "../../src/core/BuiltInIds.js";
import { PortableIds, type PortableId } from "../../src/supplement/PortableIds.js";
import { Auth, EntityType } from "../../src/server/Auth.js";
import { RequestContext } from "../../src/server/RequestContext.js";
import { TagPalette } from "../../src/core/TagPalette.js";
import type { IServerConfig } from "../../src/server/config.js";
import { DatabaseEngine } from "../../src/server/database.js";
import { TagActions } from "../../src/server/TagActions.js";
import { TagAccess, type ITagRow } from "../../src/server/TagAccess.js";
import type {
    DbRead, DbRow, IDatabaseAdapter, IDbExecuteResult, IDbStatement, IDbTransaction, ITestConnectionResult,
} from "../../src/server/database.js";
import { instrumentIdOf } from "../instrument-ids.js";
import { testPortableId } from "../portable-id.js";

const id = testPortableId;
const portableId = (value: unknown): PortableId => {
    const parsed = PortableIds.parsePortableId(String(value));
    if (parsed === undefined) {
        throw new Error(`Expected a canonical portable id, got ${String(value)}.`);
    }

    return parsed;
};

const adminsGroupId = id(1);
const worldGroupId = id(2);
const memberGroupId = id(10);
const foreignGroupId = id(20);

const memberUserId = id(3);
const adminUserId = id(1);
const scoreId = id(7);

const caixaId = instrumentIdOf("5");
const surdoId = instrumentIdOf("7");

const config: IServerConfig = {
    host: "127.0.0.1",
    port: 3100,
    database: { engine: DatabaseEngine.MySQL, host: "", port: 0, database: "", user: "", password: "" },
    soundLibPath: "",
    registration: { enabled: false },
    mail: { host: "", port: 587, secure: false, user: "", password: "", from: "" },
};

/** Answers the handful of statements the tag routes and the permission checks issue. */
class FakeDatabase implements IDatabaseAdapter {
    public readonly tags: ITagRow[] = [
        {
            id: id(1), name: "Highlights", colorIndex: 1, ownerUserId: null, ownerGroupId: adminsGroupId,
            instrumentId: null,
        },
        {
            id: id(2), name: "Caixa", colorIndex: 2, ownerUserId: null, ownerGroupId: adminsGroupId,
            instrumentId: caixaId,
        },
        {
            id: id(3), name: "Internal", colorIndex: 5, ownerUserId: null, ownerGroupId: foreignGroupId,
            instrumentId: null,
        },
        {
            id: id(4), name: "Set list", colorIndex: 4, ownerUserId: null, ownerGroupId: memberGroupId,
            instrumentId: null,
        },
    ];

    /** The tags of the Admins group are shared with World, as the baseline and the seed do it. */
    public readonly tagShares = [
        { entityId: id(1), groupId: worldGroupId },
        { entityId: id(2), groupId: worldGroupId },
    ];

    /** The group grants of scores, as `scoreId:groupId`. */
    public readonly scoreShares = new Set<string>();

    public readonly scores = [{ id: scoreId, name: "Samba", content: `{"k":[[1,"${caixaId}",[]]]}` }];

    public readonly assignments = new Set<string>();

    public readonly locks = new Map<PortableId, { userId: PortableId; lockedAt: Date; }>();

    public readonly permissions = new Map<PortableId, PortableId>();

    public readonly groups: Array<{ id: PortableId; name: string; adminId: PortableId | null; }> = [
        { id: adminsGroupId, name: Auth.adminGroupName, adminId: null },
        { id: worldGroupId, name: Auth.worldGroupName, adminId: null },
        { id: memberGroupId, name: "Bateria", adminId: memberUserId },
        { id: foreignGroupId, name: "Fremd", adminId: id(4) },
    ];

    public readonly userGroups = [
        { userId: memberUserId, groupId: memberGroupId },
        { userId: adminUserId, groupId: adminsGroupId },
    ];

    /** Adds the built-in Demo tag, owned by the Admins group and shared with World like the seed does it. */
    public addDemoTag(): void {
        this.tags.push({
            id: builtInTagIds.demo, name: "Demo Score", colorIndex: 1, ownerUserId: null, ownerGroupId: adminsGroupId,
            instrumentId: null,
        });
        this.tagShares.push({ entityId: builtInTagIds.demo, groupId: worldGroupId });
    }

    public testConnection(): Promise<ITestConnectionResult> {
        return Promise.resolve({ success: true });
    }

    public initialize(): Promise<void> {
        return Promise.resolve();
    }

    public dropAllTables(): Promise<void> {
        return Promise.resolve();
    }

    public isInitialized(): boolean {
        return true;
    }

    public ping(): Promise<boolean> {
        return Promise.resolve(true);
    }

    public query<T extends DbRow = DbRow>(sql: string, params: unknown[] = []): Promise<T[]> {
        const rows = this.rows(sql, params);

        return Promise.resolve(rows as unknown as T[]);
    }

    public withConsistentRead<T>(work: (read: DbRead) => Promise<T>): Promise<T> {
        return work(<R extends DbRow = DbRow>(sql: string, params?: unknown[]) => {
            return this.query<R>(sql, params);
        });
    }

    public withTransaction<T>(work: (transaction: IDbTransaction) => Promise<T>): Promise<T> {
        return work({
            query: <R extends DbRow = DbRow>(sql: string, params?: unknown[]) => {
                return this.query<R>(sql, params);
            },
            execute: (sql: string, params?: unknown[]) => {
                return this.execute(sql, params);
            },
        });
    }

    public execute(sql: string, params: unknown[] = []): Promise<IDbExecuteResult> {
        if (sql.startsWith("INSERT IGNORE INTO score_tags")) {
            this.assignments.add(`${String(params[0])}:${String(params[1])}`);
        }

        if (sql.startsWith("INSERT INTO tags")) {
            this.tags.push({
                id: portableId(params[0]),
                name: String(params[1]),
                colorIndex: Number(params[2]),
                ownerUserId: null,
                ownerGroupId: params[3] === null ? null : portableId(params[3]),
                instrumentId: null,
            });
        }

        if (sql.startsWith("DELETE FROM score_tags")) {
            this.assignments.delete(`${String(params[0])}:${String(params[1])}`);
        }

        if (sql.startsWith("INSERT INTO entity_groups") && params[0] === EntityType.Score) {
            this.scoreShares.add(`${String(params[1])}:${String(params[2])}`);
        }

        if (sql.startsWith("DELETE FROM entity_groups") && params[0] === EntityType.Score) {
            this.scoreShares.delete(`${String(params[1])}:${String(params[2])}`);
        }

        if (sql.startsWith("UPDATE tags SET color_index")) {
            const tag = this.tags.find((entry) => {
                return entry.id === portableId(params[1]);
            });

            if (tag !== undefined) {
                tag.colorIndex = Number(params[0]);
            }
        }

        if (sql.startsWith("UPDATE tags SET name")) {
            const tag = this.tags.find((entry) => {
                return entry.id === portableId(params[2]);
            });

            if (tag !== undefined) {
                tag.name = String(params[0]);
                tag.colorIndex = Number(params[1]);
            }
        }

        return Promise.resolve({ affectedRows: 1, insertId: 0 });
    }

    public insertReturningId(sql: string, params: unknown[] = []): Promise<IDbExecuteResult> {
        if (sql.startsWith("INSERT INTO tags")) {
            const tagId = id(100 + this.tags.length);
            this.tags.push({
                id: tagId,
                name: String(params[0]),
                colorIndex: Number(params[1]),
                ownerUserId: null,
                ownerGroupId: params[2] === null ? null : portableId(params[2]),
                instrumentId: null,
            });

            return Promise.resolve({ affectedRows: 1, insertId: 100 + this.tags.length - 1 });
        }

        return Promise.resolve({ affectedRows: 1, insertId: 0 });
    }

    public executeMultiple(): Promise<void> {
        return Promise.resolve();
    }

    public async executeTransaction(statements: IDbStatement[]): Promise<void> {
        for (const statement of statements) {
            await this.execute(statement.sql, statement.params);
        }
    }

    public shutdown(): Promise<void> {
        return Promise.resolve();
    }

    private rows(sql: string, params: unknown[]): DbRow[] {
        if (sql.includes("ug JOIN `groups` g")) {
            const groupName = String(params[1]);
            const group = this.groups.find((entry) => {
                return entry.name === groupName;
            });
            const member = this.userGroups.some((entry) => {
                return entry.userId === portableId(params[0]) && entry.groupId === group?.id;
            });

            return [{ cnt: member ? 1 : 0 }];
        }

        if (sql.includes("FROM user_groups WHERE user_id = ?")) {
            return this.userGroups.filter((entry) => {
                return entry.userId === portableId(params[0]);
            }).map((entry) => {
                return { groupId: entry.groupId };
            });
        }

        if (sql.includes("WHERE admin_id = ?")) {
            return this.groups.filter((entry) => {
                return entry.adminId === portableId(params[0]);
            }).map((entry) => {
                return { id: entry.id };
            });
        }

        if (sql.includes("FROM tags WHERE name = ? AND name_user_scope")) {
            const userScopeIsLiteralEmpty = sql.includes("name_user_scope = ''");
            const userId = userScopeIsLiteralEmpty
                ? null
                : params[1] === null || params[1] === undefined ? null : portableId(params[1]);
            const groupParam = userScopeIsLiteralEmpty ? params[1] : params[2];
            const groupId = groupParam === null || groupParam === undefined || groupParam === ""
                ? null
                : portableId(groupParam);

            return this.tags.filter((tag) => {
                const excluded = sql.includes("AND id != ?") && tag.id === portableId(params[3]);

                return !excluded && tag.name === String(params[0])
                    && tag.ownerUserId === userId && tag.ownerGroupId === groupId;
            }).map((tag) => {
                return { id: tag.id };
            });
        }

        if (sql.includes("FROM tags WHERE name = ?")) {
            return this.tags.filter((tag) => {
                return tag.name === String(params[0]);
            });
        }

        if (sql.includes("FROM `groups` WHERE name = ?")) {
            return this.groups.filter((entry) => {
                return entry.name === String(params[0]);
            }).map((entry) => {
                return { id: entry.id };
            });
        }

        if (sql.includes("FROM `groups`")) {
            return this.groups.map((entry) => {
                return { id: entry.id, name: entry.name };
            });
        }

        if (sql.includes("FROM tags WHERE id = ?")) {
            return this.tags.filter((tag) => {
                return tag.id === portableId(params[0]);
            });
        }

        if (sql.includes("FROM tags") && !sql.includes("WHERE")) {
            return this.tags.map((tag) => {
                return { ...tag };
            });
        }

        if (sql.includes("FROM permissions")) {
            const entityIds = params.slice(1).map(portableId);

            return entityIds.filter((entityId) => {
                return this.permissions.has(entityId);
            }).map((entityId) => {
                return { entityId, ownerId: this.permissions.get(entityId) };
            });
        }

        if (sql.includes("FROM entity_groups")) {
            if (params[0] !== EntityType.Tag) {
                return [];
            }

            const entityIds = params.slice(1).map(portableId);

            return this.tagShares.filter((share) => {
                return entityIds.includes(share.entityId);
            });
        }

        if (sql.includes("FROM score_locks")) {
            const lock = this.locks.get(portableId(params[0]));

            return lock === undefined ? [] : [{ userId: lock.userId, lockedAt: lock.lockedAt }];
        }

        if (sql.includes("SELECT id, name FROM scores WHERE id IN")) {
            const ids = params.map(portableId);

            return this.scores.filter((score) => {
                return ids.includes(score.id);
            }).map((score) => {
                return { id: score.id, name: score.name };
            });
        }

        if (sql.includes("SELECT id, content FROM scores")) {
            const ids = params.map(portableId);

            return this.scores.filter((score) => {
                return ids.includes(score.id);
            }).map((score) => {
                return { id: score.id, content: score.content };
            });
        }

        if (sql.includes("FROM scores s")) {
            return this.scores.map((score) => {
                return { id: score.id, name: score.name };
            });
        }

        if (sql.includes("FROM score_tags")) {
            return Array.from(this.assignments).map((entry) => {
                const [assignedScore, assignedTag] = entry.split(":");

                return { scoreId: portableId(assignedScore), tagId: portableId(assignedTag) };
            });
        }

        if (sql.includes("SELECT content FROM scores")) {
            return this.scores.filter((score) => {
                return score.id === portableId(params[0]);
            }).map((score) => {
                return { content: score.content };
            });
        }

        if (sql.includes("SELECT id FROM scores WHERE id = ?")) {
            return this.scores.filter((score) => {
                return score.id === portableId(params[0]);
            }).map((score) => {
                return { id: score.id };
            });
        }

        return [];
    }
}

interface ICapturedResponse {
    status: number;
    body: unknown;
}

const createRequest = (body: unknown, userId?: PortableId): IncomingMessage => {
    const token = userId === undefined
        ? undefined
        : Auth.createAccessToken({ userId, email: `user${userId}@example.com`, isAdmin: false });

    const headers: Record<string, string> = { host: "localhost" };

    if (token !== undefined) {
        headers.authorization = `Bearer ${token}`;
    }

    return Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
        url: "/api?action=x",
        method: "POST",
        headers,
    }) as unknown as IncomingMessage;
};

const createResponse = (): { res: ServerResponse; captured: ICapturedResponse; } => {
    const captured: ICapturedResponse = { status: 200, body: undefined };

    const res = {
        writeHead: (status: number) => {
            captured.status = status;

            return res;
        },
        end: (payload?: string) => {
            captured.body = payload === undefined ? undefined : JSON.parse(payload) as unknown;
        },
    } as unknown as ServerResponse;

    return { res, captured };
};

const setup = (): { database: FakeDatabase; routes: TagActions; } => {
    const database = new FakeDatabase();
    database.permissions.set(scoreId, memberUserId);

    const context = new RequestContext(new Auth(database), config);

    return { database, routes: new TagActions(context) };
};

describe("tag actions — assigning", () => {
    it("assigns a tag of the group the caller administers", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleAssignTag(createRequest({ scoreId, tagId: id(4) }, memberUserId), res);

        expect(captured.status).toBe(200);
        expect(Array.from(database.assignments)).toEqual([`${scoreId}:${id(4)}`]);
    });

    it("lets an administrator assign a global tag", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleAssignTag(createRequest({ scoreId, tagId: id(1) }, adminUserId), res);

        expect(captured.status).toBe(200);
        expect(Array.from(database.assignments)).toEqual([`${scoreId}:${id(1)}`]);
    });

    it("refuses to assign an instrument tag, which follows the tracks", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleAssignTag(createRequest({ scoreId, tagId: id(2) }, adminUserId), res);

        expect(captured.status).toBe(400);
        expect(database.assignments.size).toBe(0);
    });

    it("answers 404 for a tag of a foreign group, so its existence does not leak", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleAssignTag(createRequest({ scoreId, tagId: id(3) }, memberUserId), res);

        expect(captured.status).toBe(404);
        expect(database.assignments.size).toBe(0);
    });

    it("refuses a global tag for a caller who does not manage it", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleAssignTag(createRequest({ scoreId, tagId: id(2) }, memberUserId), res);

        expect(captured.status).toBe(403);
        expect(database.assignments.size).toBe(0);
    });

    it("keeps the demo tag with the administrators", async () => {
        const { database, routes } = setup();
        database.addDemoTag();
        const { res, captured } = createResponse();

        await routes.handleAssignTag(createRequest({ scoreId, tagId: builtInTagIds.demo }, memberUserId), res);

        expect(captured.status).toBe(403);
        expect(database.assignments.size).toBe(0);
        expect(database.scoreShares.size).toBe(0);
    });

    it("publishes a score with the demo tag by granting World read access", async () => {
        const { database, routes } = setup();
        database.addDemoTag();
        const { res, captured } = createResponse();

        await routes.handleAssignTag(createRequest({ scoreId, tagId: builtInTagIds.demo }, adminUserId), res);

        expect(captured.status).toBe(200);
        expect(Array.from(database.assignments)).toEqual([`${scoreId}:${builtInTagIds.demo}`]);
        expect(Array.from(database.scoreShares)).toEqual([`${scoreId}:${worldGroupId}`]);
    });

    it("answers 404 for a score the caller cannot read", async () => {
        const { database, routes } = setup();
        database.permissions.delete(scoreId);
        const { res, captured } = createResponse();

        await routes.handleAssignTag(createRequest({ scoreId, tagId: id(4) }, memberUserId), res);

        expect(captured.status).toBe(404);
        expect(database.assignments.size).toBe(0);
    });

    it("changes the tags while another user edits the score, because tags are not part of the content", async () => {
        const { database, routes } = setup();
        database.locks.set(scoreId, { userId: id(9), lockedAt: new Date() });

        const { res, captured } = createResponse();

        await routes.handleAssignTag(createRequest({ scoreId, tagId: id(4) }, memberUserId), res);

        expect(captured.status).toBe(200);
        expect(Array.from(database.assignments)).toEqual([`${scoreId}:${id(4)}`]);
    });

    it("answers 401 without a session", async () => {
        const { routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleAssignTag(createRequest({ scoreId, tagId: id(2) }), res);

        expect(captured.status).toBe(401);
    });
});

describe("tag actions — score list", () => {
    it("refuses a filter that names a tag the caller cannot use instead of widening it", async () => {
        const { routes } = setup();
        const { res, captured } = createResponse();

        // Tag 3 belongs to a foreign group, so it stays outside this caller's catalogue.
        await routes.handleListScores(createRequest({ groups: [{ tags: [id(2), id(3)] }] }, memberUserId), res);

        expect(captured.status).toBe(409);
        expect((captured.body as { ignoredTagIds: PortableId[]; }).ignoredTagIds).toEqual([id(3)]);
        expect((captured.body as { scores?: unknown; }).scores).toBeUndefined();
    });

    it("refuses a filter that names a tag no score could carry", async () => {
        const { routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleListScores(createRequest({ groups: [{ tags: [id(999)] }] }, memberUserId), res);

        expect(captured.status).toBe(409);
        expect((captured.body as { ignoredTagIds: PortableId[]; }).ignoredTagIds).toEqual([id(999)]);
    });

    it("rejects a malformed tag id instead of widening the request by dropping it", async () => {
        const { routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleListScores(createRequest({ groups: [{ tags: ["Caixa"] }] }, memberUserId), res);

        expect(captured.status).toBe(400);
        expect((captured.body as { scores?: unknown; }).scores).toBeUndefined();
    });

    it("returns the lineup of every listed score, keeping repeated instruments apart", async () => {
        const secondScoreId = id(8);

        const { database, routes } = setup();
        database.scores.push({
            id: secondScoreId,
            name: "Samba Reggae",
            content: `{"v":8,"p":["4/4",110,1,"q"],"k":[[1,"${caixaId}",[]],[2,"${caixaId}",[]],[3,"${surdoId}",[]]]}`,
        });
        database.permissions.set(secondScoreId, memberUserId);

        const { res, captured } = createResponse();

        await routes.handleListScores(createRequest({ groups: [] }, memberUserId), res);

        const body = captured.body as { scores: Array<{ id: PortableId; lineup: unknown; }> };
        const listed = body.scores.find((entry) => {
            return entry.id === secondScoreId;
        });

        expect(listed?.lineup).toEqual({
            status: "ok",
            tracks: [
                { trackId: 1, instrumentId: caixaId },
                { trackId: 2, instrumentId: caixaId },
                { trackId: 3, instrumentId: surdoId },
            ],
        });
    });

    it("lists a score whose content it cannot read instead of dropping it", async () => {
        const { routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleListScores(createRequest({ groups: [] }, memberUserId), res);

        const body = captured.body as { scores: Array<{ id: PortableId; lineup: unknown; }> };
        const listed = body.scores.find((entry) => {
            return entry.id === scoreId;
        });

        expect(listed).toBeDefined();
        expect(listed?.lineup).toEqual({ status: "unreadable", tracks: [] });
    });
});

describe("tag actions — unassigning", () => {
    it("keeps an instrument tag the score still uses", async () => {
        const { database, routes } = setup();
        database.assignments.add(`${scoreId}:${id(2)}`);

        const { res, captured } = createResponse();

        await routes.handleUnassignTag(createRequest({ scoreId, tagId: id(2) }, adminUserId), res);

        expect(captured.status).toBe(409);
        expect(database.assignments.has(`${scoreId}:${id(2)}`)).toBe(true);
    });

    it("removes an instrument tag once the track is gone", async () => {
        const { database, routes } = setup();
        database.assignments.add(`${scoreId}:${id(2)}`);
        database.scores[0].content = "{\"k\":[]}";

        const { res, captured } = createResponse();

        await routes.handleUnassignTag(createRequest({ scoreId, tagId: id(2) }, adminUserId), res);

        expect(captured.status).toBe(200);
        expect(database.assignments.size).toBe(0);
    });

    it("withdraws World read access together with the demo tag, but no other grant", async () => {
        const { database, routes } = setup();
        database.addDemoTag();
        database.assignments.add(`${scoreId}:${builtInTagIds.demo}`);
        database.scoreShares.add(`${scoreId}:${worldGroupId}`);
        database.scoreShares.add(`${scoreId}:${memberGroupId}`);

        const { res, captured } = createResponse();

        await routes.handleUnassignTag(createRequest({ scoreId, tagId: builtInTagIds.demo }, adminUserId), res);

        expect(captured.status).toBe(200);
        expect(database.assignments.size).toBe(0);
        expect(Array.from(database.scoreShares)).toEqual([`${scoreId}:${memberGroupId}`]);
    });
});

describe("tag actions — colour", () => {
    it("picks a palette colour for a new tag when the caller names none", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleCreateTag(createRequest({ name: "Ensaio", groupId: memberGroupId }, adminUserId), res);

        expect(captured.status).toBe(200);
        expect(database.tags[4].colorIndex).toBeGreaterThanOrEqual(0);
        expect(database.tags[4].colorIndex).toBeLessThan(TagPalette.count);
    });

    it("keeps the palette colour the caller picked", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleCreateTag(
            createRequest({ name: "Ensaio", groupId: memberGroupId, colorIndex: 7 }, adminUserId),
            res,
        );

        expect(captured.status).toBe(200);
        expect(database.tags[4].colorIndex).toBe(7);

        const body = captured.body as { tag: { colorIndex: number; }; };
        expect(body.tag.colorIndex).toBe(7);
    });

    it("refuses an index the palette does not hold", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleCreateTag(
            createRequest({ name: "Ensaio", groupId: memberGroupId, colorIndex: TagPalette.count }, adminUserId),
            res,
        );

        expect(captured.status).toBe(400);
        expect(database.tags).toHaveLength(4);
    });

    it("changes the colour of an owned tag", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleUpdateTag(createRequest({ id: id(4), colorIndex: 0 }, memberUserId), res);

        expect(captured.status).toBe(200);
        expect(database.tags[3].colorIndex).toBe(0);
    });

    it("refuses a colour index below the palette", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleUpdateTag(createRequest({ id: id(4), colorIndex: -1 }, memberUserId), res);

        expect(captured.status).toBe(400);
        expect(database.tags[3].colorIndex).toBe(4);
    });
});

describe("tag actions — name length", () => {
    it("refuses a new tag whose name is longer than the column holds", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleCreateTag(
            createRequest({ name: "x".repeat(TagAccess.maxNameLength + 1), groupId: memberGroupId }, adminUserId),
            res,
        );

        expect(captured.status).toBe(400);
        expect(database.tags).toHaveLength(4);
    });

    it("accepts a new tag whose name fills the column exactly", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();
        const name = "x".repeat(TagAccess.maxNameLength);

        await routes.handleCreateTag(createRequest({ name, groupId: memberGroupId }, adminUserId), res);

        expect(captured.status).toBe(200);
        expect(database.tags.some((tag) => {
            return tag.name === name;
        })).toBe(true);
    });

    it("refuses to rename a tag past the column width", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleUpdateTag(
            createRequest({ id: id(4), name: "x".repeat(TagAccess.maxNameLength + 1) }, memberUserId),
            res,
        );

        expect(captured.status).toBe(400);
        expect(database.tags[3].name).toBe("Set list");
    });

    it("counts characters, not UTF-16 units", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        // A character outside the basic plane needs two UTF-16 units, so String#length would reject this name
        // even though the column holds exactly the allowed number of characters.
        const name = "𝄞".repeat(TagAccess.maxNameLength);

        expect(name.length).toBeGreaterThan(TagAccess.maxNameLength);

        await routes.handleCreateTag(createRequest({ name, groupId: memberGroupId }, adminUserId), res);

        expect(captured.status).toBe(200);
        expect(database.tags.some((tag) => {
            return tag.name === name;
        })).toBe(true);
    });

    it("refuses one character too many even when every character is a surrogate pair", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleCreateTag(
            createRequest({ name: "𝄞".repeat(TagAccess.maxNameLength + 1), groupId: memberGroupId }, adminUserId),
            res,
        );

        expect(captured.status).toBe(400);
        expect(database.tags).toHaveLength(4);
    });
});
