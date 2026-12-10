/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { type IncomingMessage, type ServerResponse } from "node:http";

import { ApiErrorCode } from "../core/types/api.js";
import { PortableIds, type PortableId } from "../supplement/PortableIds.js";
import { Auth, type ITokenPayload, LoginAuditEvent, EntityType } from "./Auth.js";
import { EmailConfirmation, type IPendingConfirmation } from "./EmailConfirmation.js";
import { ConfirmationReason, Mailer } from "./Mailer.js";
import { type RequestContext } from "./RequestContext.js";

/** The account a confirmation produced, or the reason it was refused. */
type IConfirmationOutcome = { payload: ITokenPayload; } | { error: string; };

export class AuthRoutes {
    /**
     * The look of the pages a confirmation link answers with. They are served without the application's styles, so
     * they carry the palette of its default theme themselves: white surfaces on a light container, the VS Code blue
     * as accent, and the same field and button shapes the app draws. The dark scheme is the app's dark theme.
     */
    private static readonly pageStyle = [
        "<style>",
        ":root{--surface:#ffffff;--container:#f3f3f3;--outline:#c4c4c4;--content:#000000;",
        "--muted:color-mix(in srgb,#000000 60%,transparent);--primary:#007acc;--primary-content:#ffffff;",
        "--error:#a1260d}",
        "@media (prefers-color-scheme:dark){:root{--surface:#1e1e1e;--container:#252526;",
        "--outline:#4d4d4d;--content:#d4d4d4;--muted:color-mix(in srgb,#d4d4d4 60%,transparent);",
        "--primary:#0e639c;--primary-content:#ffffff;--error:#f48771}}",
        "html{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:var(--container);",
        "color:var(--content)}",
        "main{max-width:460px;margin:12vh auto;padding:28px;background:var(--surface);",
        "border:1px solid var(--outline);border-radius:8px}",
        "h1{margin:0 0 8px;font-size:22px;line-height:28px}",
        "p{margin:0 0 16px;font-size:14px;line-height:1.5}",
        ".link a{display:inline-block;height:34px;padding:0 16px;line-height:34px;font-size:14px;",
        "font-weight:600;color:var(--primary-content);background:var(--primary);border-radius:6px;",
        "text-decoration:none}",
        "label{display:block;margin:0 0 4px;font-size:13px;font-weight:600}",
        "input{box-sizing:border-box;width:100%;height:34px;margin:0 0 14px;padding:0 10px;",
        "font:inherit;font-size:14px;color:var(--content);background:var(--surface);",
        "border:1px solid var(--outline);border-radius:6px}",
        "input:focus{border-color:var(--primary);outline:2px solid var(--primary);outline-offset:2px}",
        ".note{margin:-6px 0 16px;font-size:13px;color:var(--muted)}",
        ".error{margin:0 0 16px;padding:10px 14px;border:1px solid var(--outline);border-radius:8px;",
        "background:color-mix(in srgb,var(--error) 12%,var(--surface));font-size:13px}",
        "button{height:34px;padding:0 16px;font:inherit;font-size:14px;font-weight:600;",
        "color:var(--primary-content);background:var(--primary);border:0;border-radius:6px;",
        "cursor:pointer}",
        "button:hover{background:color-mix(in srgb,var(--primary) 85%,#000000)}",
        "</style>",
    ].join("");

    public constructor(private readonly ctx: RequestContext) { }

    public async handleLogin(req: IncomingMessage, res: ServerResponse) {
        const body = await this.ctx.readJsonBody(req);
        const email = Auth.normalizeEmail(String(body.email ?? ""));
        const password = String(body.password ?? "");

        if (!email || !password) {
            this.ctx.sendError(res, "Email address and password required");

            return;
        }

        const rlKey = this.ctx.rateLimitKey(req, email);

        if (this.ctx.checkRateLimit(rlKey)) {
            this.ctx.sendError(res, "Too many attempts. Try again later.", 429);

            return;
        }

        const rows = await this.ctx.auth.adapter.query<{
            id: PortableId; email: string; passwordHash: string | null;
            displayName: string; emailVerified: number | boolean;
        }>(
            "SELECT id, email, password_hash AS passwordHash, display_name AS displayName," +
            " email_verified AS emailVerified FROM users WHERE email = ?",
            [email],
        );

        if (rows.length === 0) {
            this.ctx.recordFailedAttempt(rlKey);
            this.ctx.sendError(res, "Invalid email address or password", 401, ApiErrorCode.InvalidCredentials);

            return;
        }

        const user = rows[0];

        // An account an administrator created gets its password from the link in the invitation mail, so there is
        // nothing to compare before that, and the message says where the password comes from.
        if (!user.passwordHash) {
            this.ctx.sendError(
                res,
                "This account has no password yet. Open the link in the invitation mail to choose one.",
                403,
                "noPassword",
            );

            return;
        }

        const valid = await Auth.verifyPassword(password, user.passwordHash);

        if (!valid) {
            this.ctx.recordFailedAttempt(rlKey);
            this.ctx.sendError(res, "Invalid email address or password", 401, ApiErrorCode.InvalidCredentials);

            return;
        }

        if (!user.emailVerified) {
            this.ctx.sendError(
                res,
                "This email address is not confirmed yet. Open the link in the mail we sent you.",
                403,
                "unverified",
            );

            return;
        }

        this.ctx.clearRateLimit(rlKey);

        const admin = await this.ctx.auth.isUserInAdminGroup(user.id);

        const payload: ITokenPayload = {
            userId: user.id,
            email: user.email,
            isAdmin: admin,
        };

        const accessToken = await this.startSession(req, res, payload, LoginAuditEvent.Login);

        const [capabilities, groupIds] = await Promise.all([
            this.ctx.auth.buildCapabilities(payload),
            this.groupIdsOf(user.id),
        ]);

        this.ctx.sendJson(res, {
            token: accessToken,
            user: {
                id: user.id,
                email: user.email,
                displayName: user.displayName,
                isAdmin: payload.isAdmin,
                groupIds,
            },
            capabilities,
        });
    };

    /**
     * Starts a registration for a visitor. The account itself is created when the visitor opens the link in the mail
     * this action sends, so an address that is never confirmed leaves no account behind. The new account starts
     * without group membership and therefore without capabilities; the backend decides that, never the client.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleRegister(req: IncomingMessage, res: ServerResponse) {
        if (!this.ctx.config.registration.enabled) {
            this.ctx.sendError(res, "Registration is disabled on this installation.", 403, "registrationDisabled");

            return;
        }

        if (!EmailConfirmation.isAvailable(this.ctx)) {
            this.ctx.sendError(
                res,
                "Registration is not available: this installation has no mail account to confirm addresses.",
                403,
                "mailMissing",
            );

            return;
        }

        const rlKey = this.ctx.rateLimitKey(req, "#register");

        if (this.ctx.checkRateLimit(rlKey)) {
            this.ctx.sendError(res, "Too many attempts. Try again later.", 429);

            return;
        }

        // Every attempt counts, so one client cannot send confirmation mails in a loop. The attempt that reaches
        // the threshold is answered as blocked.
        if (this.ctx.recordFailedAttempt(rlKey)) {
            this.ctx.sendError(res, "Too many attempts. Try again later.", 429);

            return;
        }

        const body = await this.ctx.readJsonBody(req);
        const email = Auth.normalizeEmail(String(body.email ?? ""));
        const password = String(body.password ?? "");
        const displayName = String(body.displayName ?? "").trim() || email;

        if (!Auth.isValidEmail(email)) {
            this.ctx.sendError(res, "Please enter a valid email address.");

            return;
        }

        if (password.length < 6) {
            this.ctx.sendError(res, "The password needs at least 6 characters.");

            return;
        }

        const users = await this.ctx.auth.adapter.query<{ id: PortableId; }>(
            "SELECT id FROM users WHERE email = ?",
            [email],
        );

        if (users.length > 0) {
            this.ctx.sendError(res, "That email address is already registered.", 409);

            return;
        }

        const sent = await EmailConfirmation.request(this.ctx, req, {
            email,
            purpose: ConfirmationReason.Registration,
            passwordHash: await Auth.hashPassword(password),
            displayName,
        });

        if (!sent) {
            this.ctx.sendError(res, "The confirmation mail could not be sent. Please try again later.", 502);

            return;
        }

        this.ctx.sendJson(res, { pending: true, email }, 202);
    };

    /**
     * Opens the link of a confirmation mail. The account behind the link is created, or marked as confirmed, and the
     * response leads the browser back to the site that asked for the confirmation, with a session cookie set.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleConfirmRegistration(req: IncomingMessage, res: ServerResponse) {
        const url = this.ctx.getRequestUrl(req);
        const token = url.searchParams.get("token") ?? "";
        const oldest = new Date(Date.now() - (Auth.emailVerificationExpiryHours * 60 * 60 * 1000));

        const rows = await this.ctx.auth.adapter.query<{
            email: string; purpose: ConfirmationReason; passwordHash: string | null;
            displayName: string | null; groupName: string | null; siteOrigin: string | null;
        }>(
            "SELECT email, purpose, password_hash AS passwordHash, display_name AS displayName," +
            " group_name AS groupName, site_origin AS siteOrigin" +
            " FROM email_verifications WHERE token_hash = ? AND created_at > ?",
            [Auth.hashVerificationToken(token), oldest],
        );

        if (rows.length === 0) {
            this.sendConfirmationPage(res, 410, "This link is no longer valid",
                "The confirmation link was already used or has expired. Start the registration again to get a "
                + "new one.");

            return;
        }

        const row = rows[0];
        const pending: IPendingConfirmation = {
            email: row.email,
            purpose: row.purpose,
            passwordHash: row.passwordHash ?? undefined,
            displayName: row.displayName ?? undefined,
            groupName: row.groupName ?? undefined,
        };

        if (!await this.askForPassword(req, res, token, pending)) {
            return;
        }

        const outcome = await this.confirmAccount(pending);
        if ("error" in outcome) {
            this.sendConfirmationPage(res, 403, "The address could not be confirmed", outcome.error);

            return;
        }

        await this.ctx.auth.adapter.execute("DELETE FROM email_verifications WHERE email = ?", [pending.email]);
        await this.startSession(req, res, outcome.payload, LoginAuditEvent.Login);

        // The page hands the refresh cookie to the application, which exchanges it for an access token on start.
        const siteOrigin = row.siteOrigin ?? url.origin;
        this.sendConfirmationPage(res, 200, "Your address is confirmed",
            "You are signed in now. The score book opens in a moment.", `${siteOrigin}/`);
    };

    public async handleGroupLogin(req: IncomingMessage, res: ServerResponse) {
        const body = await this.ctx.readJsonBody(req);
        const groupName = String(body.groupName ?? "").trim();
        const password = String(body.password ?? "");

        if (!groupName || !password) {
            this.ctx.sendError(res, "Group name and password required");

            return;
        }

        const rlKey = this.ctx.rateLimitKey(req, groupName);

        if (this.ctx.checkRateLimit(rlKey)) {
            this.ctx.sendError(res, "Too many attempts. Try again later.", 429);

            return;
        }

        const rows = await this.ctx.auth.adapter.query<{
            id: PortableId; name: string; passwordHash: string | null;
        }>(
            "SELECT id, name, password_hash AS passwordHash FROM `groups` WHERE name = ?",
            [groupName],
        );

        const hash = rows[0]?.passwordHash;
        if (rows.length === 0 || !hash) {
            this.ctx.recordFailedAttempt(rlKey);
            this.ctx.sendError(res, "Invalid group name or password", 401);

            return;
        }

        const group = rows[0];
        const valid = await Auth.verifyPassword(password, hash);

        if (!valid) {
            this.ctx.recordFailedAttempt(rlKey);
            this.ctx.sendError(res, "Invalid group name or password", 401);

            return;
        }

        this.ctx.clearRateLimit(rlKey);

        const anonRows = await this.ctx.auth.adapter.query<{
            id: PortableId; email: string; displayName: string;
        }>(
            "SELECT id, email, display_name AS displayName FROM users WHERE email = ?",
            [Auth.anonymousEmail],
        );

        if (anonRows.length === 0) {
            this.ctx.sendError(res, "Anonymous user not found", 500);

            return;
        }

        const anon = anonRows[0];

        const payload: ITokenPayload = {
            userId: anon.id,
            email: anon.email,
            isAdmin: false,
            authType: "group",
            groupId: group.id,
        };

        const accessToken = await this.startSession(req, res, payload, LoginAuditEvent.GroupLogin);

        await this.ctx.auth.adapter.execute(
            "UPDATE `groups` SET last_login = NOW() WHERE id = ?",
            [group.id],
        );

        const capabilities = await this.ctx.auth.buildCapabilities(payload);

        this.ctx.sendJson(res, {
            token: accessToken,
            user: {
                id: anon.id,
                email: anon.email,
                displayName: anon.displayName,
                isAdmin: false,
                groupIds: [group.id],
            },
            group: {
                id: group.id,
                name: group.name,
            },
            capabilities,
        });
    };

    public async handleRefresh(req: IncomingMessage, res: ServerResponse) {
        const rawToken = this.ctx.getCookie(req, "refreshToken");

        if (!rawToken) {
            this.ctx.sendError(res, "No refresh token", 401);

            return;
        }

        const result = await this.ctx.auth.verifyAndRotateRefreshToken(rawToken);

        if (!result) {
            this.ctx.clearRefreshTokenCookie(res);
            this.ctx.sendError(res, "Invalid or expired refresh token", 401);

            return;
        }

        const rows = await this.ctx.auth.adapter.query<{ id: PortableId; email: string; }>(
            "SELECT id, email FROM users WHERE id = ?",
            [result.userId],
        );

        if (rows.length === 0) {
            this.ctx.clearRefreshTokenCookie(res);
            this.ctx.sendError(res, "User no longer exists", 401);

            return;
        }

        const user = rows[0];
        const admin = await this.ctx.auth.isUserInAdminGroup(user.id);

        const authType = result.authType;
        const groupId = result.groupId;

        const accessToken = Auth.createAccessToken({
            userId: user.id,
            email: user.email,
            isAdmin: admin,
            authType,
            groupId,
        });

        this.ctx.setRefreshTokenCookie(res, result.newRawToken, Auth.refreshTokenExpirySeconds);

        await this.ctx.auth.recordLoginAudit(
            user.id, LoginAuditEvent.Refresh, groupId, this.ctx.getClientIp(req),
        );

        this.ctx.sendJson(res, { token: accessToken });
    };

    public async handleLogout(req: IncomingMessage, res: ServerResponse) {
        const user = this.ctx.getAuthUser(req);

        if (user) {
            // Clearing the stored hash ends the session even if the cookie was captured before.
            await this.ctx.auth.adapter.execute(
                "UPDATE users SET refresh_token_hash = NULL WHERE id = ?",
                [user.userId],
            );

            await this.ctx.auth.recordLoginAudit(
                user.userId, LoginAuditEvent.Logout, undefined, this.ctx.getClientIp(req),
            );
        }

        this.ctx.clearRefreshTokenCookie(res);
        this.ctx.sendJson(res, { success: true });
    };

    public async handleWhoAmI(req: IncomingMessage, res: ServerResponse) {
        const user = this.ctx.getAuthUser(req);

        if (!user) {
            const capabilities = await this.ctx.auth.buildCapabilities(undefined);

            this.ctx.sendJson(res, { authenticated: false, capabilities });

            return;
        }

        const rows = await this.ctx.auth.adapter.query<{
            id: PortableId; email: string; displayName: string;
        }>(
            "SELECT id, email, display_name AS displayName FROM users WHERE id = ?",
            [user.userId],
        );

        if (rows.length === 0) {
            const capabilities = await this.ctx.auth.buildCapabilities(undefined);

            this.ctx.sendJson(res, { authenticated: false, capabilities });

            return;
        }

        const dbUser = rows[0];
        const admin = await this.ctx.auth.isUserInAdminGroup(dbUser.id);
        const payload: ITokenPayload = {
            userId: dbUser.id,
            email: dbUser.email,
            isAdmin: admin,
            authType: user.authType,
            groupId: user.groupId,
        };
        const [capabilities, groupIds] = await Promise.all([
            this.ctx.auth.buildCapabilities(payload),
            this.groupIdsOf(dbUser.id, user.authType === "group" ? user.groupId : undefined),
        ]);

        let group: { id: PortableId; name: string; } | undefined;
        if (user.authType === "group" && user.groupId !== undefined) {
            const groupRows = await this.ctx.auth.adapter.query<{ id: PortableId; name: string; }>(
                "SELECT id, name FROM `groups` WHERE id = ?",
                [user.groupId],
            );

            if (groupRows.length > 0) {
                group = { id: groupRows[0].id, name: groupRows[0].name };
            }
        }

        this.ctx.sendJson(res, {
            authenticated: true,
            user: {
                id: dbUser.id,
                email: dbUser.email,
                displayName: dbUser.displayName,
                isAdmin: admin,
                groupIds,
            },
            group,
            capabilities,
        });
    };

    /**
     * Starts the initial administrator of a fresh installation. Like every other account, the administrator only
     * comes into existence when the link in the confirmation mail is opened, so the backend needs a mail account
     * before an installation can be finished.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleCreateInitialAdmin(req: IncomingMessage, res: ServerResponse) {
        const usersExist = await this.ctx.auth.hasUsers();

        if (usersExist) {
            this.ctx.sendError(res, "Admin user already exists.", 403);

            return;
        }

        if (!EmailConfirmation.isAvailable(this.ctx)) {
            this.ctx.sendError(
                res,
                "Finishing the installation needs a mail account. Add the mail settings to backend-config.json "
                + "and restart the backend.",
                503,
                "mailMissing",
            );

            return;
        }

        const rlKey = this.ctx.rateLimitKey(req, "#setup");

        if (this.ctx.checkRateLimit(rlKey) || this.ctx.recordFailedAttempt(rlKey)) {
            this.ctx.sendError(res, "Too many attempts. Try again later.", 429);

            return;
        }

        const body = await this.ctx.readJsonBody(req);
        const email = Auth.normalizeEmail(String(body.email ?? ""));
        const password = String(body.password ?? "");
        const displayName = String(body.displayName ?? "").trim() || email;
        const groupName = String(body.groupName ?? "My first group").trim() || "My first group";

        if (!Auth.isValidEmail(email)) {
            this.ctx.sendError(res, "Please enter a valid email address.");

            return;
        }

        if (password.length < 6) {
            this.ctx.sendError(res, "Password must be at least 6 characters");

            return;
        }

        const sent = await EmailConfirmation.request(this.ctx, req, {
            email,
            purpose: ConfirmationReason.InitialAdmin,
            passwordHash: await Auth.hashPassword(password),
            displayName,
            groupName,
        });

        if (!sent) {
            this.ctx.sendError(res, "The confirmation mail could not be sent. Please try again later.", 502);

            return;
        }

        this.ctx.clearRateLimit(rlKey);
        this.ctx.sendJson(res, { pending: true, email }, 202);
    };

    /**
     * @param pending The stored confirmation.
     *
     * @returns The session payload of the account it belongs to, or the reason the confirmation is refused.
     */
    private async confirmAccount(pending: IPendingConfirmation): Promise<IConfirmationOutcome> {
        switch (pending.purpose) {
            case ConfirmationReason.Activation: {
                return this.confirmAdminCreatedAccount(pending.email);
            }

            case ConfirmationReason.Registration: {
                return this.confirmRegistration(pending);
            }

            case ConfirmationReason.InitialAdmin: {
                return this.confirmInitialAdmin(pending);
            }

            default: {
                return { error: "This link does not belong to a known confirmation." };
            }
        }
    }

    /**
     * @param email The address of the account an administrator created.
     *
     * @returns The session payload of the now confirmed account, or the reason it cannot be confirmed.
     */
    private async confirmAdminCreatedAccount(email: string): Promise<IConfirmationOutcome> {
        const rows = await this.ctx.auth.adapter.query<{ id: PortableId; }>(
            "SELECT id FROM users WHERE email = ?",
            [email],
        );

        if (rows.length === 0) {
            return { error: "The account this link belongs to does not exist any more." };
        }

        const userId = rows[0].id;

        await this.ctx.auth.adapter.execute(
            "UPDATE users SET email_verified = 1, email_verified_at = CURRENT_TIMESTAMP WHERE id = ?",
            [userId],
        );

        return { payload: { userId, email, isAdmin: await this.ctx.auth.isUserInAdminGroup(userId) } };
    }

    /**
     * @param pending The stored registration.
     *
     * @returns The session payload of the created account, or the reason the registration cannot be completed.
     */
    private async confirmRegistration(pending: IPendingConfirmation): Promise<IConfirmationOutcome> {
        if (pending.passwordHash === undefined) {
            return { error: "The registration this link belongs to is incomplete." };
        }

        const existing = await this.ctx.auth.adapter.query<{ id: PortableId; }>(
            "SELECT id FROM users WHERE email = ?",
            [pending.email],
        );

        if (existing.length > 0) {
            return { error: "That email address is already registered." };
        }

        const { id } = await PortableIds.withGeneratedIdRetry(async (userId) => {
            await this.ctx.auth.adapter.execute(
                "INSERT INTO users (id, email, password_hash, display_name, email_verified, email_verified_at)" +
                " VALUES (?, ?, ?, ?, 1, CURRENT_TIMESTAMP)",
                [userId, pending.email, pending.passwordHash, pending.displayName ?? pending.email],
            );
        });

        return { payload: { userId: id, email: pending.email, isAdmin: false } };
    }

    /**
     * @param pending The stored initial administrator.
     *
     * @returns The session payload of the administrator, or the reason the installation cannot be finished.
     */
    private async confirmInitialAdmin(pending: IPendingConfirmation): Promise<IConfirmationOutcome> {
        if (pending.passwordHash === undefined) {
            return { error: "The installation this link belongs to is incomplete." };
        }

        if (await this.ctx.auth.hasUsers()) {
            return { error: "An administrator account already exists on this installation." };
        }

        const userId = await this.createInitialAdminAccount(
            pending.email,
            pending.passwordHash,
            pending.displayName ?? pending.email,
            pending.groupName ?? "My first group",
        );

        return { payload: { userId, email: pending.email, isAdmin: true } };
    }

    /**
     * Creates the first account of an installation: the administrator as a member of the Admins group the baseline
     * schema holds, the initial group, and ownership of every entity that has none yet.
     *
     * @param email The address of the administrator.
     * @param passwordHash The already hashed password.
     * @param displayName The name shown for the administrator.
     * @param groupName The group the installation starts with.
     *
     * @returns The id of the created administrator.
     */
    private async createInitialAdminAccount(email: string, passwordHash: string, displayName: string,
        groupName: string): Promise<PortableId> {
        const adminGroupId = await this.ctx.auth.getAdminGroupId();
        if (adminGroupId === undefined) {
            throw new Error(`The database holds no "${Auth.adminGroupName}" group; the baseline schema is incomplete.`);
        }

        const { id: userId } = await PortableIds.withGeneratedIdRetry(async (id) => {
            await this.ctx.auth.adapter.execute(
                `INSERT INTO users (id, email, password_hash, display_name, email_verified, email_verified_at)
                 VALUES (?, ?, ?, ?, 1, CURRENT_TIMESTAMP)`,
                [id, email, passwordHash, displayName],
            );
        });

        await this.ctx.auth.adapter.execute(
            "INSERT INTO user_groups (user_id, group_id) VALUES (?, ?)",
            [userId, adminGroupId],
        );

        const defaultGroupRows = await this.ctx.auth.adapter.query<{ id: PortableId; }>(
            "SELECT id FROM `groups` WHERE name = ?", [groupName],
        );

        let defaultGroupId: PortableId;

        if (defaultGroupRows.length > 0) {
            defaultGroupId = defaultGroupRows[0].id;
        } else {
            const createdGroup = await PortableIds.withGeneratedIdRetry(async (id) => {
                await this.ctx.auth.adapter.execute(
                    "INSERT INTO `groups` (id, name, description, color_index) VALUES (?, ?, ?, ?)",
                    [id, groupName, "", 3],
                );
            });
            defaultGroupId = createdGroup.id;
        }

        const orphanScores = await this.ctx.auth.adapter.query<{ id: PortableId; }>(
            `SELECT s.id FROM scores s
         WHERE NOT EXISTS (
             SELECT 1 FROM permissions p
             WHERE p.entity_type = 'score' AND p.entity_id = s.id
         )`,
        );

        for (const s of orphanScores) {
            await this.ctx.auth.setOwner(EntityType.Score, s.id, userId);

            if (defaultGroupId) {
                await this.ctx.auth.addEntityGroup(EntityType.Score, s.id, defaultGroupId, false);
            }
        }

        console.log(
            `Assigned permissions: ${orphanScores.length} scores → owner=${email}, group=${groupName}.`,
        );
        console.log(`Initial admin user created: id=${userId}, email=${email}.`);

        return userId;
    }

    /**
     * Asks the person behind an activation link to choose the password of their account, because an administrator
     * created it without one. A submitted choice is stored on the account, which lets the confirmation go on as
     * usual.
     *
     * @param req The incoming HTTP request, whose body carries the choice once the form was submitted.
     * @param res The response to write to.
     * @param token The token of the link, which the form posts back.
     * @param pending The confirmation the link belongs to.
     *
     * @returns Whether the link may go on confirming the address, which is false when the answer was the form.
     */
    private async askForPassword(req: IncomingMessage, res: ServerResponse, token: string,
        pending: IPendingConfirmation): Promise<boolean> {
        if (pending.purpose !== ConfirmationReason.Activation) {
            return true;
        }

        const rows = await this.ctx.auth.adapter.query<{ passwordHash: string | null; }>(
            "SELECT password_hash AS passwordHash FROM users WHERE email = ?",
            [pending.email],
        );

        // A confirmed or already complete account needs no form; a missing one is reported by the confirmation.
        if (rows.length === 0 || rows[0].passwordHash !== null) {
            return true;
        }

        const form = await this.ctx.readFormBody(req);
        const password = form.get("password") ?? "";
        const repeated = form.get("passwordAgain") ?? "";

        if (password === "" && repeated === "") {
            this.sendPasswordPage(res, 200, token, pending.email);

            return false;
        }

        if (password.length < 6) {
            this.sendPasswordPage(res, 400, token, pending.email, "Password must be at least 6 characters");

            return false;
        }

        if (password !== repeated) {
            this.sendPasswordPage(res, 400, token, pending.email, "The two passwords do not match");

            return false;
        }

        await this.ctx.auth.adapter.execute(
            "UPDATE users SET password_hash = ? WHERE email = ?",
            [await Auth.hashPassword(password), pending.email],
        );

        return true;
    }

    /**
     * Writes the form that asks for the password of an account an administrator created.
     *
     * @param res The response to write to.
     * @param status The HTTP status code.
     * @param token The token of the confirmation link, posted back with the choice.
     * @param email The address the account belongs to.
     * @param problem A note above the form, for a choice that was refused.
     */
    private sendPasswordPage(res: ServerResponse, status: number, token: string, email: string,
        problem?: string): void {
        const action = `/api?action=confirmRegistration&token=${encodeURIComponent(token)}`;
        const error = problem === undefined
            ? ""
            : `<p class="error">${Mailer.escapeHtml(problem)}</p>`;

        res.writeHead(status, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
        });

        res.end([
            "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">",
            "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">",
            "<title>Animada Score Book</title>",
            AuthRoutes.pageStyle,
            "</head><body><main>",
            "<h1>Choose your password</h1>",
            `<p>The account for ${Mailer.escapeHtml(email)} is ready. `
            + "Choose the password you want to sign in with.</p>",
            error,
            `<form method="post" action="${Mailer.escapeHtml(action)}">`,
            "<label for=\"password\">Password</label>",
            "<input id=\"password\" name=\"password\" type=\"password\" minlength=\"6\" required autofocus>",
            "<label for=\"passwordAgain\">Repeat the password</label>",
            "<input id=\"passwordAgain\" name=\"passwordAgain\" type=\"password\" minlength=\"6\" required>",
            "<p class=\"note\">At least 6 characters.</p>",
            "<button type=\"submit\">Save password and continue</button>",
            "</form>",
            "</main></body></html>",
        ].join(""));
    }

    /**
     * Writes the page a confirmation link ends on. On success it carries a redirect to the site the confirmation
     * came from, so the visitor lands in the score book without another click.
     *
     * @param res The response to write to.
     * @param status The HTTP status code.
     * @param heading The headline of the page.
     * @param message The sentence that explains the outcome.
     * @param continueUrl Where the page leads on, if anywhere.
     */
    private sendConfirmationPage(res: ServerResponse, status: number, heading: string, message: string,
        continueUrl?: string): void {
        const escapedUrl = continueUrl === undefined ? undefined : Mailer.escapeHtml(continueUrl);
        const redirect = escapedUrl === undefined
            ? ""
            : `<meta http-equiv="refresh" content="2;url=${escapedUrl}">`;
        const link = escapedUrl === undefined
            ? ""
            : `<p class="link"><a href="${escapedUrl}">Open the score book</a></p>`;

        res.writeHead(status, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
        });

        res.end([
            "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">",
            "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">",
            redirect,
            "<title>Animada Score Book</title>",
            AuthRoutes.pageStyle,
            "</head><body><main>",
            `<h1>${Mailer.escapeHtml(heading)}</h1>`,
            `<p>${Mailer.escapeHtml(message)}</p>`,
            link,
            "</main></body></html>",
        ].join(""));
    }

    /**
     * Stores the refresh token of a session, records the login and sets the cookie.
     *
     * @param req The incoming HTTP request.
     * @param res The response to set the cookie on.
     * @param payload The account the session belongs to.
     * @param event The audit event the session start is recorded as.
     *
     * @returns The access token of the new session.
     */
    private async startSession(req: IncomingMessage, res: ServerResponse, payload: ITokenPayload,
        event: LoginAuditEvent): Promise<string> {
        const refreshToken = Auth.createRefreshToken();

        await this.ctx.auth.adapter.execute(
            "UPDATE users SET refresh_token_hash = ?, auth_type = ?, group_id = ? WHERE id = ?",
            [refreshToken.hash, payload.authType ?? null, payload.groupId ?? null, payload.userId],
        );

        await this.ctx.auth.recordLoginAudit(
            payload.userId, event, payload.groupId, this.ctx.getClientIp(req),
        );

        this.ctx.setRefreshTokenCookie(res, refreshToken.raw, refreshToken.maxAge);

        return Auth.createAccessToken(payload);
    }

    /**
     * @param userId The user whose memberships are collected.
     * @param sessionGroupId The group a group-password session logged in through, if there is one.
     *
     * @returns The ids of the groups the session belongs to.
     */
    private async groupIdsOf(userId: PortableId, sessionGroupId?: PortableId): Promise<PortableId[]> {
        // A group session carries only the group it logged in through, not the memberships of its account.
        if (sessionGroupId !== undefined) {
            return [sessionGroupId];
        }

        const rows = await this.ctx.auth.adapter.query<{ groupId: PortableId; }>(
            "SELECT group_id AS groupId FROM user_groups WHERE user_id = ?",
            [userId],
        );

        return rows.map((row) => {
            return row.groupId;
        });
    }
}
