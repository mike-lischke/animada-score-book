/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { type ServerResponse } from "node:http";

import { describe, expect, it } from "vitest";

import { ApiErrorCode } from "../../src/core/types/api.js";
import { Auth } from "../../src/server/Auth.js";
import { RequestContext } from "../../src/server/RequestContext.js";
import { type IServerConfig } from "../../src/server/config.js";
import { type IDatabaseAdapter } from "../../src/server/database.js";

interface IRecordedAnswer {
    status: number;
    body: Record<string, unknown>;
}

const context = new RequestContext(new Auth({} as IDatabaseAdapter), {} as IServerConfig);

/**
 * @returns A response that records what `sendError` writes, and the record it writes into.
 */
const createResponse = (): { res: ServerResponse; answer: IRecordedAnswer; } => {
    const answer: IRecordedAnswer = { status: 0, body: {} };

    const res = {
        writeHead: (status: number): void => {
            answer.status = status;
        },
        end: (text: string): void => {
            answer.body = JSON.parse(text) as Record<string, unknown>;
        },
    } as unknown as ServerResponse;

    return { res, answer };
};

describe("RequestContext.sendError", () => {
    it("answers with the code, its parameters and the English text", () => {
        const { res, answer } = createResponse();

        context.sendError(res, ApiErrorCode.MissingParameter, 422, { name: "file" });

        expect(answer.status).toBe(422);
        expect(answer.body.code).toBe(ApiErrorCode.MissingParameter);
        expect(answer.body.params).toEqual({ name: "file" });
        expect(answer.body.error).toBe("The request is missing file.");
    });

    it("leaves the parameters out when the code states none", () => {
        const { res, answer } = createResponse();

        context.sendError(res, ApiErrorCode.Forbidden, 403);

        expect(answer.body).not.toHaveProperty("params");
        expect(answer.body.error).toBe("You are not allowed to do that.");
    });

    it("answers every code with a status and a text", () => {
        for (const code of Object.values(ApiErrorCode)) {
            const { res, answer } = createResponse();

            context.sendError(res, code);

            // The default status keeps the older call sites working that stated no status.
            expect(answer.status, `no status for ${code}`).toBe(400);
            expect(answer.body.code, `no code for ${code}`).toBe(code);
            expect(typeof answer.body.error, `no text for ${code}`).toBe("string");
            expect((answer.body.error as string).length, `empty text for ${code}`).toBeGreaterThan(0);
        }
    });
});
