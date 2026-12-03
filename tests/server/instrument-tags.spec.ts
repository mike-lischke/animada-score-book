/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { describe, expect, it } from "vitest";

import { InstrumentTags } from "../../src/server/InstrumentTags.js";
import { instrumentIdOf } from "../instrument-ids.js";
import { testPortableId } from "../portable-id.js";
import type { PortableId } from "../../src/supplement/PortableIds.js";
import type {
    DbRead, DbRow, IDatabaseAdapter, IDbExecuteResult, IDbStatement, IDbTransaction, ITestConnectionResult,
} from "../../src/server/database.js";

/** Records the statements of a sync run and answers the two queries it makes. */
class FakeDatabaseAdapter implements IDatabaseAdapter {
    public readonly executed: IDbStatement[] = [];

    public constructor(private readonly assignedTagIds: PortableId[]) { }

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
        if (sql.includes("FROM tags WHERE instrument_id IS NOT NULL")) {
            return Promise.resolve([
                { id: testPortableId(5), instrumentId: instrumentIdOf("5") },
                { id: testPortableId(6), instrumentId: instrumentIdOf("1") },
            ] as unknown as T[]);
        }

        if (sql.includes("FROM score_tags")) {
            return Promise.resolve(this.assignedTagIds.map((tagId) => {
                return { tagId };
            }) as unknown as T[]);
        }

        return Promise.resolve([] as T[]);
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
            execute: (sql: string, params?: unknown[]) => {
                return this.execute(sql, params);
            },
        });
    }

    public execute(sql: string, params?: unknown[]): Promise<IDbExecuteResult> {
        this.executed.push({ sql, params });

        return Promise.resolve({ affectedRows: 1, insertId: 0 });
    }

    public insertReturningId(): Promise<IDbExecuteResult> {
        return Promise.resolve({ affectedRows: 1, insertId: 0 });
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
}

/**
 * @param typeIds The BananaDrum keys of the instruments, one per track.
 *
 * @returns Packed content whose tracks name these instruments by ID.
 */
const contentWith = (typeIds: string[]): string => {
    return JSON.stringify({
        v: 8,
        p: ["4/4", 120, 11, "1/4"],
        k: typeIds.map((typeId, index) => {
            return [10000 + index, instrumentIdOf(typeId), []];
        }),
    });
};

describe("InstrumentTags.readInstrumentIds", () => {
    it("reads the instrument ID of every track, once", () => {
        expect(InstrumentTags.readInstrumentIds(contentWith(["5", "1", "5"])))
            .toEqual([instrumentIdOf("5"), instrumentIdOf("1")]);
    });

    it("yields nothing for content that is not a packed arrangement", () => {
        expect(InstrumentTags.readInstrumentIds("not json")).toEqual([]);
        expect(InstrumentTags.readInstrumentIds("{\"title\":\"x\"}")).toEqual([]);
        expect(InstrumentTags.readInstrumentIds("{\"k\":\"nope\"}")).toEqual([]);
    });

    it("skips a track whose instrument is not named by a portable ID", () => {
        expect(InstrumentTags.readInstrumentIds("{\"k\":[[1,5,[]],[2,\"5\",[]]]}")).toEqual([]);
    });
});

describe("InstrumentTags.sync", () => {
    it("assigns the instrument tags the content names", async () => {
        const adapter = new FakeDatabaseAdapter([]);

        await InstrumentTags.sync(adapter, testPortableId(7), contentWith(["5"]));

        expect(adapter.executed).toEqual([
            {
                sql: "INSERT IGNORE INTO score_tags (score_id, tag_id) VALUES (?, ?)",
                params: [testPortableId(7), testPortableId(5)],
            },
        ]);
    });

    it("removes the tag of an instrument the score no longer uses", async () => {
        const adapter = new FakeDatabaseAdapter([testPortableId(6)]);

        await InstrumentTags.sync(adapter, testPortableId(7), contentWith(["5"]));

        expect(adapter.executed).toEqual([
            { sql: "DELETE FROM score_tags WHERE score_id = ? AND tag_id = ?",
                params: [testPortableId(7), testPortableId(6)] },
            { sql: "INSERT IGNORE INTO score_tags (score_id, tag_id) VALUES (?, ?)",
                params: [testPortableId(7), testPortableId(5)] },
        ]);
    });

    it("removes every instrument tag when the last track is gone", async () => {
        const adapter = new FakeDatabaseAdapter([testPortableId(5), testPortableId(6)]);

        await InstrumentTags.sync(adapter, testPortableId(7), contentWith([]));

        expect(adapter.executed).toEqual([
            { sql: "DELETE FROM score_tags WHERE score_id = ? AND tag_id = ?",
                params: [testPortableId(7), testPortableId(5)] },
            { sql: "DELETE FROM score_tags WHERE score_id = ? AND tag_id = ?",
                params: [testPortableId(7), testPortableId(6)] },
        ]);
    });

    it("leaves a score whose tags already match alone", async () => {
        const adapter = new FakeDatabaseAdapter([testPortableId(5)]);

        await InstrumentTags.sync(adapter, testPortableId(7), contentWith(["5"]));

        expect(adapter.executed).toHaveLength(0);
    });
});
