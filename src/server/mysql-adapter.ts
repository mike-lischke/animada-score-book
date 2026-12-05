/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { createPool } from "mysql2/promise";
import type { ExecuteValues, Pool, RowDataPacket, ResultSetHeader } from "mysql2/promise";

import type {
    DbRead, DbRow, IDatabaseAdapter, IDatabaseConfig, IDbExecuteResult, IDbStatement, IDbTransaction,
    ITestConnectionResult,
} from "./database.js";
import { PortableIds } from "../supplement/PortableIds.js";

export class MySqlAdapter implements IDatabaseAdapter {
    private pool: Pool | undefined;

    public async testConnection(config: IDatabaseConfig): Promise<ITestConnectionResult> {
        let testPool: Pool | undefined;

        try {
            // Connect without specifying a database — the database may not exist yet.
            testPool = createPool({
                host: config.host,
                port: config.port,
                user: config.user,
                password: config.password,
                waitForConnections: true,
                connectionLimit: 1,
                connectTimeout: 5000,
            });

            const [rows] = await testPool.execute<RowDataPacket[]>("SELECT 1 AS result");

            return { success: rows.length > 0 && (rows[0] as { result: number; }).result === 1 };
        } catch (e: unknown) {
            return { success: false, error: String(e) };
        } finally {
            if (testPool) {
                await testPool.end();
            }
        }
    }

    public async initialize(config: IDatabaseConfig): Promise<void> {
        if (this.pool) {
            await this.pool.end();
        }

        this.pool = createPool({
            host: config.host,
            port: config.port,
            database: config.database,
            user: config.user,
            password: config.password,
            // State the connection charset instead of relying on the driver default: a tag name travels as
            // characters, and a 4-byte instrument symbol must fit without the connection mangling it.
            charset: "utf8mb4_unicode_ci",
            waitForConnections: true,
            connectionLimit: 10,
            connectTimeout: 10000,
        });
    }

    public isInitialized(): boolean {
        return this.pool !== undefined;
    }

    public async dropAllTables(): Promise<void> {
        const pool = this.getPoolOrThrow();
        const [rows] = await pool.query<RowDataPacket[]>("SHOW TABLES");

        if (rows.length === 0) {
            return;
        }

        const connection = await pool.getConnection();

        try {
            // Foreign keys tie the drop order to the schema; switching the checks off for this session
            // lets every table go in one pass.
            await connection.query("SET FOREIGN_KEY_CHECKS = 0");

            for (const row of rows) {
                const [name] = Object.values(row) as string[];

                await connection.query(`DROP TABLE IF EXISTS \`${name}\``);
            }

            await connection.query("SET FOREIGN_KEY_CHECKS = 1");
        } finally {
            connection.release();
        }
    }

    public async ping(): Promise<boolean> {
        const pool = this.getPoolOrThrow();
        const [rows] = await pool.execute<RowDataPacket[]>("SELECT 1 AS result");

        return rows.length > 0 && (rows[0] as { result: number; }).result === 1;
    }

    public async query<T extends DbRow = DbRow>(sql: string, params?: unknown[]): Promise<T[]> {
        const pool = this.getPoolOrThrow();
        const encodedParams = PortableIds.encodeDatabaseIds(sql, params);
        const [rows] = await pool.execute<RowDataPacket[]>(sql, encodedParams as ExecuteValues[] | undefined);

        return rows.map((row) => {
            return MySqlAdapter.mapRow(row);
        }) as T[];
    }

    public async withConsistentRead<T>(work: (read: DbRead) => Promise<T>): Promise<T> {
        const pool = this.getPoolOrThrow();
        const connection = await pool.getConnection();

        try {
            // The snapshot is only defined for repeatable reads, which makes every statement of the transaction see
            // the state the transaction started with.
            await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
            await connection.query("START TRANSACTION WITH CONSISTENT SNAPSHOT");

            const read: DbRead = async <R extends DbRow = DbRow>(sql: string, params?: unknown[]) => {
                const encodedParams = PortableIds.encodeDatabaseIds(sql, params);
                const [rows] = await connection.execute<RowDataPacket[]>(
                    sql, encodedParams as ExecuteValues[] | undefined,
                );

                return rows.map((row) => {
                    return MySqlAdapter.mapRow(row);
                }) as R[];
            };

            const result = await work(read);

            await connection.query("COMMIT");

            return result;
        } catch (e) {
            await connection.query("ROLLBACK");

            throw e;
        } finally {
            connection.release();
        }
    }

    public async withTransaction<T>(work: (transaction: IDbTransaction) => Promise<T>): Promise<T> {
        const pool = this.getPoolOrThrow();
        const connection = await pool.getConnection();

        try {
            await connection.beginTransaction();

            const query: DbRead = async <R extends DbRow = DbRow>(sql: string, params?: unknown[]) => {
                const encodedParams = PortableIds.encodeDatabaseIds(sql, params);
                const [rows] = await connection.execute<RowDataPacket[]>(
                    sql, encodedParams as ExecuteValues[] | undefined,
                );

                return rows.map((row) => {
                    return MySqlAdapter.mapRow(row);
                }) as R[];
            };

            const transaction: IDbTransaction = {
                query,
                execute: async (sql: string, params?: unknown[]) => {
                    const encodedParams = PortableIds.encodeDatabaseIds(sql, params);
                    const [result] = await connection.execute<ResultSetHeader>(
                        sql, encodedParams as ExecuteValues[] | undefined,
                    );

                    return { affectedRows: result.affectedRows, insertId: result.insertId };
                },
            };

            const result = await work(transaction);

            await connection.commit();

            return result;
        } catch (e) {
            await connection.rollback();

            throw e;
        } finally {
            connection.release();
        }
    }

    public async execute(sql: string, params?: unknown[]): Promise<IDbExecuteResult> {
        const pool = this.getPoolOrThrow();
        const encodedParams = PortableIds.encodeDatabaseIds(sql, params);
        const [result] = await pool.execute<ResultSetHeader>(sql, encodedParams as ExecuteValues[] | undefined);

        return { affectedRows: result.affectedRows, insertId: result.insertId };
    }

    public async insertReturningId(sql: string, params?: unknown[]): Promise<IDbExecuteResult> {
        return this.execute(sql, params);
    }

    public async executeMultiple(sql: string): Promise<void> {
        const pool = this.getPoolOrThrow();
        const connection = await pool.getConnection();

        try {
            const statements = sql
                .split(";")
                .map((s) => {
                    return s.trim();
                })
                .filter((s) => {
                    return s.length > 0;
                });

            for (const stmt of statements) {
                await connection.execute(stmt);
            }
        } finally {
            connection.release();
        }
    }

    public async shutdown(): Promise<void> {
        if (this.pool) {
            await this.pool.end();
            this.pool = undefined;
        }
    }

    public async executeTransaction(statements: IDbStatement[]): Promise<void> {
        const pool = this.getPoolOrThrow();
        const connection = await pool.getConnection();

        try {
            await connection.beginTransaction();

            for (const statement of statements) {
                const params = PortableIds.encodeDatabaseIds(statement.sql, statement.params);
                await connection.execute(statement.sql, params as ExecuteValues[] | undefined);
            }

            await connection.commit();
        } catch (e) {
            await connection.rollback();

            throw e;
        } finally {
            connection.release();
        }
    }

    private static mapRow(row: RowDataPacket): DbRow {
        return Object.fromEntries(Object.entries(row).map(([key, value]) => {
            return [key, Buffer.isBuffer(value) ? PortableIds.fromDatabaseId(value) : value];
        }));
    }

    private getPoolOrThrow(): Pool {
        if (!this.pool) {
            throw new Error("Database not initialised. Call initialize() first.");
        }

        return this.pool;
    }
}
