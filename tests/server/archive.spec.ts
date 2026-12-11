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
import { ArchiveFormatError } from "../../src/server/archive/ArchiveFormatError.js";
import { ArchiveExport } from "../../src/server/archive/ArchiveExport.js";
import { ArchiveRoutes } from "../../src/server/archive/ArchiveRoutes.js";
import { Auth } from "../../src/server/Auth.js";
import { builtInGroupIds, builtInInstrumentIds } from "../../src/core/BuiltInIds.js";
import { ApiErrorCode } from "../../src/core/types/api.js";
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
const userOwnedTagId = id(301);
const globalTagId = id(302);
const sambaScoreId = id(401);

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

const buildInput = (sections: IArchiveSections): IArchiveInput => {
    return {
        createdAt: "2026-12-01T00:00:00.000Z",
        generator: { name: Archive.generatorName, version: "test" },
        sections,
        externalDependencies: [],
        problems: [],
    };
};

const sampleSections = (): IArchiveSections => {
    const sections = emptySections();

    sections.groups.push(
        { id: bateriaGroupId, name: "Bateria", colorIndex: 2 },
        { id: id(202), name: "Gäste", colorIndex: 3, description: "Guests" },
    );
    sections.scores.push({ id: sambaScoreId, name: "Samba", content: "{\"v\":8,\"p\":[],\"k\":[]}" });
    sections.tags.push({ id: userOwnedTagId, name: "Privat", colorIndex: 1, userOwned: true });

    return sections;
};

const codeOf = (action: () => unknown): ApiErrorCode | undefined => {
    try {
        action();
    } catch (e) {
        return e instanceof ArchiveFormatError ? e.code : undefined;
    }

    return undefined;
};

const fixtureFile = (name: string): string => {
    return readFileSync(resolve("tests", "fixtures", "archives", name), "utf-8");
};

const config: IServerConfig = {
    host: "127.0.0.1",
    port: 3100,
    database: { engine: DatabaseEngine.MySQL, host: "", port: 0, database: "", user: "", password: "" },
    soundLibPath: "",
    registration: { enabled: false },
    mail: { host: "", port: 587, secure: false, user: "", password: "", from: "" },
};

/**
 * Answers the reads of the exporter and of the admin check. Rows are stored in the shape the aliases of the queries
 * produce. The recorded statements let a test prove which tables the export never touches.
 */
class FakeArchiveDatabase implements IDatabaseAdapter {
    public isAdmin = true;

    public readonly queries: string[] = [];

    public readonly tables: Record<string, DbRow[]> = {
        groups: [
            { id: builtInGroupIds.admins, name: "Admins", description: null, colorIndex: 0 },
            { id: builtInGroupIds.world, name: "World", description: null, colorIndex: 11 },
            { id: bateriaGroupId, name: "Bateria", description: "Group", colorIndex: 2 },
        ],
        scores: [{
            id: sambaScoreId,
            name: "Samba",
            content: JSON.stringify({ v: 8, c: { measureWidths: { "1": 240 }, futureChunk: { x: 1 } } }),
            notes: "Notes",
        }],
        instruments: [{
            id: builtInInstrumentIds.caixa, name: "Caixa", description: null,
            imageUrl: "https://example.invalid/caixa.png", articulations: "[{\"id\":\"open\"}]",
        }],
        tags: [
            {
                id: userOwnedTagId, name: "Privat", colorIndex: 1, instrumentId: null,
                ownerGroupId: null, userOwned: 1,
            },
            {
                id: globalTagId, name: "Groovy", colorIndex: 3, instrumentId: builtInInstrumentIds.caixa,
                ownerGroupId: builtInGroupIds.admins, userOwned: 0,
            },
        ],
        scoreTags: [{ scoreId: sambaScoreId, tagId: globalTagId }],
        setLists: [{ id: id(501), tagId: globalTagId }],
        setListEntries: [{
            id: id(601), setListId: id(501), kind: "element", scoreId: null, position: 10,
            note: "Announcement", icon: "microphone", durationSeconds: 60,
        }],
        entityGroups: [{
            entityType: "score", entityId: sambaScoreId, groupId: bateriaGroupId, writable: 1,
        }],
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

    public query<T extends DbRow = DbRow>(sql: string, params: unknown[] = []): Promise<T[]> {
        this.queries.push(sql);

        if (sql.includes("COUNT(*) AS cnt")) {
            return Promise.resolve([{ cnt: this.isAdmin ? 1 : 0 }] as unknown as T[]);
        }

        const table = FakeArchiveDatabase.tableOf(sql);
        let rows = this.tables[table] ?? [];

        // The export asks the database to leave the built-in groups out; emulate that part of the statement.
        if (sql.includes("id NOT IN")) {
            const excluded = new Set(params.map((value) => {
                return String(value);
            }));
            rows = rows.filter((row) => {
                return !excluded.has(String(row.id));
            });
        }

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

interface ICapturedResponse {
    status: number;
    body: unknown;
    headers: Record<string, string>;
}

const createRequest = (userId?: PortableId): IncomingMessage => {
    const headers: Record<string, string> = { host: "localhost" };
    if (userId !== undefined) {
        const token = Auth.createAccessToken({ userId, email: "caller@example.com", isAdmin: false });
        headers.authorization = `Bearer ${token}`;
    }

    return Object.assign(Readable.from([]), {
        url: "/api?action=exportArchive",
        method: "GET",
        headers,
    }) as unknown as IncomingMessage;
};

const createResponse = (): { res: ServerResponse; captured: ICapturedResponse; } => {
    const captured: ICapturedResponse = { status: 200, body: undefined, headers: {} };

    const res = {
        writeHead: (status: number, headers?: Record<string, string>) => {
            captured.status = status;
            captured.headers = headers ?? {};

            return res;
        },
        end: (payload?: string) => {
            captured.body = payload === undefined ? undefined : JSON.parse(payload) as unknown;
        },
    } as unknown as ServerResponse;

    return { res, captured };
};

describe("Archive format", () => {
    it("writes a manifest with counts and checksums and round-trips through parse", () => {
        const document = Archive.build(buildInput(sampleSections()));
        const parsed = Archive.parse(Archive.serialize(document));

        expect(parsed.formatVersion).toBe(1);
        expect(parsed.manifest.sections.map((section) => {
            return section.name;
        })).toEqual(Archive.readSectionNames());
        expect(parsed.manifest.sections.find((section) => {
            return section.name === ArchiveSection.Groups;
        })).toEqual({
            name: ArchiveSection.Groups,
            count: 2,
            sha256: Archive.sha256(Archive.canonicalJson(parsed.sections.groups)),
        });
    });

    it("sorts records and object keys so equal content has the same checksum", () => {
        const forward = Archive.build(buildInput(sampleSections()));
        const backward = sampleSections();
        backward.groups.reverse();
        const reversed = Archive.build(buildInput(backward));

        expect(Archive.serialize(forward)).toBe(Archive.serialize(reversed));
        expect(Archive.canonicalJson({ b: 1, a: [{ d: 2, c: 3 }] })).toBe('{"a":[{"c":3,"d":2}],"b":1}');
    });

    it("rejects an unknown format, an unsupported version and a broken checksum", () => {
        const text = Archive.serialize(Archive.build(buildInput(sampleSections())));
        const wrongFormat = JSON.parse(text) as IArchiveDocument;
        wrongFormat.format = "something-else";

        const wrongVersion = JSON.parse(text) as IArchiveDocument;
        wrongVersion.formatVersion = 2;

        const brokenSection = JSON.parse(text) as IArchiveDocument;
        brokenSection.sections.groups[0].name = "Changed";

        expect(codeOf(() => {
            Archive.parse(JSON.stringify(wrongFormat));
        })).toBe(ApiErrorCode.ArchiveUnsupportedFormat);
        expect(codeOf(() => {
            Archive.parse(JSON.stringify(wrongVersion));
        })).toBe(ApiErrorCode.ArchiveUnsupportedVersion);
        expect(codeOf(() => {
            Archive.parse(JSON.stringify(brokenSection));
        })).toBe(ApiErrorCode.ArchiveChecksumMismatch);
        expect(codeOf(() => {
            Archive.parse("{");
        })).toBe(ApiErrorCode.ArchiveInvalidJson);
    });

    it("rejects an archive that tries to express accounts, memberships or media", () => {
        const text = Archive.serialize(Archive.build(buildInput(sampleSections())));
        const withUsers = JSON.parse(text) as IArchiveDocument & { users?: unknown; };
        Object.assign(withUsers.sections, { users: [{ id: adminUserId }] });

        const withMedia = JSON.parse(text) as IArchiveDocument & { media?: unknown; };
        withMedia.media = {};

        const withCredentials = JSON.parse(text) as IArchiveDocument & { credentials?: unknown; };
        withCredentials.credentials = { present: true };

        expect(codeOf(() => {
            Archive.parse(JSON.stringify(withUsers));
        })).toBe(ApiErrorCode.ArchiveInvalidManifest);
        expect(codeOf(() => {
            Archive.parse(JSON.stringify(withMedia));
        })).toBe(ApiErrorCode.ArchiveInvalidManifest);
        expect(codeOf(() => {
            Archive.parse(JSON.stringify(withCredentials));
        })).toBe(ApiErrorCode.ArchiveInvalidManifest);
    });

    it("never writes accounts, password hashes or media", () => {
        const text = Archive.serialize(Archive.build(buildInput(sampleSections())));

        expect(text).not.toContain("password");
        expect(text).not.toContain("passwordHash");
        expect(text).not.toContain("\"users\"");
        expect(text).not.toContain("\"media\"");
        expect(text).not.toContain("\"credentials\"");
    });
});

describe("Archive fixtures", () => {
    it("validates the installation fixture without accounts or media", () => {
        const text = fixtureFile("installation-v1.json");
        const document = Archive.parse(text);

        expect(document.sections.groups.map((group) => {
            return group.id;
        })).toEqual([id(201)]);
        expect(document.sections.setListEntries.map((entry) => {
            return entry.position;
        })).toEqual([10, 20, 30]);
        expect(document.manifest.externalDependencies.map((dependency) => {
            return dependency.kind;
        })).toEqual(["instrument-image-url", "sound-library"]);
        expect(text).not.toContain("password");
    });

    it("validates the score transfer fixture", () => {
        const document = Archive.parse(fixtureFile("scores-v1.json"));

        expect(document.sections.scores).toHaveLength(2);
        expect(document.sections.groups).toHaveLength(0);
        expect(document.sections.setLists).toHaveLength(0);
        expect(document.sections.tags.some((tag) => {
            return tag.userOwned === true;
        })).toBe(true);
    });
});

describe("Archive export", () => {
    it("carries restorable content, leaves accounts out and redirects user-owned tags", async () => {
        const database = new FakeArchiveDatabase();
        const archive = await ArchiveExport.create(database, { createdAt: new Date("2026-12-01T00:00:00.000Z") });

        // The built-in groups stay with the target installation; only the installation's own group is exported.
        expect(archive.sections.groups.map((group) => {
            return group.id;
        })).toEqual([bateriaGroupId]);
        expect(archive.sections.tags.map((tag) => {
            return [tag.id, tag.userOwned];
        })).toEqual([[userOwnedTagId, true], [globalTagId, undefined]]);
        expect(archive.sections.grants[0].writable).toBe(true);
        expect(archive.sections.instruments[0].articulations).toEqual([{ id: "open" }]);

        expect(archive.manifest.problems.map((problem) => {
            return problem.kind;
        })).toEqual(["unsupported-extension"]);
        expect(archive.manifest.externalDependencies.map((dependency) => {
            return dependency.kind;
        })).toEqual(["instrument-image-url", "sound-library"]);

        // The export never reads accounts, ownership rows, image records or credentials.
        const statements = database.queries.join("\n");
        expect(statements).not.toContain("FROM users");
        expect(statements).not.toContain("user_groups");
        expect(statements).not.toContain("permissions");
        expect(statements).not.toContain("instrument_images");
        expect(statements).not.toContain("password");
        expect(Archive.serialize(archive)).not.toContain("password");
    });
});

describe("Archive export route", () => {
    it("refuses a caller who is not a member of the Admins group", async () => {
        const database = new FakeArchiveDatabase();
        database.isAdmin = false;
        const context = new RequestContext(new Auth(database), config);
        const routes = new ArchiveRoutes(context);
        const { res, captured } = createResponse();

        await routes.handleExportArchive(createRequest(adminUserId), res);

        expect(captured.status).toBe(403);
        expect(captured.body).toMatchObject({ code: ApiErrorCode.Forbidden });
    });

    it("exports for an administrator with a download name", async () => {
        const database = new FakeArchiveDatabase();
        const context = new RequestContext(new Auth(database), config);
        const routes = new ArchiveRoutes(context);
        const { res, captured } = createResponse();

        await routes.handleExportArchive(createRequest(adminUserId), res);

        expect(captured.status).toBe(200);
        expect((captured.body as IArchiveDocument).format).toBe(Archive.format);
        expect(captured.headers["Content-Disposition"]).toBe(
            `attachment; filename="animada-archive-${new Date().toISOString().slice(0, 10)}.json"`,
        );
        expect(captured.headers["Content-Type"]).toBe("application/json; charset=utf-8");
    });
});
