/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

/* eslint-disable no-restricted-syntax */

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { type IncomingMessage, type ServerResponse } from "node:http";
import { resolve } from "node:path";

import { runMigrations } from "../../build/migration.js";
import { convertErrorToString } from "../core/utils.js";
import { PortableIds } from "../supplement/PortableIds.js";
import { Auth } from "./Auth.js";
import { EmailConfirmation } from "./EmailConfirmation.js";
import {
    DatabaseEngine, isValidDatabaseEngine, type IDatabaseAdapter, type IDatabaseConfig,
} from "./database.js";
import { MySqlAdapter } from "./mysql-adapter.js";
import { type IServerConfig } from "./config.js";
import { getConfigStatus } from "./config.js";
import { RequestContext } from "./RequestContext.js";
import { ScoreRoutes } from "./ScoreRoutes.js";
import { SetListRoutes } from "./SetListRoutes.js";
import { TagActions } from "./TagActions.js";
import { AuthRoutes } from "./AuthRoutes.js";
import { AdminRoutes } from "./AdminRoutes.js";
import { ArchiveRoutes } from "./archive/ArchiveRoutes.js";
import { StaticRoutes } from "./StaticRoutes.js";

export { type IServerConfig } from "./config.js";

export class Router {
    private authenticator?: Auth;
    private ctx!: RequestContext;
    private scoreRoutes!: ScoreRoutes;
    private setListRoutes!: SetListRoutes;
    private tagActions!: TagActions;
    private authRoutes!: AuthRoutes;
    private adminRoutes!: AdminRoutes;
    private archiveRoutes!: ArchiveRoutes;
    private staticRoutes!: StaticRoutes;

    public constructor(private readonly config: IServerConfig) {
    }

    public get auth(): Auth {
        return this.authenticator!;
    }

    public set auth(authenticator: Auth) {
        this.authenticator = authenticator;
        this.ctx = new RequestContext(authenticator, this.config);
        this.scoreRoutes = new ScoreRoutes(this.ctx);
        this.setListRoutes = new SetListRoutes(this.ctx);
        this.tagActions = new TagActions(this.ctx);
        this.authRoutes = new AuthRoutes(this.ctx);
        this.adminRoutes = new AdminRoutes(this.ctx);
        this.archiveRoutes = new ArchiveRoutes(this.ctx);
        this.staticRoutes = new StaticRoutes(this.ctx);
    }

    public async handleRequest(req: IncomingMessage, res: ServerResponse) {
        this.setCorsHeaders(req, res);

        if (req.method === "OPTIONS") {
            res.writeHead(204);

            res.end();

            return;
        }

        const url = this.ctx.getRequestUrl(req);
        const pathname = url.pathname;
        const action = url.searchParams.get("action");

        // Sound library static files.
        if (pathname.startsWith("/soundLib/")) {
            this.staticRoutes.serveSoundLibFile(req, res);

            return;
        }

        // API routes.
        if (pathname === "/api") {
            if (!action) {
                this.ctx.sendError(res, "Missing action");

                return;
            }

            try {
                switch (action) {
                    case "health":
                        await this.handleHealth(res);

                        break;

                    case "setup":
                        await this.handleSetup(req, res);

                        break;

                    case "testConnection":
                        await this.handleTestConnection(req, res);

                        break;

                    case "listScores":
                        await this.tagActions.handleListScores(req, res);

                        break;

                    case "getScore":
                        await this.scoreRoutes.handleGetScore(req, res);

                        break;

                    case "listDemoScores":
                        await this.scoreRoutes.handleListDemoScores(req, res);

                        break;

                    case "addScore":
                        await this.scoreRoutes.handleAddScore(req, res);

                        break;

                    case "renameEntry":
                        await this.scoreRoutes.handleRenameEntry(req, res);

                        break;

                    case "updateScore":
                        await this.scoreRoutes.handleUpdateScore(req, res);

                        break;

                    case "delete":
                        await this.scoreRoutes.handleDelete(req, res);

                        break;

                    case "listSetLists":
                        await this.setListRoutes.handleListSetLists(req, res);

                        break;

                    case "getSetList":
                        await this.setListRoutes.handleGetSetList(req, res);

                        break;

                    case "createSetList":
                        await this.setListRoutes.handleCreateSetList(req, res);

                        break;

                    case "listShareGroups":
                        await this.setListRoutes.handleListShareGroups(req, res);

                        break;

                    case "updateSetList":
                        await this.setListRoutes.handleUpdateSetList(req, res);

                        break;

                    case "reorderSetList":
                        await this.setListRoutes.handleReorderSetList(req, res);

                        break;

                    case "addSetListElement":
                        await this.setListRoutes.handleAddSetListElement(req, res);

                        break;

                    case "deleteSetListElement":
                        await this.setListRoutes.handleDeleteSetListElement(req, res);

                        break;

                    case "saveSetListEntry":
                        await this.setListRoutes.handleSaveSetListEntry(req, res);

                        break;

                    case "deleteSetList":
                        await this.setListRoutes.handleDeleteSetList(req, res);

                        break;

                    case "listTags":
                        await this.tagActions.handleListTags(req, res);

                        break;

                    case "listTagOwnerScopes":
                        await this.tagActions.handleListTagOwnerScopes(req, res);

                        break;

                    case "createTag":
                        await this.tagActions.handleCreateTag(req, res);

                        break;

                    case "updateTag":
                        await this.tagActions.handleUpdateTag(req, res);

                        break;

                    case "deleteTag":
                        await this.tagActions.handleDeleteTag(req, res);

                        break;

                    case "assignTag":
                        await this.tagActions.handleAssignTag(req, res);

                        break;

                    case "unassignTag":
                        await this.tagActions.handleUnassignTag(req, res);

                        break;

                    case "listSoundLib":
                        this.staticRoutes.handleListSoundLib(req, res);

                        break;

                    case "clearAll":
                        await this.scoreRoutes.handleClearAll(req, res);

                        break;

                    case "lockScore":
                        await this.scoreRoutes.handleLockScore(req, res);

                        break;

                    case "unlockScore":
                        await this.scoreRoutes.handleUnlockScore(req, res);

                        break;

                    case "forceUnlockScore":
                        await this.scoreRoutes.handleForceUnlockScore(req, res);

                        break;

                    case "login":
                        await this.authRoutes.handleLogin(req, res);

                        break;

                    case "register":
                        await this.authRoutes.handleRegister(req, res);

                        break;

                    case "confirmRegistration":
                        await this.authRoutes.handleConfirmRegistration(req, res);

                        break;

                    case "groupLogin":
                        await this.authRoutes.handleGroupLogin(req, res);

                        break;

                    case "listPublicGroups":
                        await this.adminRoutes.handleListPublicGroups(req, res);

                        break;

                    case "refresh":
                        await this.authRoutes.handleRefresh(req, res);

                        break;

                    case "logout":
                        await this.authRoutes.handleLogout(req, res);

                        break;

                    case "whoami":
                        await this.authRoutes.handleWhoAmI(req, res);

                        break;

                    case "createInitialAdmin":
                        await this.authRoutes.handleCreateInitialAdmin(req, res);

                        break;

                    case "listUsers":
                        await this.adminRoutes.handleListUsers(req, res);

                        break;

                    case "createUser":
                        await this.adminRoutes.handleCreateUser(req, res);

                        break;

                    case "updateUser":
                        await this.adminRoutes.handleUpdateUser(req, res);

                        break;

                    case "resendVerification":
                        await this.adminRoutes.handleResendVerification(req, res);

                        break;

                    case "deleteUser":
                        await this.adminRoutes.handleDeleteUser(req, res);

                        break;

                    case "listGroups":
                        await this.adminRoutes.handleListGroups(req, res);

                        break;

                    case "createGroup":
                        await this.adminRoutes.handleCreateGroup(req, res);

                        break;

                    case "updateGroup":
                        await this.adminRoutes.handleUpdateGroup(req, res);

                        break;

                    case "deleteGroup":
                        await this.adminRoutes.handleDeleteGroup(req, res);

                        break;

                    case "addUserToGroup":
                        await this.adminRoutes.handleAddUserToGroup(req, res);

                        break;

                    case "removeUserFromGroup":
                        await this.adminRoutes.handleRemoveUserFromGroup(req, res);

                        break;

                    case "listGroupMembers":
                        await this.adminRoutes.handleListGroupMembers(req, res);

                        break;

                    case "getPermissions":
                        await this.adminRoutes.handleGetPermissions(req, res);

                        break;

                    case "setPermissions":
                        await this.adminRoutes.handleSetPermissions(req, res);

                        break;

                    case "exportArchive":
                        await this.archiveRoutes.handleExportArchive(req, res);

                        break;

                    case "previewArchive":
                        await this.archiveRoutes.handlePreviewArchive(req, res);

                        break;

                    case "applyArchive":
                        await this.archiveRoutes.handleApplyArchive(req, res);

                        break;

                    case "listArchiveTargets":
                        await this.archiveRoutes.handleListArchiveTargets(req, res);

                        break;

                    default:
                        this.ctx.sendError(res, "Unknown action");
                }
            } catch (e) {
                console.error("API error:", convertErrorToString(e));
                this.ctx.sendError(res, "Internal server error.", 500);
            }

            return;
        }

        // Upload instrument image.
        if (pathname === "/upload-instrument-image.php" && req.method === "POST") {
            await this.staticRoutes.handleUploadInstrumentImage(req, res);

            return;
        }

        // Serve static frontend files (dist/) with SPA fallback.
        this.staticRoutes.serveStaticFile(req, res, pathname);
    };

    /**
     * Imports build/seed.sql into the given database, unless it already holds data.
     *
     * The emptiness check lives here, which makes the import idempotent and safe to trigger from any
     * code path — including a database reset, where the seed data has to come back.
     *
     * @param targetAdapter The adapter to execute the seed SQL against.
     */
    public async seedIfExists(targetAdapter: IDatabaseAdapter): Promise<void> {
        const seedPath = resolve(process.cwd(), "build", "seed.sql");

        if (!existsSync(seedPath)) {
            return;
        }

        const rows = await targetAdapter.query<{ cnt: number; }>(
            "SELECT COUNT(*) AS cnt FROM scores",
        );

        if ((rows[0]?.cnt ?? 0) > 0) {
            return;
        }

        const seedSql = readFileSync(seedPath, "utf-8");

        await targetAdapter.executeMultiple(seedSql);
        console.log("Seed data imported from build/seed.sql");
    };

    /**
     * Drops every table of the configured database and rebuilds the schema through the migration
     * pipeline, so the result is identical to a freshly installed backend: the migrations create the
     * whole schema, then the seed data and the anonymous system user are applied.
     *
     * @param adapter An adapter that is already initialised on the configured database.
     *
     * @returns The adapter that serves the rebuilt database.
     */
    public async resetDatabase(adapter: IDatabaseAdapter): Promise<IDatabaseAdapter> {
        await adapter.dropAllTables();

        this.config.database.database = await runMigrations(this.config.database);
        await adapter.shutdown();

        const freshAdapter = this.createAdapter();

        await freshAdapter.initialize(this.config.database);
        await this.seedIfExists(freshAdapter);
        await this.seedAnonymousUser(freshAdapter);

        return freshAdapter;
    };

    /**
     * Creates a database adapter based on the configured engine.
     *
     * @param engine The database engine to use. If not provided, the configured engine will be used.
     *
     * @returns An instance of a database adapter.
     */
    public createAdapter(engine?: DatabaseEngine): IDatabaseAdapter {
        switch (engine ?? this.config.database.engine) {
            case DatabaseEngine.MySQL:
            case DatabaseEngine.MariaDB:
            default:
                return new MySqlAdapter();
        }
    };

    /**
     * Seeds a system anonymous user. This user cannot log in — it exists only
     * as a permission reference for world-accessible entities.
     *
     * @param targetAdapter The database adapter.
     */
    public async seedAnonymousUser(targetAdapter: IDatabaseAdapter): Promise<void> {
        const rows = await targetAdapter.query<{ cnt: number; }>(
            "SELECT COUNT(*) AS cnt FROM users WHERE email = ?",
            [Auth.anonymousEmail],
        );

        if ((rows[0]?.cnt ?? 0) > 0) {
            return;
        }

        // Use a random 64-byte password that no one can ever log in with.
        const randomPassword = randomBytes(64).toString("hex");
        const passwordHash = await Auth.hashPassword(randomPassword);

        await PortableIds.withGeneratedIdRetry(async (id) => {
            await targetAdapter.execute(
                `INSERT INTO users (id, email, password_hash, display_name, email_verified, email_verified_at)
             VALUES (?, ?, ?, ?, 1, CURRENT_TIMESTAMP)`,
                [id, Auth.anonymousEmail, passwordHash, "Anonymous"],
            );
        });

        console.log("Seeded anonymous system user.");
    };

    /**
     * Reduces an exception to one line — stack traces and echoed SQL statements help nobody in the UI.
     *
     * @param e The exception to summarise.
     *
     * @returns The first line of the exception message, shortened to fit a message box.
     */
    private static summarizeError(e: unknown): string {
        const details = convertErrorToString(e).split("\n")[0];

        return details.length > 300 ? `${details.slice(0, 300)}…` : details;
    }

    /**
     * @param adapter The database adapter to query.
     * @param table The table to look for.
     *
     * @returns Whether the table exists and can be read.
     */
    private static async tableExists(adapter: IDatabaseAdapter, table: string): Promise<boolean> {
        try {
            await adapter.query(`SELECT 1 FROM ${table} LIMIT 1`);

            return true;
        } catch {
            return false;
        }
    }

    /**
     * Installs the given adapter again after a failed database reset closed its pool.
     *
     * @param adapter The adapter used for the failed reset attempt.
     */
    private async restoreAdapter(adapter: IDatabaseAdapter): Promise<void> {
        try {
            await adapter.initialize(this.config.database);
            await this.auth.adapter.shutdown();
            this.auth.adapter = adapter;
        } catch (e) {
            console.error("Restoring the database adapter failed:", convertErrorToString(e));
        }
    }

    private async handleHealth(res: ServerResponse) {
        const { engine, host, port, database } = this.config.database;
        const { loaded: configLoaded, error: configError } = getConfigStatus();
        const mailConfigured = EmailConfirmation.isAvailable(this.ctx);
        const responseBase = { configLoaded, configError, engine, host, port, database, mailConfigured };

        // Auth may not be injected yet during early startup.
        if (!this.authenticator) {
            this.ctx.sendJson(res, {
                ...responseBase, status: "ok", initialized: false, hasData: false, hasUsers: false,
            });

            return;
        }

        if (!this.auth.adapter.isInitialized()) {
            // Pool not created yet: the start may have happened before the database existed. Open it now, but
            // leave the schema to the setup dialog.
            const connResult = await this.auth.adapter.testConnection(this.config.database);

            if (!connResult.success) {
                this.ctx.sendJson(res, {
                    ...responseBase,
                    status: "error",
                    dbStatus: "db_unreachable",
                    dbError: `Database unreachable: ${connResult.error ?? "unknown reason"}`,
                    initialized: false,
                    hasData: false,
                    hasUsers: false,
                });

                return;
            }

            try {
                await this.auth.adapter.initialize(this.config.database);
                console.log(
                    `Backend connected via health check: ${engine} @ ${host}:${port}/${database}`,
                );
            } catch (e) {
                this.ctx.sendJson(res, {
                    ...responseBase,
                    status: "error",
                    dbStatus: "db_unreachable",
                    dbError: `Database initialisation failed: ${(e as Error).message}`,
                    initialized: false,
                    hasData: false,
                    hasUsers: false,
                });

                return;
            }
        }

        // Isolated infrastructure check — a lightweight SELECT 1 on the existing pool.
        // If this fails we know it is a connectivity problem, not a schema or data issue.
        try {
            await this.auth.adapter.ping();
        } catch (e) {
            this.ctx.sendJson(res, {
                ...responseBase,
                status: "error",
                dbStatus: "db_unreachable",
                dbError: `Database unreachable: ${(e as Error).message}`,
                initialized: false,
                hasData: false,
                hasUsers: false,
            });

            return;
        }

        // An empty database gets its schema from the setup dialog, a half-migrated one needs a reset.
        const hasMigrationHistory = await Router.tableExists(this.auth.adapter, "migration_history");
        const hasUserTable = await Router.tableExists(this.auth.adapter, "users");

        if (!hasMigrationHistory && !hasUserTable) {
            this.ctx.sendJson(res, {
                ...responseBase, status: "ok", dbStatus: "missing_schema", initialized: false,
                hasData: false, hasUsers: false,
            });

            return;
        }

        if (!hasMigrationHistory || !hasUserTable) {
            this.ctx.sendJson(res, {
                ...responseBase,
                status: "error",
                dbStatus: "schema_mismatch",
                dbError: "The database schema is incomplete. Use Reset Database to rebuild it.",
                initialized: true,
                hasData: false,
                hasUsers: false,
            });

            return;
        }

        const rows = await this.auth.adapter.query<{ cnt: number; }>(
            "SELECT COUNT(*) AS cnt FROM scores",
        );

        const hasData = (rows[0]?.cnt ?? 0) > 0;
        const anyUsers = await this.auth.hasUsers();

        this.ctx.sendJson(res, {
            ...responseBase, status: "ok", initialized: true, hasData, hasUsers: anyUsers,
        });
    };

    private async handleSetup(req: IncomingMessage, res: ServerResponse) {
        const body = await this.ctx.readJsonBody(req);

        // If the backend is already set up, only admins may reconfigure.
        // If hasUsers() fails the schema is truly broken — allow emergency reset without auth.
        if (this.auth.adapter.isInitialized()) {
            try {
                const usersExist = await this.auth.hasUsers();

                if (usersExist) {
                    const user = this.ctx.getAuthUser(req);

                    if (!user || !(await this.auth.isUserInAdminGroup(user.userId))) {
                        this.ctx.sendError(res, "Forbidden", 403);

                        return;
                    }
                }
            } catch {
                // hasUsers failed — schema is incompatible, allow emergency reset.
            }
        }

        // Merge incoming config with defaults.
        this.config.database = {
            engine: typeof body.engine === "string" && isValidDatabaseEngine(body.engine)
                ? body.engine
                : this.config.database.engine,
            host: typeof body.host === "string" ? body.host : this.config.database.host,
            port: typeof body.port === "number" ? body.port : this.config.database.port,
            database: typeof body.database === "string" ? body.database : this.config.database.database,
            user: typeof body.user === "string" ? body.user : this.config.database.user,
            password: typeof body.password === "string" ? body.password : this.config.database.password,
        };

        // Re-create the adapter if engine changed.
        const newAdapter = this.createAdapter();

        try {
            const result = await newAdapter.testConnection(this.config.database);

            if (!result.success) {
                this.ctx.sendError(res, "Connection test failed. Check your credentials.", 400);

                return;
            }

            // If overwrite is requested, drop every table and rebuild the schema from the migrations.
            if (body.overwrite) {
                try {
                    await newAdapter.initialize(this.config.database);

                    const freshAdapter = await this.resetDatabase(newAdapter);

                    await this.auth.adapter.shutdown();
                    this.auth.adapter = freshAdapter;
                    this.ctx.sendJson(res, { success: true });
                } catch (e) {
                    console.error("Overwrite failed:", convertErrorToString(e));

                    // The reset closes the pool of the adapter it was given, so a failing reset
                    // (e.g. a broken seed file) would leave the backend without a working adapter.
                    await this.restoreAdapter(newAdapter);
                    this.ctx.sendError(
                        res, `Database overwrite failed: ${Router.summarizeError(e)}`, 500,
                    );
                }

                return;
            }

            // Creating the schema is what the dialog asks for: apply every pending migration first.
            this.config.database.database = await runMigrations(this.config.database);
            await newAdapter.initialize(this.config.database);

            // Both seeding steps are idempotent: the seed data lands only in an empty database.
            await this.seedIfExists(newAdapter);
            await this.seedAnonymousUser(newAdapter);
        } catch (e) {
            console.error("Database initialisation failed:", convertErrorToString(e));
            this.ctx.sendError(
                res, `Database initialisation failed: ${Router.summarizeError(e)}`, 500,
            );

            return;
        }

        // Shutdown old adapter, activate new one.
        await this.auth.adapter.shutdown();
        this.auth.adapter = newAdapter;

        if (body.soundLibPath) {
            this.config.soundLibPath = body.soundLibPath as string;
        }

        console.log("Database setup complete.");
        this.ctx.sendJson(res, { success: true });
    };

    private async handleTestConnection(req: IncomingMessage, res: ServerResponse) {
        const user = this.ctx.getAuthUser(req);

        // During bootstrap the adapter is not yet initialized — allow unrestricted.
        if (this.auth.adapter.isInitialized()) {
            const usersExist = await this.auth.hasUsers();

            if (usersExist && (!user || !(await this.auth.isUserInAdminGroup(user.userId)))) {
                this.ctx.sendError(res, "Forbidden", 403);

                return;
            }
        }

        const body = await this.ctx.readJsonBody(req);

        const testConfig: IDatabaseConfig = {
            engine: typeof body.engine === "string" && isValidDatabaseEngine(body.engine)
                ? body.engine
                : DatabaseEngine.MySQL,
            host: typeof body.host === "string" ? body.host : "127.0.0.1",
            port: typeof body.port === "number" ? body.port : 3306,
            database: typeof body.database === "string" ? body.database : "",
            user: typeof body.user === "string" ? body.user : "root",
            password: typeof body.password === "string" ? body.password : "",
        };

        const testAdapter = this.createAdapter(testConfig.engine);

        try {
            const result = await testAdapter.testConnection(testConfig);

            await testAdapter.shutdown();

            if (result.success) {
                this.ctx.sendJson(res, { success: true });
            } else {
                this.ctx.sendJson(res, { success: false, error: result.error ?? "Connection failed." });
            }
        } catch (e: unknown) {
            console.error("testConnection error:", convertErrorToString(e));
            this.ctx.sendJson(res, { success: false, error: String(e) });
        }
    };

    /**
     * Sets CORS headers based on the request origin and the configured allowlist.
     * When no allowedOrigins are configured, sends no CORS headers (strictest default).
     *
     * @param req The incoming HTTP request.
     * @param res The HTTP response.
     */
    private setCorsHeaders(req: IncomingMessage, res: ServerResponse): void {
        const allowed = this.config.allowedOrigins;

        if (!allowed || allowed.length === 0) {
            return;
        }

        const origin = this.ctx.getHeader(req, "origin");

        if (!origin) {
            return;
        }

        if (!allowed.includes(origin)) {
            return;
        }

        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    };
}
