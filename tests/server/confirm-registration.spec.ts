/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { type IncomingMessage, type ServerResponse } from "node:http";
import { Readable } from "node:stream";

import { describe, expect, it } from "vitest";

import type { PortableId } from "../../src/supplement/PortableIds.js";
import { Auth } from "../../src/server/Auth.js";
import { type IServerConfig } from "../../src/server/config.js";
import {
    DatabaseEngine, type DbRead, type DbRow, type IDatabaseAdapter, type IDbExecuteResult, type IDbStatement,
    type IDbTransaction, type ITestConnectionResult,
} from "../../src/server/database.js";
import { AuthRoutes } from "../../src/server/AuthRoutes.js";
import { EmailConfirmation } from "../../src/server/EmailConfirmation.js";
import { ConfirmationReason } from "../../src/server/Mailer.js";
import { RequestContext } from "../../src/server/RequestContext.js";
import { testPortableId } from "../portable-id.js";

const id = testPortableId;

const config: IServerConfig = {
    host: "127.0.0.1",
    port: 3100,
    database: { engine: DatabaseEngine.MySQL, host: "", port: 0, database: "", user: "", password: "" },
    soundLibPath: "",
    registration: { enabled: false },
    mail: { host: "", port: 587, secure: false, user: "", password: "", from: "" },
};

interface IAccount {
    id: PortableId;
    email: string;
    passwordHash: string | null;
    emailVerified: boolean;
}

interface IVerification {
    email: string;
    tokenHash: string;
    purpose: ConfirmationReason;
    siteOrigin: string;
    createdAt: Date;
}

/** Answers the statements the confirmation of a link issues. */
class FakeDatabase implements IDatabaseAdapter {
    public readonly accounts: IAccount[] = [];
    public readonly verifications: IVerification[] = [];

    /**
     * Stores an open confirmation, and the account it belongs to when an administrator created it.
     *
     * @param email The address the confirmation belongs to.
     * @param purpose Why the link is sent, which decides whether an account has to exist already.
     * @param createdAt When the confirmation was requested.
     *
     * @returns The raw token of the link that was mailed.
     */
    public addConfirmation(email: string, purpose: ConfirmationReason, createdAt = new Date()): { token: string; } {
        const { raw, hash } = Auth.createEmailVerificationToken();

        this.verifications.push({
            email, tokenHash: hash, purpose, siteOrigin: "https://scores.example.com", createdAt,
        });

        if (purpose === ConfirmationReason.Activation) {
            this.accounts.push({ id: id(this.accounts.length + 1), email, passwordHash: null, emailVerified: false });
        }

        return { token: raw };
    }

    public accountOf(email: string): IAccount | undefined {
        return this.accounts.find((account) => {
            return account.email === email;
        });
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
        return Promise.resolve(this.rows(sql, params) as unknown as T[]);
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
        if (sql.startsWith("UPDATE users SET password_hash = ? WHERE email = ?")) {
            const account = this.accountOf(String(params[1]));
            if (account !== undefined) {
                account.passwordHash = String(params[0]);
            }
        }

        if (sql.startsWith("UPDATE users SET email_verified = 1")) {
            const account = this.accounts.find((entry) => {
                return entry.id === params[0];
            });

            if (account !== undefined) {
                account.emailVerified = true;
            }
        }

        if (sql.startsWith("DELETE FROM email_verifications WHERE email = ?")) {
            const index = this.verifications.findIndex((entry) => {
                return entry.email === params[0];
            });

            if (index >= 0) {
                this.verifications.splice(index, 1);
            }
        }

        if (sql.startsWith("DELETE FROM email_verifications WHERE created_at <= ?")) {
            const expiry = params[0] as Date;
            const remaining = this.verifications.filter((entry) => {
                return entry.createdAt > expiry;
            });
            this.verifications.splice(0, this.verifications.length, ...remaining);
        }

        return Promise.resolve({ affectedRows: 1, insertId: 0 });
    }

    public insertReturningId(): Promise<IDbExecuteResult> {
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
        if (sql.includes("FROM email_verifications WHERE token_hash")) {
            return this.verifications.filter((entry) => {
                return entry.tokenHash === params[0] && entry.createdAt > (params[1] as Date);
            }).map((entry) => {
                return {
                    email: entry.email,
                    purpose: entry.purpose,
                    passwordHash: null,
                    displayName: null,
                    groupName: null,
                    siteOrigin: entry.siteOrigin,
                };
            });
        }

        if (sql.includes("SELECT password_hash AS passwordHash FROM users")) {
            const account = this.accountOf(String(params[0]));

            // A missing account is answered like a missing row: the confirmation reports it later.
            return account === undefined ? [] : [{ passwordHash: account.passwordHash }];
        }

        if (sql.includes("SELECT id FROM users WHERE email = ?")) {
            const account = this.accountOf(String(params[0]));

            return account === undefined ? [] : [{ id: account.id }];
        }

        if (sql.includes("COUNT(*) AS cnt FROM user_groups")) {
            return [{ cnt: 0 }];
        }

        return [];
    }
}

interface ICapturedResponse {
    status: number;
    headers: Record<string, string>;
    body: string;
}

const createRequest = (token: string, fields?: Record<string, string>): IncomingMessage => {
    const body = fields === undefined ? undefined : new URLSearchParams(fields).toString();
    const headers: Record<string, string> = { host: "scores.example.com" };

    if (body !== undefined) {
        headers["content-type"] = "application/x-www-form-urlencoded";
    }

    const chunks = body === undefined ? [] : [Buffer.from(body)];

    return Object.assign(Readable.from(chunks), {
        url: `/api?action=confirmRegistration&token=${token}`,
        method: body === undefined ? "GET" : "POST",
        headers,
        socket: { remoteAddress: "127.0.0.1" },
    }) as unknown as IncomingMessage;
};

const createResponse = (): { res: ServerResponse; captured: ICapturedResponse; } => {
    const captured: ICapturedResponse = { status: 0, headers: {}, body: "" };

    const res = {
        writeHead: (status: number, headers?: Record<string, string>) => {
            captured.status = status;
            Object.assign(captured.headers, headers ?? {});

            return res;
        },
        setHeader: (name: string, value: string) => {
            captured.headers[name.toLowerCase()] = value;
        },
        end: (payload?: string) => {
            captured.body = payload ?? "";
        },
    } as unknown as ServerResponse;

    return { res, captured };
};

const setup = (): { database: FakeDatabase; routes: AuthRoutes; } => {
    const database = new FakeDatabase();

    return { database, routes: new AuthRoutes(new RequestContext(new Auth(database), config)) };
};

// ---------------------------------------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------------------------------------

describe("AuthRoutes.handleConfirmRegistration", () => {
    it("asks the owner of an administrator-created account for a password", async () => {
        const { database, routes } = setup();
        const { token } = database.addConfirmation("new@example.com", ConfirmationReason.Activation);
        const { res, captured } = createResponse();

        await routes.handleConfirmRegistration(createRequest(token), res);

        expect(captured.status).toBe(200);
        expect(captured.body).toContain("Choose your password");
        expect(captured.body).toContain("new@example.com");
        expect(captured.body).toContain("name=\"password\"");
        expect(captured.body).toContain("name=\"passwordAgain\"");
        expect(captured.body).toContain(`action="/api?action=confirmRegistration&amp;token=${token}"`);

        // Nothing was confirmed yet: the form comes first, and the link stays usable.
        expect(database.accountOf("new@example.com")?.emailVerified).toBe(false);
        expect(database.verifications).toHaveLength(1);
    });

    it("refuses a password shorter than six characters", async () => {
        const { database, routes } = setup();
        const { token } = database.addConfirmation("new@example.com", ConfirmationReason.Activation);
        const { res, captured } = createResponse();

        await routes.handleConfirmRegistration(
            createRequest(token, { password: "12345", passwordAgain: "12345" }), res);

        expect(captured.status).toBe(400);
        expect(captured.body).toContain("Password must be at least 6 characters");
        expect(database.accountOf("new@example.com")?.passwordHash).toBeNull();
    });

    it("refuses two passwords that differ", async () => {
        const { database, routes } = setup();
        const { token } = database.addConfirmation("new@example.com", ConfirmationReason.Activation);
        const { res, captured } = createResponse();

        await routes.handleConfirmRegistration(
            createRequest(token, { password: "secret123", passwordAgain: "secret124" }), res);

        expect(captured.status).toBe(400);
        expect(captured.body).toContain("The two passwords do not match");
        expect(database.accountOf("new@example.com")?.passwordHash).toBeNull();
    });

    it("stores the chosen password and confirms the address", async () => {
        const { database, routes } = setup();
        const { token } = database.addConfirmation("new@example.com", ConfirmationReason.Activation);
        const { res, captured } = createResponse();

        await routes.handleConfirmRegistration(
            createRequest(token, { password: "secret123", passwordAgain: "secret123" }), res);

        const account = database.accountOf("new@example.com")!;

        expect(captured.status).toBe(200);
        expect(captured.body).toContain("Your address is confirmed");
        expect(account.emailVerified).toBe(true);
        expect(await Auth.verifyPassword("secret123", account.passwordHash!)).toBe(true);
        expect(database.verifications).toHaveLength(0);
    });

    it("deletes confirmation records after their 24-hour validity period", async () => {
        const database = new FakeDatabase();
        const hour = 60 * 60 * 1000;
        const now = Date.now();
        database.addConfirmation("expired@example.com", ConfirmationReason.Registration, new Date(now - (25 * hour)));
        database.addConfirmation("active@example.com", ConfirmationReason.Registration, new Date(now - (23 * hour)));

        await EmailConfirmation.cleanupExpired(new RequestContext(new Auth(database), config));

        expect(database.verifications.map((entry) => {
            return entry.email;
        })).toEqual(["active@example.com"]);
    });

    it("answers a link whose token is unknown with the page that says so", async () => {
        const { routes } = setup();
        const { res, captured } = createResponse();

        await routes.handleConfirmRegistration(createRequest("unknown-token"), res);

        expect(captured.status).toBe(410);
        expect(captured.body).toContain("This link is no longer valid");
    });
});
