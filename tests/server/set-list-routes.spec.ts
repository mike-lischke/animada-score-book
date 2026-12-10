/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { Readable } from "node:stream";
import { type IncomingMessage, type ServerResponse } from "node:http";

import { describe, expect, it } from "vitest";

import { builtInTagIds } from "../../src/core/BuiltInIds.js";
import { ApiErrorCode } from "../../src/core/types/api.js";
import { Messages } from "../../src/i18n/Messages.js";
import { PortableIds, type PortableId } from "../../src/supplement/PortableIds.js";
import { setListEntryNoteLimit } from "../../src/core/DatabaseTypes.js";
import { Auth, EntityType } from "../../src/server/Auth.js";
import { AdminRoutes } from "../../src/server/AdminRoutes.js";
import { RequestContext } from "../../src/server/RequestContext.js";
import { ScoreRoutes } from "../../src/server/ScoreRoutes.js";
import type { IServerConfig } from "../../src/server/config.js";
import { DatabaseEngine } from "../../src/server/database.js";
import { SetListEntryKind } from "../../src/server/SetListEntries.js";
import { SetListRoutes } from "../../src/server/SetListRoutes.js";
import { TagActions } from "../../src/server/TagActions.js";
import { TagFilterProblem } from "../../src/server/TagFilter.js";
import { testPortableId } from "../portable-id.js";
import {
    FakeSetListDatabase, adminUserId, foreignGroupId, foreignUserId, foreignTagId, vocabularyTagId, memberGroupId,
    memberTagId, memberUserId, otherGroupId, otherScoreId, ownerUserId, scoreId, unknownTagId, worldGroupId,
} from "./set-list-fake-database.js";

const config: IServerConfig = {
    host: "127.0.0.1",
    port: 3100,
    database: { engine: DatabaseEngine.MySQL, host: "", port: 0, database: "", user: "", password: "" },
    soundLibPath: "",
    registration: { enabled: false },
    mail: { host: "", port: 587, secure: false, user: "", password: "", from: "" },
};

interface ICapturedResponse {
    status: number;
    body: unknown;
}

interface IRoutes {
    database: FakeSetListDatabase;
    routes: SetListRoutes;
    tags: TagActions;
    admin: AdminRoutes;
    scores: ScoreRoutes;
}

/**
 * @param body The request body.
 * @param userId The caller, or undefined for a visitor.
 *
 * @returns A request that carries the caller's token.
 */
const createRequest = (body: unknown, userId?: PortableId): IncomingMessage => {
    const headers: Record<string, string> = { host: "localhost" };
    if (userId !== undefined) {
        const token = Auth.createAccessToken({
            userId, email: `user${userId}@example.com`, isAdmin: false,
        });
        headers.authorization = `Bearer ${token}`;
    }

    return Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
        url: "/api?action=x",
        method: "POST",
        headers,
    }) as unknown as IncomingMessage;
};

/**
 * @param url The full request URL, including its query.
 * @param userId The caller, or undefined for a visitor.
 *
 * @returns A request without a body that carries the caller's token.
 */
const createGetRequest = (url: string, userId?: PortableId): IncomingMessage => {
    const headers: Record<string, string> = { host: "localhost" };
    if (userId !== undefined) {
        const token = Auth.createAccessToken({
            userId, email: `user${userId}@example.com`, isAdmin: false,
        });
        headers.authorization = `Bearer ${token}`;
    }

    return Object.assign(Readable.from([]), {
        url,
        method: "GET",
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

const setup = (): IRoutes => {
    const database = new FakeSetListDatabase();
    database.seedGrants(EntityType.Score, scoreId, null, [memberGroupId]);
    database.seedGrants(EntityType.Score, otherScoreId, null, [memberGroupId]);

    const context = new RequestContext(new Auth(database), config);

    return {
        database,
        routes: new SetListRoutes(context),
        tags: new TagActions(context),
        admin: new AdminRoutes(context),
        scores: new ScoreRoutes(context),
    };
};

describe("score routes — saving", () => {
    it.each([memberUserId, adminUserId])("reports a deleted score as missing for %s", async (userId) => {
        const { scores } = setup();
        const { res, captured } = createResponse();

        await scores.handleUpdateScore(createRequest({
            id: testPortableId(999), content: "{}", token: "former-lock",
        }, userId), res);

        expect(captured.status).toBe(404);
        expect(captured.body).toMatchObject({ code: ApiErrorCode.ScoreNotFound });
    });

    it("states the code and its English text together", async () => {
        const { scores } = setup();
        const { res, captured } = createResponse();

        await scores.handleUpdateScore(createRequest({
            id: testPortableId(999), content: "{}", token: "former-lock",
        }, memberUserId), res);

        const body = captured.body as { code?: string; error?: string; };
        expect(Object.values(ApiErrorCode)).toContain(body.code);
        expect(body.error).toBe(Messages.apiError(body.code));
    });

    it("still refuses a caller without write permission on an existing score", async () => {
        const { scores } = setup();
        const { res, captured } = createResponse();

        await scores.handleUpdateScore(createRequest({ id: scoreId, content: "{}" }, foreignUserId), res);

        expect(captured.status).toBe(403);
    });

    it("still rejects a missing lock on an existing score", async () => {
        const { scores } = setup();
        const { res, captured } = createResponse();

        await scores.handleUpdateScore(createRequest({
            id: scoreId, content: "{}", token: "former-lock",
        }, adminUserId), res);

        expect(captured.status).toBe(409);
    });
});

/** The permissions a seeded list carries: its owner, the group grants and the tag's private owner. */
interface IListAccessFixture {
    ownerId?: PortableId | null;
    groups?: Array<PortableId | { groupId: PortableId; writable: boolean; }>;

    /** The user whose private tag the fixture creates; undefined leaves it a tag of the catalogue. */
    tagOwnerId?: PortableId;
}

/**
 * @param database The fake the test works with.
 * @param name The name of the list and its tag.
 * @param groupId The tag's owner scope; undefined for the administrators.
 * @param memberScoreIds The scores that carry the tag.
 * @param access The list's permissions.
 *
 * @returns The ids of the list and its tag.
 */
const seedList = (database: FakeSetListDatabase, name: string, groupId: PortableId | undefined,
    memberScoreIds: PortableId[] = [], access: IListAccessFixture = {}): { id: PortableId; tagId: PortableId; } => {
    const seeded = database.seedSetList(name, groupId, 1, access.tagOwnerId ?? null);

    memberScoreIds.forEach((score, index) => {
        database.scoreTags.push({ scoreId: score, tagId: seeded.tagId });
        // The rows are spaced out, so a test can seed an element between two of them.
        database.seedScoreEntry(seeded.id, score, (index + 1) * 10);
    });

    database.seedGrants(EntityType.SetList, seeded.id,
        access.ownerId === undefined ? ownerUserId : access.ownerId, access.groups ?? []);

    return seeded;
};

/**
 * @param database The fake the test works with.
 * @param listId The list whose order is read.
 *
 * @returns The stored score ids of the list, in their stored order.
 */
const storedOrder = (database: FakeSetListDatabase, listId: PortableId): PortableId[] => {
    return database.entries.filter((entry) => {
        return entry.setListId === listId && entry.scoreId !== undefined;
    }).sort((left, right) => {
        return left.position - right.position;
    }).map((entry) => {
        return entry.scoreId!;
    });
};

/**
 * @param database The fake the test works with.
 * @param listId The list whose order is read.
 *
 * @returns The keys of the stored entries, exactly as the routes report them.
 */
const storedKeys = (database: FakeSetListDatabase, listId: PortableId): string[] => {
    return database.entries.filter((entry) => {
        return entry.setListId === listId;
    }).sort((left, right) => {
        return left.position - right.position;
    }).map((entry) => {
        return `${entry.kind}:${entry.kind === SetListEntryKind.Element ? entry.id : entry.scoreId ?? 0}`;
    });
};

describe("set list routes — creating", () => {
    it("lets an administrator create a private list with its tag", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleCreateSetList(createRequest({ name: "Auftritt" }, adminUserId), res);

        expect(captured.status).toBe(200);
        const tag = database.tags.find((entry) => {
            return entry.name === "Auftritt";
        });

        // A list and its tag are private: no catalogue scope, and the creator's id is what the name is unique for.
        expect(tag?.ownerGroupId).toBeNull();
        expect(tag?.ownerUserId).toBe(adminUserId);
        const list = database.setLists.find((entry) => {
            return entry.tagId === tag?.id;
        });
        expect(list).toBeDefined();

        // The creator owns the list, exactly as a new score belongs to the one who created it.
        expect(database.owners.get(`setlist:${list?.id}`)).toBe(adminUserId);
    });

    it("lets a group administrator create a private list of their own", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleCreateSetList(createRequest({ name: "Bateria Set" }, ownerUserId), res);

        expect(captured.status).toBe(200);
        const tag = database.tags.find((entry) => {
            return entry.name === "Bateria Set";
        });
        expect(tag?.ownerGroupId).toBeNull();
        expect(tag?.ownerUserId).toBe(ownerUserId);
    });

    it("refuses a name its creator already gave another list", async () => {
        const { database, routes } = setup();
        seedList(database, "Eigener Auftritt", undefined, [], { ownerId: ownerUserId, tagOwnerId: ownerUserId });
        const { res, captured } = createResponse();

        await routes.handleCreateSetList(createRequest({ name: "Eigener Auftritt" }, ownerUserId), res);

        expect(captured.status).toBe(409);
    });

    it("keeps a list nobody is granted private to its creator", async () => {
        const { database, routes } = setup();
        const { res } = createResponse();

        await routes.handleCreateSetList(createRequest({ name: "Privat" }, ownerUserId), res);

        const list = database.setLists.find((entry) => {
            return entry.tagId === database.tags.find((tag) => {
                return tag.name === "Privat";
            })?.id;
        });
        expect(database.grants.get(`${EntityType.SetList}:${list?.id}`)).toBeUndefined();
    });

    it("refuses a member who administers no group", async () => {
        const { routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleCreateSetList(createRequest({ name: "Meins" }, memberUserId), res);

        expect(captured.status).toBe(403);
    });

    it("refuses a request without a session", async () => {
        const { routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleCreateSetList(createRequest({ name: "Anonym" }), res);

        expect(captured.status).toBe(403);
    });

    it("offers only the groups a list can be shared with", async () => {
        const { routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleListShareGroups(createGetRequest("/api?action=listShareGroups", adminUserId), res);

        expect((captured.body as { groups: Array<{ name: string; }> }).groups.map((group) => {
            return group.name;
        })).toEqual(["Bateria", "Fremd", "Gäste"]);
    });

    it("lets a list carry a name a tag of the catalogue already uses", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleCreateSetList(createRequest({ name: "Bateria Internal" }, ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(database.tags.filter((entry) => {
            return entry.name === "Bateria Internal";
        })).toHaveLength(2);
    });

    it("allows a name another owner scope already uses", async () => {
        const { database, routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleCreateSetList(createRequest({ name: "Groovy" }, ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(database.tags.filter((entry) => {
            return entry.name === "Groovy";
        })).toHaveLength(2);
    });
});

describe("set list routes — listing", () => {
    it("shows a granted group's members the list and their readable member count", async () => {
        const { database, routes } = setup();
        seedList(database, "Auftritt", memberGroupId, [scoreId, otherScoreId], { groups: [memberGroupId] });
        database.seedGrants(EntityType.Score, otherScoreId, foreignUserId);
        const { res, captured } = createResponse();

        await routes.handleListSetLists(createRequest({}, memberUserId), res);

        expect(captured.status).toBe(200);
        const body = captured.body as { setLists: Array<{ name: string; memberCount: number; editable: boolean; }>; };
        expect(body.setLists).toHaveLength(1);
        expect(body.setLists[0]).toMatchObject({ name: "Auftritt", memberCount: 1, editable: false });
    });

    it("shows a list granted to the caller's group, read-only", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId], { groups: [foreignGroupId] });
        const { res, captured } = createResponse();

        await routes.handleListSetLists(createRequest({}, foreignUserId), res);

        const body = captured.body as { setLists: Array<{ id: PortableId; editable: boolean; }>; };
        expect(body.setLists.map((list) => {
            return list.id;
        })).toEqual([seeded.id]);
        expect(body.setLists[0].editable).toBe(false);
    });

    it("hides the list from a group it is not shared with", async () => {
        const { database, routes } = setup();
        seedList(database, "Auftritt", memberGroupId, [scoreId]);
        const { res, captured } = createResponse();

        await routes.handleListSetLists(createRequest({}, foreignUserId), res);

        expect((captured.body as { setLists: unknown[]; }).setLists).toEqual([]);
    });

    it("shows nothing to a visitor, not even a list granted to a group", async () => {
        const { database, routes } = setup();
        seedList(database, "Auftritt", memberGroupId, [scoreId], { groups: [foreignGroupId] });
        const { res, captured } = createResponse();

        await routes.handleListSetLists(createRequest({}), res);

        const body = captured.body as { setLists: unknown[]; canCreate: boolean; readableScoreCount: number; };
        expect(body.setLists).toEqual([]);
        expect(body.canCreate).toBe(false);
        expect(body.readableScoreCount).toBe(0);
    });

    it("shows every list to an administrator and marks them all as changeable", async () => {
        const { database, routes } = setup();
        seedList(database, "Admin Set", undefined);
        seedList(database, "Gruppen Set", memberGroupId);
        const { res, captured } = createResponse();

        await routes.handleListSetLists(createRequest({}, adminUserId), res);

        const body = captured.body as { setLists: Array<{ editable: boolean; }>; };
        expect(body.setLists).toHaveLength(2);
        expect(body.setLists.every((list) => {
            return list.editable;
        })).toBe(true);
    });
});

describe("set list routes — reading", () => {
    it("returns the members in the saved order, with their tags and access", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [otherScoreId, scoreId],
            { groups: [memberGroupId] });
        const { res, captured } = createResponse();

        await routes.handleGetSetList(createRequest({ id: seeded.id }, memberUserId), res);

        expect(captured.status).toBe(200);
        const body = captured.body as {
            name: string; memberCount: number; scores: Array<{ id: PortableId; tagIds: PortableId[]; }>;
        };
        expect(body.name).toBe("Auftritt");
        expect(body.memberCount).toBe(2);
        expect(body.scores.map((entry) => {
            return entry.id;
        })).toEqual([otherScoreId, scoreId]);
        expect(body.scores[1].tagIds).toContain(seeded.tagId);
    });

    it("returns the intersection with the manual filter and keeps the unfiltered count", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [otherScoreId, scoreId],
            { groups: [memberGroupId] });
        database.scoreTags.push({ scoreId, tagId: memberTagId });
        const { res, captured } = createResponse();

        await routes.handleGetSetList(createRequest({ id: seeded.id, groups: [{ tags: [memberTagId] }] },
            memberUserId), res);

        const body = captured.body as { memberCount: number; scores: Array<{ id: PortableId; }>; };
        expect(body.scores.map((entry) => {
            return entry.id;
        })).toEqual([scoreId]);
        expect(body.memberCount).toBe(2);
    });

    it("leaves out a member the caller cannot read", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [otherScoreId, scoreId],
            { groups: [memberGroupId] });
        database.seedGrants(EntityType.Score, otherScoreId, foreignUserId);
        const { res, captured } = createResponse();

        await routes.handleGetSetList(createRequest({ id: seeded.id }, memberUserId), res);

        const body = captured.body as { scores: Array<{ id: PortableId; }>; };
        expect(body.scores.map((entry) => {
            return entry.id;
        })).toEqual([scoreId]);
    });

    it("reports elements and the order of both kinds of entries", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [otherScoreId, scoreId]);
        const element = database.seedElement(seeded.id, 15, "Ansage", 90);
        const { res, captured } = createResponse();

        await routes.handleGetSetList(createRequest({ id: seeded.id }, ownerUserId), res);

        expect(captured.status).toBe(200);
        const body = captured.body as {
            scores: Array<{ id: PortableId; }>;
            elements: Array<{ id: PortableId; note?: string; durationSeconds?: number; }>;
            order: Array<{ kind: string; id: PortableId; }>;
        };
        expect(body.scores.map((entry) => {
            return entry.id;
        })).toEqual([otherScoreId, scoreId]);
        expect(body.elements).toEqual([{ id: element.id, note: "Ansage", durationSeconds: 90 }]);
        expect(body.order).toEqual([
            { kind: "score", id: otherScoreId }, { kind: "element", id: element.id }, { kind: "score", id: scoreId },
        ]);
    });

    it("answers a list the caller cannot select as not found", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId]);
        const { res, captured } = createResponse();

        await routes.handleGetSetList(createRequest({ id: seeded.id }, foreignUserId), res);

        expect(captured.status).toBe(404);
    });

    it("rejects a manual filter that names a tag no longer known", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId], { groups: [memberGroupId] });
        const { res, captured } = createResponse();

        await routes.handleGetSetList(createRequest({ id: seeded.id, groups: [{ tags: [unknownTagId] }] },
            memberUserId), res);

        expect(captured.status).toBe(409);
        expect((captured.body as { filterProblem: number; }).filterProblem).toBe(TagFilterProblem.UnavailableTag);
    });

    it("rejects a manual filter that names a tag the caller cannot use", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId], { groups: [memberGroupId] });
        const { res, captured } = createResponse();

        await routes.handleGetSetList(createRequest({ id: seeded.id, groups: [{ tags: [foreignTagId] }] },
            memberUserId), res);

        expect(captured.status).toBe(409);
        expect((captured.body as { filterProblem: number; }).filterProblem).toBe(TagFilterProblem.NotUsable);
    });
});

describe("set list routes — renaming", () => {
    it("renames the tag with the list and bumps the revision", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId);
        const { res, captured } = createResponse();

        await routes.handleUpdateSetList(createRequest({ id: seeded.id, revision: 1, name: "Konzert" },
            ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(database.tags.find((entry) => {
            return entry.id === seeded.tagId;
        })?.name).toBe("Konzert");
        expect(database.setLists[0].revision).toBe(2);
    });

    it("refuses a rename by a member", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId);
        const { res, captured } = createResponse();

        await routes.handleUpdateSetList(createRequest({ id: seeded.id, revision: 1, name: "Konzert" },
            memberUserId), res);

        expect(captured.status).toBe(403);
    });

    it("refuses an edit that builds on an outdated revision", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId);
        database.setLists[0].revision = 3;
        const { res, captured } = createResponse();

        await routes.handleUpdateSetList(createRequest({ id: seeded.id, revision: 1, name: "Konzert" },
            ownerUserId), res);

        expect(captured.status).toBe(409);
        expect((captured.body as { conflict: boolean; }).conflict).toBe(true);
    });

    it("refuses a name the owner scope already holds", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId);
        const { res, captured } = createResponse();

        await routes.handleUpdateSetList(createRequest({
            id: seeded.id, revision: 1, name: "Bateria Internal",
        }, ownerUserId), res);

        expect(captured.status).toBe(409);
    });
});

describe("set list routes — deleting", () => {
    it("removes the tag, its assignments, the list, its order and its access rows", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId], { groups: [foreignGroupId] });
        const { res, captured } = createResponse();

        await routes.handleDeleteSetList(createRequest({ id: seeded.id }, ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(database.tags.some((entry) => {
            return entry.id === seeded.tagId;
        })).toBe(false);
        expect(database.setLists).toHaveLength(0);
        expect(database.scoreTags.some((entry) => {
            return entry.tagId === seeded.tagId;
        })).toBe(false);
        expect(database.entries).toHaveLength(0);
        expect(database.grants.get(`setlist:${seeded.id}`)).toBeUndefined();
    });

    it("refuses a delete by a member", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId);
        const { res, captured } = createResponse();

        await routes.handleDeleteSetList(createRequest({ id: seeded.id }, memberUserId), res);

        expect(captured.status).toBe(403);
        expect(database.setLists).toHaveLength(1);
    });
});

describe("set list routes — membership through the tag", () => {
    it("appends a newly tagged score and bumps the revision", async () => {
        const { database, tags } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId]);
        const { res, captured } = createResponse();

        await tags.handleAssignTag(createRequest({ scoreId: otherScoreId, tagId: seeded.tagId }, ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(storedOrder(database, seeded.id)).toEqual([scoreId, otherScoreId]);
        expect(database.setLists[0].revision).toBe(2);
    });

    it("keeps the position when the tag is assigned twice", async () => {
        const { database, tags } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId, otherScoreId]);
        const { res, captured } = createResponse();

        await tags.handleAssignTag(createRequest({ scoreId, tagId: seeded.tagId }, ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(storedOrder(database, seeded.id)).toEqual([scoreId, otherScoreId]);
        expect(database.setLists[0].revision).toBe(1);
    });

    it("drops the position when the tag comes off", async () => {
        const { database, tags } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId, otherScoreId]);
        const { res, captured } = createResponse();

        await tags.handleUnassignTag(createRequest({ scoreId, tagId: seeded.tagId }, ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(storedOrder(database, seeded.id)).toEqual([otherScoreId]);
        expect(database.scoreTags.some((entry) => {
            return entry.scoreId === scoreId && entry.tagId === seeded.tagId;
        })).toBe(false);
    });

    it("appends a score again after it lost the tag", async () => {
        const { database, tags } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId, otherScoreId]);
        await tags.handleUnassignTag(createRequest({ scoreId, tagId: seeded.tagId }, ownerUserId),
            createResponse().res);
        const { res, captured } = createResponse();

        await tags.handleAssignTag(createRequest({ scoreId, tagId: seeded.tagId }, ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(storedOrder(database, seeded.id)).toEqual([otherScoreId, scoreId]);
    });

    it("answers 404 for the tag of a list the caller may not read", async () => {
        const { database, tags } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId]);
        const { res, captured } = createResponse();

        await tags.handleAssignTag(createRequest({ scoreId: otherScoreId, tagId: seeded.tagId }, memberUserId), res);

        expect(captured.status).toBe(404);
        expect(storedOrder(database, seeded.id)).toEqual([scoreId]);
    });

    it("refuses an assignment by a group the list is shared with", async () => {
        const { database, tags } = setup();

        // The tag lives in the catalogue of another group; the caller reaches the list through its grant, read-only.
        const seeded = seedList(database, "Fremder Auftritt", foreignGroupId, [scoreId],
            { groups: [memberGroupId] });
        const { res, captured } = createResponse();

        await tags.handleAssignTag(createRequest({ scoreId: otherScoreId, tagId: seeded.tagId }, memberUserId), res);

        expect(captured.status).toBe(403);
        expect(storedOrder(database, seeded.id)).toEqual([scoreId]);
    });

    it("refuses taking the tag off for a group the list is shared with", async () => {
        const { database, tags } = setup();
        const seeded = seedList(database, "Fremder Auftritt", foreignGroupId, [scoreId, otherScoreId],
            { groups: [memberGroupId] });
        const { res, captured } = createResponse();

        await tags.handleUnassignTag(createRequest({ scoreId: otherScoreId, tagId: seeded.tagId }, memberUserId),
            res);

        expect(captured.status).toBe(403);
        expect(storedOrder(database, seeded.id)).toEqual([scoreId, otherScoreId]);
    });

    it("deletes the list when its tag is deleted", async () => {
        const { database, tags } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId]);
        const { res, captured } = createResponse();

        await tags.handleDeleteTag(createRequest({ id: seeded.tagId }, ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(database.setLists).toHaveLength(0);
        expect(database.scoreTags.some((entry) => {
            return entry.tagId === seeded.tagId;
        })).toBe(false);
    });

    it("renames the list when its tag is renamed", async () => {
        const { database, tags } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId]);
        const { res, captured } = createResponse();

        await tags.handleUpdateTag(createRequest({ id: seeded.tagId, name: "Konzert" }, ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(database.setLists[0].revision).toBe(2);
        expect(database.tags.find((entry) => {
            return entry.id === seeded.tagId;
        })?.name).toBe("Konzert");
    });

    it("marks the tag as a set-list tag in the tag catalogue", async () => {
        const { database, tags } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId);
        const { res, captured } = createResponse();

        // The owner is the caller who reaches the list's tag; a member of no granted group does not.
        await tags.handleListTags(createRequest({}, ownerUserId), res);

        const body = captured.body as { tags: Array<{ id: PortableId; setListId?: PortableId; }>; };
        expect(body.tags.find((tag) => {
            return tag.id === seeded.tagId;
        })?.setListId).toBe(seeded.id);
        expect(database.tags).toBeDefined();
    });
});

/**
 * @param scoreIdValue The score a place of the order stands for.
 *
 * @returns That place, as the routes report and expect it.
 */
const scoreKey = (scoreIdValue: PortableId): { kind: SetListEntryKind; id: PortableId; } => {
    return { kind: SetListEntryKind.Score, id: scoreIdValue };
};

describe("set list routes — elements", () => {
    it("inserts an element above the entry it was dropped on and shifts the later entries", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId, otherScoreId], { groups: [] });
        const { res, captured } = createResponse();

        await routes.handleAddSetListElement(createRequest({
            id: seeded.id, before: scoreKey(otherScoreId), note: "Ansage", durationSeconds: 90,
        }, ownerUserId), res);

        const body = captured.body as { success?: boolean; id?: PortableId; revision?: number; };
        expect(captured.status).toBe(200);
        expect(body.id).toMatch(/^[A-Za-z0-9_-]{16}$/);
        expect(PortableIds.parsePortableId(body.id ?? "")).toBe(body.id);
        expect(body.revision).toBe(2);
        expect(storedKeys(database, seeded.id)).toEqual([
            `score:${scoreId}`, `element:${body.id}`, `score:${otherScoreId}`,
        ]);
        expect(database.entries.find((entry) => {
            return entry.id === body.id;
        })).toMatchObject({ note: "Ansage", durationSeconds: 90 });
    });

    it("appends an element that names no entry", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId, otherScoreId]);
        const { res, captured } = createResponse();

        await routes.handleAddSetListElement(createRequest({
            id: seeded.id, note: "Zugabe", durationSeconds: 120,
        }, ownerUserId), res);

        const body = captured.body as { id?: PortableId; };
        expect(captured.status).toBe(200);
        expect(storedKeys(database, seeded.id)).toEqual([
            `score:${scoreId}`, `score:${otherScoreId}`, `element:${body.id}`,
        ]);
    });

    it("answers a key the list does not hold as not found", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId]);
        const { res, captured } = createResponse();

        await routes.handleAddSetListElement(createRequest({
            id: seeded.id, before: scoreKey(otherScoreId), note: "Ansage",
        }, ownerUserId), res);

        expect(captured.status).toBe(404);
        expect(storedKeys(database, seeded.id)).toEqual([`score:${scoreId}`]);
    });

    it("refuses an element with a malformed place and an over-long note", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId]);

        const malformed = createResponse();
        await routes.handleAddSetListElement(createRequest({
            id: seeded.id, before: { kind: "entry", id: scoreId }, note: "Ansage",
        }, ownerUserId), malformed.res);
        expect(malformed.captured.status).toBe(400);

        const tooLong = createResponse();
        await routes.handleAddSetListElement(createRequest({
            id: seeded.id, note: "x".repeat(setListEntryNoteLimit + 1),
        }, ownerUserId), tooLong.res);
        expect(tooLong.captured.status).toBe(400);
        expect(storedKeys(database, seeded.id)).toEqual([`score:${scoreId}`]);
    });

    it("refuses an element inserted by a member who may only select the list", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId], { groups: [memberGroupId] });
        const { res, captured } = createResponse();

        await routes.handleAddSetListElement(createRequest({
            id: seeded.id, before: scoreKey(scoreId), note: "Ansage",
        }, memberUserId), res);

        expect(captured.status).toBe(403);
        expect(storedKeys(database, seeded.id)).toEqual([`score:${scoreId}`]);
    });

    it("removes an element and bumps the revision", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId]);
        const element = database.seedElement(seeded.id, 20, "Ansage", 60);
        const { res, captured } = createResponse();

        await routes.handleDeleteSetListElement(createRequest({
            id: seeded.id, entryId: element.id,
        }, ownerUserId), res);

        expect(captured.status).toBe(200);
        expect((captured.body as { revision: number; }).revision).toBe(2);
        expect(storedKeys(database, seeded.id)).toEqual([`score:${scoreId}`]);
    });

    it("refuses to remove a score row through the element route", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId]);
        const row = database.entries[0];
        const { res, captured } = createResponse();

        await routes.handleDeleteSetListElement(createRequest({
            id: seeded.id, entryId: row.id,
        }, ownerUserId), res);

        expect(captured.status).toBe(404);
        expect(storedKeys(database, seeded.id)).toEqual([`score:${scoreId}`]);
    });

    it("refuses a delete by a member who may only select the list", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId], { groups: [memberGroupId] });
        const element = database.seedElement(seeded.id, 20, "Ansage", 60);
        const { res, captured } = createResponse();

        await routes.handleDeleteSetListElement(createRequest({
            id: seeded.id, entryId: element.id,
        }, memberUserId), res);

        expect(captured.status).toBe(403);
        expect(storedKeys(database, seeded.id)).toEqual([`score:${scoreId}`, `element:${element.id}`]);
    });
});

describe("set list routes — ordering", () => {
    it("stores the order the caller submits and bumps the revision", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId, otherScoreId]);
        const { res, captured } = createResponse();

        await routes.handleReorderSetList(createRequest({
            id: seeded.id, revision: 1, order: [scoreKey(otherScoreId), scoreKey(scoreId)],
        }, ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(storedOrder(database, seeded.id)).toEqual([otherScoreId, scoreId]);
        expect(database.setLists[0].revision).toBe(2);
    });

    it("moves an element with the scores around it", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId, otherScoreId]);
        const element = database.seedElement(seeded.id, 2, "Ansage", 60);
        const { res, captured } = createResponse();

        await routes.handleReorderSetList(createRequest({
            id: seeded.id,
            revision: 1,
            order: [scoreKey(otherScoreId), scoreKey(scoreId), { kind: SetListEntryKind.Element, id: element.id }],
        }, ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(storedKeys(database, seeded.id)).toEqual([
            `score:${otherScoreId}`, `score:${scoreId}`, `element:${element.id}`,
        ]);
    });

    it("keeps the place of a member the caller cannot read", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId, otherScoreId]);
        database.seedGrants(EntityType.Score, otherScoreId, foreignUserId);
        const { res, captured } = createResponse();

        await routes.handleReorderSetList(createRequest({ id: seeded.id, revision: 1, order: [scoreKey(scoreId)] },
            ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(storedOrder(database, seeded.id)).toEqual([scoreId, otherScoreId]);
    });

    it("refuses an order that leaves out a visible member", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId, otherScoreId]);
        const { res, captured } = createResponse();

        await routes.handleReorderSetList(createRequest({ id: seeded.id, revision: 1, order: [scoreKey(scoreId)] },
            ownerUserId), res);

        expect(captured.status).toBe(409);
        expect(storedOrder(database, seeded.id)).toEqual([scoreId, otherScoreId]);
    });

    it("refuses an order by a member who may only select the list", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId, otherScoreId]);
        const { res, captured } = createResponse();

        await routes.handleReorderSetList(createRequest({
            id: seeded.id, revision: 1, order: [scoreKey(otherScoreId), scoreKey(scoreId)],
        }, memberUserId), res);

        expect(captured.status).toBe(403);
    });

    it("refuses an order that builds on an outdated revision", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId, otherScoreId]);
        database.setLists[0].revision = 4;
        const { res, captured } = createResponse();

        await routes.handleReorderSetList(createRequest({
            id: seeded.id, revision: 1, order: [scoreKey(otherScoreId), scoreKey(scoreId)],
        }, ownerUserId), res);

        expect(captured.status).toBe(409);
        expect((captured.body as { conflict: boolean; }).conflict).toBe(true);
    });
});

describe("set list routes — cross-session", () => {
    it("shows the order one owner saved to every member of the shared group", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId, otherScoreId],
            { groups: [memberGroupId] });

        const reorder = createResponse();
        await routes.handleReorderSetList(createRequest({
            id: seeded.id, revision: 1, order: [scoreKey(otherScoreId), scoreKey(scoreId)],
        }, ownerUserId), reorder.res);
        expect(reorder.captured.status).toBe(200);

        const { res, captured } = createResponse();
        await routes.handleGetSetList(createRequest({ id: seeded.id }, memberUserId), res);

        const body = captured.body as {
            scores: Array<{ id: PortableId; }>;
            order: Array<{ kind: string; id: PortableId; }>;
        };
        expect(body.scores.map((entry) => {
            return entry.id;
        })).toEqual([otherScoreId, scoreId]);
        expect(body.order).toEqual([{ kind: "score", id: otherScoreId }, { kind: "score", id: scoreId }]);
    });

    it("appends a new match after the saved positions for both sessions", async () => {
        const { database, routes, tags } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId, otherScoreId],
            { groups: [memberGroupId] });
        const newScoreId = testPortableId(3);
        database.scores.push({ id: newScoreId, name: "Coco" });
        database.seedGrants(EntityType.Score, newScoreId, null, [memberGroupId]);

        await tags.handleAssignTag(createRequest({ scoreId: newScoreId, tagId: seeded.tagId }, ownerUserId),
            createResponse().res);

        for (const userId of [ownerUserId, memberUserId]) {
            const { res, captured } = createResponse();
            await routes.handleGetSetList(createRequest({ id: seeded.id }, userId), res);

            const body = captured.body as { scores: Array<{ id: PortableId; }>; };
            expect(body.scores.map((entry) => {
                return entry.id;
            })).toEqual([scoreId, otherScoreId, newScoreId]);
        }
    });

    it("returns the exact intersection of OR groups while the saved order stays", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId, otherScoreId],
            { groups: [memberGroupId] });
        database.scoreTags.push({ scoreId, tagId: memberTagId });
        const newScoreId = testPortableId(3);
        database.scores.push({ id: newScoreId, name: "Coco" });
        database.seedGrants(EntityType.Score, newScoreId, null, [memberGroupId]);
        database.scoreTags.push({ scoreId: newScoreId, tagId: memberTagId });

        const { res, captured } = createResponse();
        await routes.handleGetSetList(createRequest({
            id: seeded.id, groups: [{ tags: [memberTagId] }, { text: "Bateria" }],
        }, ownerUserId), res);

        // The tag matches one member, the title another, and the score outside the list fulfils the tag as well.
        const body = captured.body as {
            memberCount: number;
            scores: Array<{ id: PortableId; }>;
            order: Array<{ kind: string; id: PortableId; }>;
        };
        expect(body.scores.map((entry) => {
            return entry.id;
        })).toEqual([scoreId, otherScoreId]);
        expect(body.order).toEqual([{ kind: "score", id: scoreId }, { kind: "score", id: otherScoreId }]);
        expect(body.memberCount).toBe(2);
        expect(storedOrder(database, seeded.id)).toEqual([scoreId, otherScoreId]);
    });

    it("hides a member that lost read access and restores its place with the access", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId, otherScoreId],
            { groups: [memberGroupId] });
        database.seedGrants(EntityType.Score, scoreId, foreignUserId);

        const hidden = createResponse();
        await routes.handleGetSetList(createRequest({ id: seeded.id }, memberUserId), hidden.res);

        const hiddenBody = hidden.captured.body as {
            memberCount: number;
            scores: Array<{ id: PortableId; name: string; }>;
            order: Array<{ kind: string; id: PortableId; }>;
        };
        expect(hiddenBody.scores.map((entry) => {
            return entry.id;
        })).toEqual([otherScoreId]);
        expect(hiddenBody.order).toEqual([{ kind: "score", id: otherScoreId }]);
        expect(hiddenBody.memberCount).toBe(1);
        expect(JSON.stringify(hidden.captured.body)).not.toContain("Samba");

        database.seedGrants(EntityType.Score, scoreId, null, [memberGroupId]);

        const restored = createResponse();
        await routes.handleGetSetList(createRequest({ id: seeded.id }, memberUserId), restored.res);

        const restoredBody = restored.captured.body as { scores: Array<{ id: PortableId; }>; };
        expect(restoredBody.scores.map((entry) => {
            return entry.id;
        })).toEqual([scoreId, otherScoreId]);
        expect(storedOrder(database, seeded.id)).toEqual([scoreId, otherScoreId]);
    });

    it("keeps the tag catalogue from a visitor without a session", async () => {
        const { tags } = setup();
        const { res, captured } = createResponse();

        await tags.handleListTags(createRequest({}), res);

        expect(captured.status).toBe(200);
        expect((captured.body as { tags: unknown[]; }).tags).toEqual([]);
    });

    it("shows a World-readable score to a visitor without its tags", async () => {
        const { database, tags } = setup();
        const publicScoreId = testPortableId(3);
        database.scores.push({ id: publicScoreId, name: "Öffentlich" });
        database.seedGrants(EntityType.Score, publicScoreId, null, [worldGroupId]);
        database.scoreTags.push({ scoreId: publicScoreId, tagId: vocabularyTagId });
        const { res, captured } = createResponse();

        await tags.handleListScores(createRequest({ groups: [] }), res);

        const body = captured.body as { scores: Array<{ id: PortableId; tagIds: PortableId[]; }> };
        const listed = body.scores.find((entry) => {
            return entry.id === publicScoreId;
        });
        expect(listed).toBeDefined();
        expect(listed?.tagIds).toEqual([]);
    });
});

describe("set list sharing", () => {
    it("grants a group write access and bumps the revision", async () => {
        const { database, admin } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId);
        const { res, captured } = createResponse();

        await admin.handleSetPermissions(createRequest({
            entityType: "setlist",
            entityId: seeded.id,
            revision: 1,
            addGroups: [{ groupId: foreignGroupId, writable: true }],
        }, ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(database.grants.get(`setlist:${seeded.id}`)?.get(foreignGroupId)).toBe(true);
        expect(database.setLists[0].revision).toBe(2);
    });

    it("refuses sharing with a group that already holds a list of that name", async () => {
        const { database, admin } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId);
        seedList(database, "Auftritt", undefined, [], { ownerId: foreignUserId, groups: [foreignGroupId] });
        const { res, captured } = createResponse();

        await admin.handleSetPermissions(createRequest({
            entityType: "setlist",
            entityId: seeded.id,
            revision: 1,
            addGroups: [{ groupId: foreignGroupId, writable: false }],
        }, ownerUserId), res);

        expect(captured.status).toBe(409);
        expect(database.grants.get(`setlist:${seeded.id}`)?.size).toBe(0);
        expect(database.setLists[0].revision).toBe(1);
    });

    it("lets the same name into a group that holds no list of it yet", async () => {
        const { database, admin } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId);
        seedList(database, "Auftritt", undefined, [], { ownerId: foreignUserId, groups: [otherGroupId] });
        const { res, captured } = createResponse();

        await admin.handleSetPermissions(createRequest({
            entityType: "setlist",
            entityId: seeded.id,
            revision: 1,
            addGroups: [{ groupId: foreignGroupId, writable: false }],
        }, ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(database.grants.get(`setlist:${seeded.id}`)?.get(foreignGroupId)).toBe(false);
    });

    it("never shares with the World group", async () => {
        const { database, admin } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId);
        const { res, captured } = createResponse();

        await admin.handleSetPermissions(createRequest({
            entityType: "setlist",
            entityId: seeded.id,
            revision: 1,
            addGroups: [{ groupId: worldGroupId, writable: false }],
        }, ownerUserId), res);

        expect(captured.status).toBe(400);
        expect(database.grants.get(`setlist:${seeded.id}`)?.size).toBe(0);
        expect(database.setLists[0].revision).toBe(1);
    });

    it("refuses a share change by a member of the owning group", async () => {
        const { database, admin } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId);
        const { res, captured } = createResponse();

        await admin.handleSetPermissions(createRequest({
            entityType: "setlist",
            entityId: seeded.id,
            addGroups: [{ groupId: foreignGroupId, writable: false }],
        }, memberUserId), res);

        expect(captured.status).toBe(403);
    });

    it("refuses a stale share change", async () => {
        const { database, admin } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId);
        database.setLists[0].revision = 5;
        const { res, captured } = createResponse();

        await admin.handleSetPermissions(createRequest({
            entityType: "setlist",
            entityId: seeded.id,
            revision: 1,
            addGroups: [{ groupId: foreignGroupId, writable: false }],
        }, ownerUserId), res);

        expect(captured.status).toBe(409);
    });

    it("reports the group grants to somebody who may edit the list", async () => {
        const { database, admin } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [],
            { groups: [{ groupId: foreignGroupId, writable: false }] });
        const { res, captured } = createResponse();

        await admin.handleGetPermissions(createGetRequest(
            `/api?action=getPermissions&entityType=setlist&entityId=${seeded.id}`, ownerUserId), res);

        const body = captured.body as {
            permission: { groups: Array<{ groupId: PortableId; writable: boolean; }>; };
        };
        expect(body.permission.groups).toEqual([{ groupId: foreignGroupId, writable: false }]);
    });

    it("lets a group with read access select the list but not change it", async () => {
        const { database, routes } = setup();
        const seeded = seedList(database, "Auftritt", memberGroupId, [scoreId], { groups: [foreignGroupId] });
        const { res, captured } = createResponse();

        await routes.handleGetSetList(createRequest({ id: seeded.id }, foreignUserId), res);

        expect(captured.status).toBe(200);
        expect((captured.body as { editable: boolean; }).editable).toBe(false);
    });
});

describe("score sharing and the demo catalog", () => {
    const demoSetup = (): IRoutes => {
        const routes = setup();
        routes.database.seedGrants(EntityType.Score, scoreId, ownerUserId, [worldGroupId, memberGroupId]);
        routes.database.scoreTags.push({ scoreId, tagId: builtInTagIds.demo });

        return routes;
    };

    it("keeps World read access while the score carries the demo tag", async () => {
        const { database, admin } = demoSetup();
        const { res, captured } = createResponse();

        await admin.handleSetPermissions(createRequest({
            entityType: "score",
            entityId: scoreId,
            removeGroups: [{ groupId: worldGroupId }],
        }, ownerUserId), res);

        expect(captured.status).toBe(409);
        expect((captured.body as { error: string; }).error).toContain("Remove its Demo tag");
        expect(database.grants.get(`score:${scoreId}`)?.has(worldGroupId)).toBe(true);
    });

    it("still removes other groups from a demo score", async () => {
        const { database, admin } = demoSetup();
        const { res, captured } = createResponse();

        await admin.handleSetPermissions(createRequest({
            entityType: "score",
            entityId: scoreId,
            removeGroups: [{ groupId: memberGroupId }],
        }, ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(database.grants.get(`score:${scoreId}`)?.has(memberGroupId)).toBe(false);
        expect(database.grants.get(`score:${scoreId}`)?.has(worldGroupId)).toBe(true);
    });

    it("removes World read access from a score outside the demo catalog", async () => {
        const { database, admin } = setup();
        database.seedGrants(EntityType.Score, scoreId, ownerUserId, [worldGroupId]);
        const { res, captured } = createResponse();

        await admin.handleSetPermissions(createRequest({
            entityType: "score",
            entityId: scoreId,
            removeGroups: [{ groupId: worldGroupId }],
        }, ownerUserId), res);

        expect(captured.status).toBe(200);
        expect(database.grants.get(`score:${scoreId}`)?.has(worldGroupId)).toBe(false);
    });
});
