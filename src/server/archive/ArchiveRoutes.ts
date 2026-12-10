/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { type IncomingMessage, type ServerResponse } from "node:http";

import { ApiErrorCode } from "../../core/types/api.js";
import { type ITokenPayload } from "../Auth.js";
import { type RequestContext } from "../RequestContext.js";
import { Archive } from "./Archive.js";
import { ArchiveApply, ArchivePlanBlockedError } from "./ArchiveApply.js";
import { ArchiveFormatError } from "./ArchiveFormatError.js";
import { ArchiveExport } from "./ArchiveExport.js";
import { ArchivePlan } from "./ArchivePlan.js";

/** The body of a preview or apply request: the archive, an optional selection, mappings and the plan digest. */
interface IArchiveRequest {
    archive?: unknown;
    selection?: unknown;
    mappings?: unknown;
    planDigest?: unknown;
}

/**
 * Serves the administrator archive operations: export, validation with a restore preview, and the transactional
 * restore of a confirmed plan. The archive itself is written, planned and applied by {@link ArchiveExport},
 * {@link ArchivePlan} and {@link ArchiveApply}; this class owns the permission check, the request contract and the
 * error mapping.
 */
export class ArchiveRoutes {
    public constructor(private readonly ctx: RequestContext) { }

    /**
     * Exports the domain archive. Only current members of the built-in Admins group may call it.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleExportArchive(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = await this.requireAdmin(req, res);
        if (user === undefined) {
            return;
        }

        try {
            const archive = await ArchiveExport.create(this.ctx.auth.adapter);
            const fileName = `animada-archive-${archive.createdAt.slice(0, 10)}.json`;

            res.writeHead(200, {
                "Content-Type": "application/json; charset=utf-8",
                "Content-Disposition": `attachment; filename="${fileName}"`,
            });
            res.end(Archive.toWire(archive));
        } catch (e) {
            ArchiveRoutes.reportError(this.ctx, res, e);
        }
    }

    /**
     * Validates an archive and plans a full or selective restore without writing to the database. Only current
     * members of the built-in Admins group may call it.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handlePreviewArchive(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = await this.requireAdmin(req, res);
        if (user === undefined) {
            return;
        }

        const body = await this.readArchiveRequest(req, res);
        if (body === undefined) {
            return;
        }

        try {
            const document = Archive.read(body.archive);
            const plan = await ArchivePlan.preview(this.ctx.auth.adapter, user.userId, document,
                body.selection, body.mappings);

            this.ctx.sendJson(res, plan);
        } catch (e) {
            ArchiveRoutes.reportError(this.ctx, res, e);
        }
    }

    /**
     * Applies the plan a caller confirmed. The plan is recomputed on the write transaction and compared by its
     * digest, so a destination that changed since the preview is refused instead of restored. Only current members
     * of the built-in Admins group may call it.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleApplyArchive(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = await this.requireAdmin(req, res);
        if (user === undefined) {
            return;
        }

        const body = await this.readArchiveRequest(req, res);
        if (body === undefined) {
            return;
        }

        if (typeof body.planDigest !== "string" || body.planDigest === "") {
            this.ctx.sendError(res, ApiErrorCode.ArchiveMissingPlan);

            return;
        }

        try {
            const document = Archive.read(body.archive);
            const report = await ArchiveApply.apply(this.ctx.auth.adapter, user.userId, document, body.planDigest,
                body.selection, body.mappings);

            this.ctx.sendJson(res, report);
        } catch (e) {
            ArchiveRoutes.reportError(this.ctx, res, e);
        }
    }

    /**
     * Lists the destination objects an explicit mapping may bind to. Only current members of the built-in Admins
     * group may call it.
     *
     * @param req The incoming HTTP request.
     * @param res The response to write to.
     */
    public async handleListArchiveTargets(req: IncomingMessage, res: ServerResponse): Promise<void> {
        if (await this.requireAdmin(req, res) === undefined) {
            return;
        }

        try {
            this.ctx.sendJson(res, await ArchivePlan.targets(this.ctx.auth.adapter));
        } catch (e) {
            ArchiveRoutes.reportError(this.ctx, res, e);
        }
    }

    private static reportError(ctx: RequestContext, res: ServerResponse, error: unknown): void {
        if (error instanceof ArchivePlanBlockedError) {
            ctx.sendJson(res, {
                error: ctx.errorText(ApiErrorCode.ArchivePlanBlocked),
                code: ApiErrorCode.ArchivePlanBlocked,
                blockers: error.blockers,
            }, 409);

            return;
        }

        if (error instanceof ArchiveFormatError) {
            ctx.sendError(res, error.code, ArchiveRoutes.statusOf(error));

            return;
        }

        throw error;
    }

    private static statusOf(error: ArchiveFormatError): number {
        switch (error.code) {
            case ApiErrorCode.ArchiveTooLarge: {
                return 413;
            }

            case ApiErrorCode.ArchivePlanBlocked:
            case ApiErrorCode.ArchiveStalePlan:
            case ApiErrorCode.ArchiveRestoreBusy: {
                return 409;
            }

            case ApiErrorCode.ArchiveMissing:
            case ApiErrorCode.ArchiveMissingPlan:
            case ApiErrorCode.ArchiveInvalidSelection:
            case ApiErrorCode.ArchiveInvalidMapping: {
                return 400;
            }

            default: {
                return 422;
            }
        }
    }

    private async readArchiveRequest(req: IncomingMessage,
        res: ServerResponse): Promise<IArchiveRequest | undefined> {
        let body: IArchiveRequest;
        try {
            body = await this.ctx.readJsonBody(req, Archive.maxArchiveBytes + (1024 * 1024));
        } catch (e) {
            // The parser text stays in the log; the client gets the code it can translate.
            console.warn("The archive request body could not be read:", e);
            this.ctx.sendError(res, ApiErrorCode.ArchiveMissing);

            return undefined;
        }

        if (body.archive === undefined) {
            this.ctx.sendError(res, ApiErrorCode.ArchiveMissing);

            return undefined;
        }

        return body;
    }

    private async requireAdmin(req: IncomingMessage, res: ServerResponse): Promise<ITokenPayload | undefined> {
        const user = this.ctx.getAuthUser(req);

        if (!user || !(await this.ctx.auth.isUserInAdminGroup(user.userId))) {
            this.ctx.sendError(res, ApiErrorCode.Forbidden, 403);

            return undefined;
        }

        return user;
    }
}
