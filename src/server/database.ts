/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

/** Supported database engine types for the backend. */
export enum DatabaseEngine {
    MySQL = "mysql",
    MariaDB = "mariadb",
}

const databaseEngineValues = Object.values(DatabaseEngine) as string[];

export const isValidDatabaseEngine = (value: string): value is DatabaseEngine => {
    return databaseEngineValues.includes(value);
};

export interface IDatabaseConfig {
    engine: DatabaseEngine;
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
}

/** Generic row type returned by queries. */
export type DbRow = Record<string, unknown>;

/** A read of a SELECT-like statement, running against one consistent state of the database. */
export type DbRead = <T extends DbRow = DbRow>(sql: string, params?: unknown[]) => Promise<T[]>;

/**
 * A connection-scoped transaction: every statement runs on the one connection that holds the transaction, so reads
 * and writes see and lock the same state.
 */
export interface IDbTransaction {
    query<T extends DbRow = DbRow>(sql: string, params?: unknown[]): Promise<T[]>;
    execute(sql: string, params?: unknown[]): Promise<IDbExecuteResult>;
}

/** Result of an INSERT/UPDATE/DELETE operation. */
export interface IDbExecuteResult {
    affectedRows: number;
    insertId: number;
}

/** Result of a connection test. */
export interface ITestConnectionResult {
    success: boolean;
    error?: string;
}

/** One statement of a transaction. */
export interface IDbStatement {
    sql: string;
    params?: unknown[];
}

/**
 * Abstraction over the MariaDB and MySQL engines, which one adapter serves.
 */
export interface IDatabaseAdapter {
    /**
     * Tests a connection with the given config.
     *
     * @param config The database connection configuration.
     * @returns The test result with optional error message.
     */
    testConnection(config: IDatabaseConfig): Promise<ITestConnectionResult>;

    /**
     * Initialises the connection pool for the given configuration. The schema is not touched.
     *
     * @param config The database connection configuration.
     */
    initialize(config: IDatabaseConfig): Promise<void>;

    /**
     * Drops every table of the connected database, whatever references what. Used by the destructive
     * database reset, which re-creates the whole schema afterwards.
     */
    dropAllTables(): Promise<void>;

    /**
     * @returns Whether the adapter has been initialised.
     */
    isInitialized(): boolean;

    /**
     * Lightweight connectivity check using the existing pool. Runs SELECT 1 and returns
     * true if the database is reachable. Throws with a descriptive error on failure.
     *
     * @returns True if the database responded.
     */
    ping(): Promise<boolean>;

    /**
     * Executes a SELECT-like query and returns rows.
     *
     * @param sql    The SQL query.
     * @param params The query parameters.
     * @returns The result rows.
     */
    query<T extends DbRow = DbRow>(sql: string, params?: unknown[]): Promise<T[]>;

    /**
     * Runs several reads on one connection whose transaction sees a single, consistent state of the database. A
     * caller that needs related data to match — an export, for example — must use this instead of separate queries.
     *
     * @param work The reads to run, in the order the caller needs them.
     *
     * @returns What the work function returned.
     */
    withConsistentRead<T>(work: (read: DbRead) => Promise<T>): Promise<T>;

    /**
     * Runs work on one connection inside a transaction, so that reads and writes see and lock the same state and
     * either all writes take effect or none does. Use it when a decision depends on what the same connection read.
     *
     * @param work The statements to run on the transaction connection.
     *
     * @returns What the work function returned, after the transaction committed.
     */
    withTransaction<T>(work: (transaction: IDbTransaction) => Promise<T>): Promise<T>;

    /**
     * Executes an INSERT/UPDATE/DELETE statement.
     *
     * @param sql    The SQL statement.
     * @param params The statement parameters.
     * @returns Affected rows and the last insert id.
     */
    execute(sql: string, params?: unknown[]): Promise<IDbExecuteResult>;

    /**
     * Executes an INSERT statement and returns the generated id.
     *
     * @param sql    The INSERT statement.
     * @param params The statement parameters.
     * @returns Affected rows and the generated id.
     */
    insertReturningId(sql: string, params?: unknown[]): Promise<IDbExecuteResult>;

    /**
     * Executes a multi-statement SQL string (e.g. a dump file) statement by statement.
     *
     * @param sql The SQL string containing multiple statements.
     */
    executeMultiple(sql: string): Promise<void>;

    /**
     * Runs the given statements inside one transaction on a single connection, so that either all of them take
     * effect or none does.
     *
     * @param statements The statements to run, in order.
     */
    executeTransaction(statements: IDbStatement[]): Promise<void>;

    /**
     * Closes the connection pool.
     */
    shutdown(): Promise<void>;
}
