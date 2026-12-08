/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { Readable } from "node:stream";
import { type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
    Archive, ArchiveSection, type IArchiveDocument, type IArchiveInput, type IArchiveSections,
} from "../../src/server/archive/Archive.js";
import { ArchiveErrorCode } from "../../src/server/archive/ArchiveFormatError.js";
import { ArchivePlan, ArchiveOperation, type IArchivePlan } from "../../src/server/archive/ArchivePlan.js";
import { ArchiveRoutes } from "../../src/server/archive/ArchiveRoutes.js";
import { ArchiveValidation } from "../../src/server/archive/ArchiveValidation.js";
import { Auth } from "../../src/server/Auth.js";
import { builtInGroupIds, builtInInstrumentIds } from "../../src/core/BuiltInIds.js";
import { RequestContext } from "../../src/server/RequestContext.js";
import { type IServerConfig } from "../../src/server/config.js";
import {
    DatabaseEngine, type DbRead, type DbRow, type IDatabaseAdapter, type IDbExecuteResult, type IDbTransaction,
    type ITestConnectionResult,
} from "../../src/server/database.js";
import { type PortableId } from "../../src/supplement/PortableIds.js";
import { testPortableId } from "../portable-id.js";

const id = testPortableId;

const adminUserId = id(101);
const bateriaGroupId = id(201);
const instrumentTagId = id(301);
const setListTagId = id(302);
const collectionTagId = id(303);
const sambaScoreId = id(401);
const rockScoreId = id(402);
const repertoireListId = id(501);
const elementEntryId = id(602);

const config: IServerConfig = {
    host: "127.0.0.1",
    port: 3100,
    database: { engine: DatabaseEngine.MySQL, host: "", port: 0, database: "", user: "", password: "" },
    soundLibPath: "",
    registration: { enabled: false },
    mail: { host: "", port: 587, secure: false, user: "", password: "", from: "" },
};

const fixtureDocument = (): IArchiveDocument => {
    return Archive.parse(readFileSync(resolve("tests", "fixtures", "archives", "installation-v1.json"), "utf-8"));
};

const builtInGroups = (): DbRow[] => {
    return [
        { id: builtInGroupIds.admins, name: "Admins", description: null, colorIndex: 0 },
        { id: builtInGroupIds.world, name: "World", description: null, colorIndex: 11 },
    ];
};

/** A target that holds nothing but the built-in groups, so a full preview creates everything. */
class FakePlanDatabase implements IDatabaseAdapter {
    public isAdmin = true;

    public readonly tables: Record<string, DbRow[]> = {
        groups: builtInGroups(),
        scores: [],
        instruments: [],
        tags: [],
        scoreTags: [],
        setLists: [],
        setListEntries: [],
        entityGroups: [],
    };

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

    public query<T extends DbRow = DbRow>(sql: string): Promise<T[]> {
        if (sql.includes("COUNT(*) AS cnt")) {
            return Promise.resolve([{ cnt: this.isAdmin ? 1 : 0 }] as unknown as T[]);
        }

        const table = FakePlanDatabase.tableOf(sql);

        return Promise.resolve((this.tables[table] ?? []) as unknown as T[]);
    }

    public withConsistentRead<T>(work: (read: DbRead) => Promise<T>): Promise<T> {
        return work(<R extends DbRow = DbRow>(sql: string) => {
            return this.query<R>(sql);
        });
    }

    public withTransaction<T>(work: (transaction: IDbTransaction) => Promise<T>): Promise<T> {
        return work({
            query: <R extends DbRow = DbRow>(sql: string) => {
                return this.query<R>(sql);
            },
            execute: () => {
                return this.execute();
            },
        });
    }

    public execute(): Promise<IDbExecuteResult> {
        return Promise.resolve({ affectedRows: 0, insertId: 0 });
    }

    public insertReturningId(): Promise<IDbExecuteResult> {
        return Promise.resolve({ affectedRows: 0, insertId: 0 });
    }

    public executeMultiple(): Promise<void> {
        return Promise.resolve();
    }

    public executeTransaction(): Promise<void> {
        return Promise.resolve();
    }

    public shutdown(): Promise<void> {
        return Promise.resolve();
    }

    private static tableOf(sql: string): string {
        const match = /FROM\s+`?(\w+)`?/.exec(sql);

        switch (match?.[1]) {
            case "groups": {
                return "groups";
            }

            case "scores": {
                return "scores";
            }

            case "instruments": {
                return "instruments";
            }

            case "tags": {
                return "tags";
            }

            case "score_tags": {
                return "scoreTags";
            }

            case "set_lists": {
                return "setLists";
            }

            case "set_list_entries": {
                return "setListEntries";
            }

            case "entity_groups": {
                return "entityGroups";
            }

            default: {
                return "unknown";
            }
        }
    }
}

/**
 * @param document The archive whose content the target already holds.
 *
 * @returns Target rows that are identical to the archive, so every object can be reused.
 */
const targetFromDocument = (document: IArchiveDocument): Record<string, DbRow[]> => {
    const sections = document.sections;

    return {
        groups: [
            ...builtInGroups(),
            ...sections.groups.map((group) => {
                return {
                    id: group.id, name: group.name, description: group.description ?? null,
                    colorIndex: group.colorIndex,
                };
            }),
        ],
        scores: sections.scores.map((score) => {
            return { id: score.id, name: score.name, content: score.content, notes: score.notes ?? null };
        }),
        instruments: sections.instruments.map((instrument) => {
            return {
                id: instrument.id, name: instrument.name, description: instrument.description ?? null,
                imageUrl: instrument.imageUrl ?? null, articulations: instrument.articulations,
            };
        }),
        tags: sections.tags.map((tag) => {
            // A tag without an owner is one of the shared vocabulary, which the migration hands to the Admins group.
            return {
                id: tag.id, name: tag.name, colorIndex: tag.colorIndex,
                instrumentId: tag.instrumentId ?? null,
                ownerUserId: tag.userOwned === true ? adminUserId : null,
                ownerGroupId: tag.ownerGroupId ?? (tag.userOwned === true ? null : builtInGroupIds.admins),
            };
        }),
        scoreTags: sections.scoreTags.map((assignment) => {
            return { scoreId: assignment.scoreId, tagId: assignment.tagId };
        }),
        setLists: sections.setLists.map((list) => {
            return { id: list.id, tagId: list.tagId };
        }),
        setListEntries: sections.setListEntries.map((entry) => {
            return {
                id: entry.id, setListId: entry.setListId, kind: entry.kind, scoreId: entry.scoreId ?? null,
                position: entry.position, note: entry.note ?? null, icon: entry.icon ?? null,
                durationSeconds: entry.durationSeconds ?? null,
            };
        }),
        entityGroups: sections.grants.map((grant) => {
            return {
                entityType: grant.entityType, entityId: grant.entityId, groupId: grant.groupId,
                writable: grant.writable ? 1 : 0,
            };
        }),
    };
};

const databaseWith = (document: IArchiveDocument): FakePlanDatabase => {
    const database = new FakePlanDatabase();
    Object.assign(database.tables, targetFromDocument(document));

    return database;
};

const operationOf = (plan: IArchivePlan, section: ArchiveSection,
    archiveId: PortableId): ArchiveOperation | undefined => {
    return plan.objects.find((object) => {
        return object.section === section && object.id === archiveId;
    })?.operation;
};

const blockerCodes = (plan: IArchivePlan): string[] => {
    return plan.blockers.map((blocker) => {
        return blocker.code;
    });
};

const buildInput = (sections: IArchiveSections): IArchiveInput => {
    return {
        createdAt: "2026-12-01T00:00:00.000Z",
        generator: { name: Archive.generatorName, version: "test" },
        sections,
        externalDependencies: [],
        problems: [],
    };
};

const emptySections = (): IArchiveSections => {
    return {
        groups: [],
        scores: [],
        instruments: [],
        tags: [],
        scoreTags: [],
        setLists: [],
        setListEntries: [],
        grants: [],
    };
};

describe("Archive validation", () => {
    it("accepts the installation fixture", () => {
        const result = ArchiveValidation.validate(fixtureDocument());

        expect(result.blockers).toEqual([]);
        expect(result.model.scores.size).toBe(2);
        expect(result.model.setLists.size).toBe(1);
    });

    it("ignores matching built-in group records from older exports but blocks mismatched identities", () => {
        const sections = emptySections();
        sections.groups.push(
            { id: builtInGroupIds.admins, name: "Admins", colorIndex: 0 },
            { id: builtInGroupIds.world, name: "World", colorIndex: 11 },
            { id: id(701), name: "Admins", colorIndex: 0 },
            { id: builtInGroupIds.world, name: "Other", colorIndex: 0 },
        );

        const result = ArchiveValidation.validate(Archive.build(buildInput(sections)));

        expect(result.model.groups.size).toBe(0);
        expect(result.warnings.map((issue) => {
            return issue.objectId;
        })).toEqual([builtInGroupIds.admins, builtInGroupIds.world]);
        expect(result.blockers.map((issue) => {
            return issue.objectId;
        })).toEqual([id(701), builtInGroupIds.world]);
        expect(result.blockers.every((issue) => {
            return issue.code === "reserved-object";
        })).toBe(true);
    });

    it("blocks duplicate tag names in the importing account scope", () => {
        const sections = emptySections();
        sections.tags.push(
            { id: id(701), name: "Private", colorIndex: 1, userOwned: true },
            { id: id(702), name: "private", colorIndex: 2, userOwned: true },
        );

        const result = ArchiveValidation.validate(Archive.build(buildInput(sections)));

        expect(result.blockers.map((blocker) => {
            return blocker.code;
        })).toContain("duplicate-key");
    });

    it("blocks an unresolved owner group and a mismatched packed score identity", () => {
        const sections = emptySections();
        sections.tags.push({ id: id(701), name: "Orphan", colorIndex: 1, ownerGroupId: id(999) });
        sections.scores.push({
            id: id(703), name: "Score", content: JSON.stringify({ v: 8, p: [], k: [], s: id(999) }),
        });

        const result = ArchiveValidation.validate(Archive.build(buildInput(sections)));
        const codes = result.blockers.map((blocker) => {
            return blocker.code;
        });

        expect(codes).toContain("unresolved-reference");
        expect(codes).toContain("identity-mismatch");
    });

    it("blocks duplicate entry positions", () => {
        const sections = emptySections();
        sections.tags.push({ id: id(701), name: "List", colorIndex: 1, userOwned: true });
        sections.setLists.push({ id: id(702), tagId: id(701) });
        sections.setListEntries.push(
            { id: id(703), setListId: id(702), kind: "element", position: 10 },
            { id: id(704), setListId: id(702), kind: "element", position: 10 },
        );

        const result = ArchiveValidation.validate(Archive.build(buildInput(sections)));

        expect(result.blockers.map((blocker) => {
            return blocker.code;
        })).toContain("duplicate-key");
    });
});

describe("Archive planning", () => {
    it("creates everything in an empty target and names the deployment objects it binds", async () => {
        const document = fixtureDocument();
        const plan = await ArchivePlan.preview(new FakePlanDatabase(), adminUserId, document);

        expect(plan.blockers).toEqual([]);
        expect(operationOf(plan, ArchiveSection.Groups, bateriaGroupId)).toBe(ArchiveOperation.Create);
        expect(operationOf(plan, ArchiveSection.Scores, sambaScoreId)).toBe(ArchiveOperation.Create);
        expect(operationOf(plan, ArchiveSection.SetLists, repertoireListId)).toBe(ArchiveOperation.Create);
        expect(operationOf(plan, ArchiveSection.Tags, setListTagId)).toBe(ArchiveOperation.Create);
        expect(plan.reserved.map((binding) => {
            return binding.kind;
        })).toEqual(["group", "group", "instrument"]);
        expect(plan.ownerAccountId).toBe(adminUserId);
    });

    it("restores a tag of the shared vocabulary as a tag of the Admins group", async () => {
        const sections = emptySections();
        sections.tags = [{ id: collectionTagId, name: "Groovy", colorIndex: 1 }];
        const document = Archive.build(buildInput(sections));
        const plan = await ArchivePlan.preview(new FakePlanDatabase(), adminUserId, document);

        expect(plan.blockers).toEqual([]);
        expect(plan.warnings.map((issue) => {
            return issue.code;
        })).toContain("tag-owned-by-administrators");
        expect(operationOf(plan, ArchiveSection.Tags, collectionTagId)).toBe(ArchiveOperation.Create);
    });

    it("reuses objects that already exist identically", async () => {
        const document = fixtureDocument();
        const plan = await ArchivePlan.preview(databaseWith(document), adminUserId, document);

        expect(plan.blockers).toEqual([]);
        expect(plan.objects.every((object) => {
            return object.operation === ArchiveOperation.Reuse;
        })).toBe(true);
    });

    it("previews an older export containing the built-in groups against the original installation", async () => {
        const original = fixtureDocument();
        const sections = {
            ...original.sections,
            groups: [
                ...original.sections.groups,
                { id: builtInGroupIds.admins, name: "Admins", colorIndex: 0 },
                { id: builtInGroupIds.world, name: "World", colorIndex: 11 },
            ],
        };
        const document = Archive.build(buildInput(sections));
        const plan = await ArchivePlan.preview(databaseWith(original), adminUserId, document);

        expect(plan.blockers).toEqual([]);
        expect(plan.objects.every((object) => {
            return object.operation === ArchiveOperation.Reuse;
        })).toBe(true);
        expect(plan.warnings.filter((issue) => {
            return issue.code === "reserved-object-ignored";
        })).toHaveLength(2);
        expect(plan.reserved.filter((binding) => {
            return binding.kind === "group";
        }).map((binding) => {
            return binding.id;
        })).toEqual([builtInGroupIds.admins, builtInGroupIds.world]);
    });

    it("still blocks a restore when a referenced built-in group is missing from the destination", async () => {
        const document = fixtureDocument();
        const target = new FakePlanDatabase();
        target.tables.groups = [];

        const plan = await ArchivePlan.preview(target, adminUserId, document);

        expect(blockerCodes(plan)).toContain("reserved-missing");
    });

    it("blocks a matching ID with different content and a name that belongs to another object", async () => {
        const document = fixtureDocument();
        const conflicting = new FakePlanDatabase();
        conflicting.tables.scores = [{ id: sambaScoreId, name: "Changed", content: "changed", notes: null }];
        conflicting.tables.groups = [
            ...builtInGroups(),
            { id: id(999), name: "Bateria", description: null, colorIndex: 2 },
        ];

        const plan = await ArchivePlan.preview(conflicting, adminUserId, document);

        expect(blockerCodes(plan)).toContain("content-conflict");
        expect(blockerCodes(plan)).toContain("name-conflict");
    });

    it("binds an archived group to an existing one through an explicit mapping", async () => {
        const document = fixtureDocument();
        const target = new FakePlanDatabase();
        target.tables.groups = [
            ...builtInGroups(),
            { id: id(999), name: "Bateria", description: null, colorIndex: 2 },
        ];

        const plan = await ArchivePlan.preview(target, adminUserId, document, undefined, [{
            section: ArchiveSection.Groups, archiveId: bateriaGroupId, targetId: id(999),
        }]);

        expect(plan.blockers).toEqual([]);
        expect(operationOf(plan, ArchiveSection.Groups, bateriaGroupId)).toBe(ArchiveOperation.Map);
        expect(plan.objects.find((object) => {
            return object.section === ArchiveSection.Groups;
        })?.targetId).toBe(id(999));
    });

    it("refuses to bind a group to the built-in Admins group", async () => {
        const document = fixtureDocument();
        const plan = await ArchivePlan.preview(new FakePlanDatabase(), adminUserId, document, undefined, [{
            section: ArchiveSection.Groups, archiveId: bateriaGroupId, targetId: builtInGroupIds.admins,
        }]);

        expect(blockerCodes(plan)).toContain("mapping-not-allowed");
    });

    it("blocks tags whose scopes merge through a group mapping", async () => {
        const sections = emptySections();
        sections.groups.push(
            { id: id(601), name: "Alpha", colorIndex: 1 },
            { id: id(602), name: "Beta", colorIndex: 2 },
        );
        sections.tags.push(
            { id: id(701), name: "Shared", colorIndex: 1, ownerGroupId: id(601) },
            { id: id(702), name: "Shared", colorIndex: 2, ownerGroupId: id(602) },
        );

        const target = new FakePlanDatabase();
        target.tables.groups = [
            ...builtInGroups(),
            { id: id(601), name: "Alpha", description: null, colorIndex: 1 },
        ];

        const plan = await ArchivePlan.preview(target, adminUserId, Archive.build(buildInput(sections)),
            undefined, [{ section: ArchiveSection.Groups, archiveId: id(602), targetId: id(601) }]);

        expect(blockerCodes(plan)).toContain("duplicate-key");
    });

    it("returns the dependency closure of a selected set list", async () => {
        const document = fixtureDocument();
        const plan = await ArchivePlan.preview(new FakePlanDatabase(), adminUserId, document, {
            objects: [{ section: ArchiveSection.SetLists, id: repertoireListId }],
        });

        const keys = plan.objects.map((object) => {
            return `${object.section}:${object.id ?? object.key}`;
        });

        expect(keys).toContain(`setLists:${repertoireListId}`);
        expect(keys).toContain(`setListEntries:${elementEntryId}`);
        expect(keys).toContain(`scores:${sambaScoreId}`);
        expect(keys).toContain(`scores:${rockScoreId}`);
        expect(keys).toContain(`tags:${setListTagId}`);
        expect(keys).toContain(`tags:${instrumentTagId}`);
        expect(keys).toContain(`groups:${bateriaGroupId}`);
        expect(plan.objects.find((object) => {
            return object.section === ArchiveSection.SetListEntries;
        })?.requiredBy).toEqual({
            section: ArchiveSection.SetLists, key: `${ArchiveSection.SetLists}:${repertoireListId}`,
        });
        expect(blockerCodes(plan)).toEqual([]);
    });

    it("keeps the plan digest stable until the destination changes", async () => {
        const document = fixtureDocument();
        const first = await ArchivePlan.preview(new FakePlanDatabase(), adminUserId, document);
        const second = await ArchivePlan.preview(new FakePlanDatabase(), adminUserId, document);
        const changed = new FakePlanDatabase();
        changed.tables.scores = [{ id: id(999), name: "Other", content: "{}", notes: null }];
        const third = await ArchivePlan.preview(changed, adminUserId, document);

        expect(first.planDigest).toBe(second.planDigest);
        expect(first.destinationDigest).toBe(second.destinationDigest);
        expect(third.destinationDigest).not.toBe(first.destinationDigest);
        expect(third.planDigest).not.toBe(first.planDigest);
    });

    it("lists the destination objects a mapping may bind to", async () => {
        const database = new FakePlanDatabase();
        database.tables.groups = [
            ...builtInGroups(),
            { id: id(999), name: "Bateria", description: null, colorIndex: 2 },
        ];
        database.tables.tags = [{
            id: id(7), name: "Caixa", colorIndex: 0, instrumentId: builtInInstrumentIds.caixa,
            ownerUserId: null, ownerGroupId: builtInGroupIds.admins,
        }];

        const targets = await ArchivePlan.targets(database);

        expect(targets.groups).toEqual([{ id: id(999), name: "Bateria", description: undefined }]);
        expect(targets.tags).toEqual([{
            id: id(7), name: "Caixa", ownerUserId: undefined, ownerGroupId: builtInGroupIds.admins,
            instrumentId: builtInInstrumentIds.caixa,
        }]);
    });
});

interface ICapturedResponse {
    status: number;
    body: unknown;
}

const createRequest = (body: unknown, userId?: PortableId): IncomingMessage => {
    const headers: Record<string, string> = { host: "localhost" };
    if (userId !== undefined) {
        const token = Auth.createAccessToken({ userId, email: "caller@example.com", isAdmin: false });
        headers.authorization = `Bearer ${token}`;
    }

    return Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
        url: "/api?action=previewArchive",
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

describe("Archive preview route", () => {
    it("refuses a caller who is not a member of the Admins group", async () => {
        const database = new FakePlanDatabase();
        database.isAdmin = false;
        const routes = new ArchiveRoutes(new RequestContext(new Auth(database), config));
        const { res, captured } = createResponse();

        await routes.handlePreviewArchive(createRequest({ archive: fixtureDocument() }, adminUserId), res);

        expect(captured.status).toBe(403);
    });

    it("returns a plan for an administrator", async () => {
        const database = new FakePlanDatabase();
        const routes = new ArchiveRoutes(new RequestContext(new Auth(database), config));
        const { res, captured } = createResponse();

        await routes.handlePreviewArchive(createRequest({
            archive: fixtureDocument(),
            selection: { sections: [ArchiveSection.Scores] },
        }, adminUserId), res);

        const plan = captured.body as IArchivePlan;

        expect(captured.status).toBe(200);
        expect(plan.planDigest).toMatch(/^[0-9a-f]{64}$/);
        expect(plan.objects.some((object) => {
            return object.section === ArchiveSection.Scores;
        })).toBe(true);
        expect(plan.objects.some((object) => {
            return object.section === ArchiveSection.SetLists;
        })).toBe(false);
    });

    it("rejects a request without an archive or with a malformed selection", async () => {
        const database = new FakePlanDatabase();
        const routes = new ArchiveRoutes(new RequestContext(new Auth(database), config));

        const missing = createResponse();
        await routes.handlePreviewArchive(createRequest({}, adminUserId), missing.res);

        const malformed = createResponse();
        await routes.handlePreviewArchive(createRequest({
            archive: fixtureDocument(), selection: { sections: "scores" },
        }, adminUserId), malformed.res);

        expect(missing.captured.status).toBe(400);
        expect((missing.captured.body as { code: number; }).code).toBe(ArchiveErrorCode.MissingArchive);
        expect(malformed.captured.status).toBe(400);
        expect((malformed.captured.body as { code: number; }).code).toBe(ArchiveErrorCode.InvalidSelection);
    });

    it("offers the mapping targets to an administrator only", async () => {
        const database = new FakePlanDatabase();
        const routes = new ArchiveRoutes(new RequestContext(new Auth(database), config));

        database.isAdmin = false;
        const refused = createResponse();
        await routes.handleListArchiveTargets(createRequest({}, adminUserId), refused.res);

        database.isAdmin = true;
        const offered = createResponse();
        await routes.handleListArchiveTargets(createRequest({}, adminUserId), offered.res);

        expect(refused.captured.status).toBe(403);
        expect(offered.captured.status).toBe(200);
        expect(offered.captured.body).toEqual({ groups: [], tags: [] });
    });
});
