/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { Readable } from "node:stream";
import { type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { builtInGroupIds, builtInInstrumentIds } from "../../src/core/BuiltInIds.js";
import { ApiErrorCode } from "../../src/core/types/api.js";
import { Auth } from "../../src/server/Auth.js";
import { type IServerConfig } from "../../src/server/config.js";
import {
    DatabaseEngine, type DbRead, type DbRow, type IDatabaseAdapter, type IDbExecuteResult, type IDbStatement,
    type IDbTransaction, type ITestConnectionResult,
} from "../../src/server/database.js";
import { Archive, ArchiveSection, type IArchiveDocument } from "../../src/server/archive/Archive.js";
import { ArchiveApply, ArchivePlanBlockedError } from "../../src/server/archive/ArchiveApply.js";
import { ArchiveFormatError } from "../../src/server/archive/ArchiveFormatError.js";
import { ArchivePlan, ArchiveOperation } from "../../src/server/archive/ArchivePlan.js";
import { ArchiveRoutes } from "../../src/server/archive/ArchiveRoutes.js";
import { RequestContext } from "../../src/server/RequestContext.js";
import { type PortableId } from "../../src/supplement/PortableIds.js";
import { testPortableId } from "../portable-id.js";

const id = testPortableId;

const adminUserId = id(101);
const bateriaGroupId = id(201);
const instrumentTagId = id(301);
const setListTagId = id(302);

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

/**
 * A target that holds nothing but the built-in groups. The statements of a transaction are collected and only reach
 * `committed` when the work function succeeded, which is what makes the rollback visible to a test.
 */
class FakeApplyDatabase implements IDatabaseAdapter {
    public isAdmin = true;
    public lockAvailable = true;

    /** The 1-based number of the statement that fails, to simulate a write that breaks mid-transaction. */
    public failAt: number | undefined;

    public readonly queries: string[] = [];

    public readonly committed: IDbStatement[] = [];

    public readonly discarded: IDbStatement[] = [];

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
        this.queries.push(sql);

        if (sql.includes("COUNT(*) AS cnt")) {
            return Promise.resolve([{ cnt: this.isAdmin ? 1 : 0 }] as unknown as T[]);
        }

        if (sql.includes("GET_LOCK")) {
            return Promise.resolve([{ acquired: this.lockAvailable ? 1 : 0 }] as unknown as T[]);
        }

        if (sql.includes("RELEASE_LOCK")) {
            return Promise.resolve([{ released: 1 }] as unknown as T[]);
        }

        const table = FakeApplyDatabase.tableOf(sql);

        return Promise.resolve((this.tables[table] ?? []) as unknown as T[]);
    }

    public withConsistentRead<T>(work: (read: DbRead) => Promise<T>): Promise<T> {
        return work(<R extends DbRow = DbRow>(sql: string) => {
            return this.query<R>(sql);
        });
    }

    public withTransaction<T>(work: (transaction: IDbTransaction) => Promise<T>): Promise<T> {
        const pending: IDbStatement[] = [];
        const transaction: IDbTransaction = {
            query: <R extends DbRow = DbRow>(sql: string) => {
                return this.query<R>(sql);
            },
            execute: (sql: string, params?: unknown[]) => {
                pending.push({ sql, params });

                if (this.failAt !== undefined && pending.length === this.failAt) {
                    return Promise.reject(new Error("simulated write failure"));
                }

                return Promise.resolve({ affectedRows: 1, insertId: 0 });
            },
        };

        return work(transaction).then((result) => {
            this.committed.push(...pending);

            return result;
        }, (error: unknown) => {
            this.discarded.push(...pending);

            throw error;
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
            case "entity_groups": {
                return "entityGroups";
            }

            case "score_tags": {
                return "scoreTags";
            }

            case "set_list_entries": {
                return "setListEntries";
            }

            case "set_lists": {
                return "setLists";
            }

            default: {
                return match?.[1] ?? "";
            }
        }
    }
}

const tableOfStatement = (statement: IDbStatement): string => {
    return /^INSERT INTO `?(\w+)`?/.exec(statement.sql)?.[1] ?? "";
};

const statementsFor = (statements: IDbStatement[], table: string): IDbStatement[] => {
    return statements.filter((statement) => {
        return tableOfStatement(statement) === table;
    });
};

const firstIndexOf = (tables: string[], table: string): number => {
    return tables.indexOf(table);
};

describe("Archive apply", () => {
    it("writes a full archive in dependency order and reports what it created", async () => {
        const database = new FakeApplyDatabase();
        const document = fixtureDocument();
        const plan = await ArchivePlan.preview(database, adminUserId, document);

        const report = await ArchiveApply.apply(database, adminUserId, document, plan.planDigest);
        const tables = database.committed.map(tableOfStatement);

        expect(report.planDigest).toBe(plan.planDigest);
        expect(report.ownerAccountId).toBe(adminUserId);
        expect(report.sections.find((section) => {
            return section.section === ArchiveSection.Groups;
        })).toEqual({ section: ArchiveSection.Groups, created: 1, reused: 0, mapped: 0 });
        expect(statementsFor(database.committed, "groups").length).toBe(1);
        expect(statementsFor(database.committed, "tags").length).toBe(3);
        expect(statementsFor(database.committed, "scores").length).toBe(2);
        expect(statementsFor(database.committed, "permissions").length).toBe(3);
        expect(statementsFor(database.committed, "set_list_entries").length).toBe(3);
        expect(statementsFor(database.committed, "entity_groups").length).toBe(4);

        expect(firstIndexOf(tables, "groups")).toBeLessThan(firstIndexOf(tables, "tags"));
        expect(firstIndexOf(tables, "tags")).toBeLessThan(firstIndexOf(tables, "set_lists"));
        expect(firstIndexOf(tables, "scores")).toBeLessThan(firstIndexOf(tables, "score_tags"));
        expect(firstIndexOf(tables, "tags")).toBeLessThan(firstIndexOf(tables, "score_tags"));
        expect(firstIndexOf(tables, "set_lists")).toBeLessThan(firstIndexOf(tables, "set_list_entries"));
        expect(tables.at(-1)).toBe("entity_groups");
    });

    it("gives the importing administrator the ownership and the private scopes", async () => {
        const database = new FakeApplyDatabase();
        const document = fixtureDocument();
        const plan = await ArchivePlan.preview(database, adminUserId, document);

        await ArchiveApply.apply(database, adminUserId, document, plan.planDigest);

        const privateTag = statementsFor(database.committed, "tags").find((statement) => {
            return statement.params?.[0] === setListTagId;
        });
        const groupTag = statementsFor(database.committed, "tags").find((statement) => {
            return statement.params?.[0] === instrumentTagId;
        });
        const owners = statementsFor(database.committed, "permissions").map((statement) => {
            return statement.params?.[2];
        });

        expect(privateTag?.params?.[4]).toBe(adminUserId);
        expect(privateTag?.params?.[6]).toBe(adminUserId);
        expect(groupTag?.params?.[4]).toBeNull();
        expect(groupTag?.params?.[5]).toBe(builtInGroupIds.admins);
        expect(groupTag?.params?.[7]).toBe(builtInGroupIds.admins);
        expect(owners).toEqual([adminUserId, adminUserId, adminUserId]);
    });

    it("uses a mapped group for the tags and grants that reference it", async () => {
        const targetGroupId = id(999);
        const database = new FakeApplyDatabase();
        database.tables.groups = [
            ...builtInGroups(),
            { id: targetGroupId, name: "Bateria", description: "Fixture group", colorIndex: 2 },
        ];
        const document = fixtureDocument();
        const mappings = [{ section: ArchiveSection.Groups, archiveId: bateriaGroupId, targetId: targetGroupId }];
        const plan = await ArchivePlan.preview(database, adminUserId, document, undefined, mappings);

        const report = await ArchiveApply.apply(database, adminUserId, document, plan.planDigest, undefined,
            mappings);

        const grants = statementsFor(database.committed, "entity_groups");

        expect(report.sections.find((section) => {
            return section.section === ArchiveSection.Groups;
        })).toEqual({ section: ArchiveSection.Groups, created: 0, reused: 0, mapped: 1 });
        expect(statementsFor(database.committed, "groups")).toEqual([]);
        expect(grants.some((statement) => {
            return statement.params?.[2] === targetGroupId;
        })).toBe(true);
        expect(grants.some((statement) => {
            return statement.params?.[2] === bateriaGroupId;
        })).toBe(false);
    });

    it("binds an archived instrument tag to the tag the target already holds", async () => {
        const seededTagId = id(7);
        const database = new FakeApplyDatabase();
        database.tables.tags = [{
            id: seededTagId, name: "Caixa", colorIndex: 0, instrumentId: builtInInstrumentIds.caixa,
            ownerUserId: null, ownerGroupId: builtInGroupIds.admins,
        }];
        const document = fixtureDocument();
        const plan = await ArchivePlan.preview(database, adminUserId, document);

        expect(plan.blockers).toEqual([]);
        expect(plan.warnings.map((warning) => {
            return warning.code;
        })).toContain("instrument-tag-bound");
        expect(plan.objects.find((object) => {
            return object.section === ArchiveSection.Tags && object.id === instrumentTagId;
        })).toMatchObject({ operation: ArchiveOperation.Map, targetId: seededTagId });

        await ArchiveApply.apply(database, adminUserId, document, plan.planDigest);

        const assignments = statementsFor(database.committed, "score_tags");

        expect(statementsFor(database.committed, "tags").length).toBe(2);
        expect(assignments.some((statement) => {
            return statement.params?.[1] === seededTagId;
        })).toBe(true);
        expect(assignments.some((statement) => {
            return statement.params?.[1] === instrumentTagId;
        })).toBe(false);
    });

    it("refuses a plan whose digest no longer matches the destination", async () => {
        const database = new FakeApplyDatabase();
        const document = fixtureDocument();

        const error = await ArchiveApply.apply(database, adminUserId, document, "0".repeat(64)).catch(
            (e: unknown) => {
                return e;
            },
        );

        expect(error).toBeInstanceOf(ArchiveFormatError);
        expect((error as ArchiveFormatError).code).toBe(ApiErrorCode.ArchiveStalePlan);
        expect(database.committed).toEqual([]);
    });

    it("refuses to apply a blocked plan", async () => {
        const database = new FakeApplyDatabase();
        database.tables.groups = [
            ...builtInGroups(),
            { id: id(999), name: "Bateria", description: null, colorIndex: 2 },
        ];
        const document = fixtureDocument();

        const error = await ArchiveApply.apply(database, adminUserId, document, "0".repeat(64)).catch(
            (e: unknown) => {
                return e;
            },
        );

        expect(error).toBeInstanceOf(ArchivePlanBlockedError);
        expect((error as ArchivePlanBlockedError).blockers.map((blocker) => {
            return blocker.code;
        })).toContain("name-conflict");
        expect(database.committed).toEqual([]);
    });

    it("refuses a second restore while one is running", async () => {
        const database = new FakeApplyDatabase();
        database.lockAvailable = false;
        const document = fixtureDocument();
        const plan = await ArchivePlan.preview(database, adminUserId, document);

        const error = await ArchiveApply.apply(database, adminUserId, document, plan.planDigest).catch(
            (e: unknown) => {
                return e;
            },
        );

        expect((error as ArchiveFormatError).code).toBe(ApiErrorCode.ArchiveRestoreBusy);
        expect(database.committed).toEqual([]);
        expect(database.queries.some((sql) => {
            return sql.includes("RELEASE_LOCK");
        })).toBe(false);
    });

    it("leaves nothing behind when a statement fails mid-transaction", async () => {
        const database = new FakeApplyDatabase();
        database.failAt = 3;
        const document = fixtureDocument();
        const plan = await ArchivePlan.preview(database, adminUserId, document);

        const error = await ArchiveApply.apply(database, adminUserId, document, plan.planDigest).catch(
            (e: unknown) => {
                return e;
            },
        );

        expect((error as Error).message).toBe("simulated write failure");
        expect(database.committed).toEqual([]);
        expect(database.discarded.length).toBe(3);
        expect(database.queries.some((sql) => {
            return sql.includes("RELEASE_LOCK");
        })).toBe(true);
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
        url: "/api?action=applyArchive",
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

describe("Archive apply route", () => {
    it("refuses a caller who is not a member of the Admins group", async () => {
        const database = new FakeApplyDatabase();
        database.isAdmin = false;
        const routes = new ArchiveRoutes(new RequestContext(new Auth(database), config));
        const { res, captured } = createResponse();

        await routes.handleApplyArchive(createRequest({ archive: fixtureDocument(), planDigest: "0" }, adminUserId),
            res);

        expect(captured.status).toBe(403);
    });

    it("requires the plan digest of the preview the caller confirmed", async () => {
        const database = new FakeApplyDatabase();
        const routes = new ArchiveRoutes(new RequestContext(new Auth(database), config));
        const { res, captured } = createResponse();

        await routes.handleApplyArchive(createRequest({ archive: fixtureDocument() }, adminUserId), res);

        expect(captured.status).toBe(400);
        expect((captured.body as { code: string; }).code).toBe(ApiErrorCode.ArchiveMissingPlan);
        expect(database.committed).toEqual([]);
    });

    it("applies the confirmed plan for an administrator", async () => {
        const database = new FakeApplyDatabase();
        const document = fixtureDocument();
        const plan = await ArchivePlan.preview(database, adminUserId, document);
        const routes = new ArchiveRoutes(new RequestContext(new Auth(database), config));
        const { res, captured } = createResponse();

        await routes.handleApplyArchive(createRequest({ archive: document, planDigest: plan.planDigest },
            adminUserId), res);

        expect(captured.status).toBe(200);
        expect((captured.body as { planDigest: string; }).planDigest).toBe(plan.planDigest);
        expect(database.committed.length).toBeGreaterThan(0);
    });
});
