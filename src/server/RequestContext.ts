/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { type IncomingMessage, type ServerResponse } from "node:http";

import { type ApiErrorCode } from "../core/types/api.js";
import { apiErrorKeys } from "../i18n/apiErrorKeys.js";
import { englishMessages } from "../i18n/catalogs/en.js";
import { fillPlaceholders, type MessageParams, type MessageValue } from "../i18n/types.js";
import { Auth, type ITokenPayload } from "./Auth.js";
import { type IServerConfig } from "./config.js";

interface IRateLimitEntry {
    /** Attempts counted since the window opened. */
    failures: number;

    /** When the counting window opened, which is when its first attempt was recorded. */
    since: number;

    /** When the block ends, or zero while the key is not blocked. */
    blockedUntil: number;
}

export class RequestContext {
    private static rateLimitCleanupInterval: ReturnType<typeof setInterval>;

    /** In-memory rate limit store: key → { failures, blockedUntil }. */
    private static readonly rateLimitMap = new Map<string, IRateLimitEntry>();

    /** Maximum failed attempts before blocking. */
    private static readonly maxFailures = 7;

    /** Block duration in milliseconds (15 minutes). */
    private static readonly blockDuration = 15 * 60 * 1000;

    public constructor(
        public readonly auth: Auth,
        public readonly config: IServerConfig,
    ) { }

    /**
     * Stops the rate-limit cleanup timer and clears the in-memory store.
     * Call during server shutdown to prevent leaks.
     */
    public static destroyRateLimiter(): void {
        clearInterval(RequestContext.rateLimitCleanupInterval);
        RequestContext.rateLimitMap.clear();
    };

    /**
     * Sends a JSON response with the given status code.
     *
     * @param res The HTTP response.
     * @param data The data to serialise as JSON.
     * @param status The HTTP status code (default 200).
     */
    public sendJson(res: ServerResponse, data: unknown, status = 200): void {
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });

        res.end(JSON.stringify(data));
    };

    /**
     * @param code The reason the request was refused.
     * @param params The values the message of the code interpolates.
     *
     * @returns The English text of the code, as the transitional `error` field states it.
     */
    public errorText(code: ApiErrorCode, params?: MessageParams): string {
        const message: MessageValue = englishMessages[apiErrorKeys[code]];
        const english = typeof message === "string" ? message : message.other;

        return fillPlaceholders(english, params);
    }

    /**
     * Sends a JSON error response. The answer carries the code and its parameters; the transitional `error` text is
     * rendered from the English catalog so older clients keep working (ADR-0025).
     *
     * @param res The HTTP response.
     * @param code The reason the request was refused.
     * @param status The HTTP status code (default 400).
     * @param params The values the message of the code interpolates.
     */
    public sendError(res: ServerResponse, code: ApiErrorCode, status = 400, params?: MessageParams): void {
        const body: { error: string; code: ApiErrorCode; params?: MessageParams; } = {
            error: this.errorText(code, params),
            code,
        };

        if (params !== undefined) {
            body.params = params;
        }

        this.sendJson(res, body, status);
    };

    /**
     * Reads and parses the request body as JSON.
     *
     * @param req The incoming HTTP request.
     * @param maxSize Maximum allowed body size in bytes (default 10 MB).
     *
     * @returns The parsed JSON object, or an empty object for an empty body.
     */
    public async readJsonBody(req: IncomingMessage, maxSize = 10 * 1024 * 1024): Promise<Record<string, unknown>> {
        const raw = await this.readRawBody(req, maxSize);

        if (!raw) {
            return {};
        }

        try {
            return JSON.parse(raw) as Record<string, unknown>;
        } catch {
            throw new Error("Invalid JSON body");
        }
    };

    /**
     * Reads a body a browser form sends, which is URL-encoded instead of JSON. A request without a body, such as the
     * plain opening of a link, yields no fields.
     *
     * @param req The incoming HTTP request.
     * @param maxSize Maximum allowed body size in bytes (default 64 KB).
     *
     * @returns The fields of the form.
     */
    public async readFormBody(req: IncomingMessage, maxSize = 64 * 1024): Promise<URLSearchParams> {
        return new URLSearchParams(await this.readRawBody(req, maxSize));
    };

    /**
     * Extracts the first value of a request header, or undefined if absent.
     *
     * @param req The incoming HTTP request.
     * @param name The header name (lowercase).
     *
     * @returns The header value or undefined.
     */
    public getHeader(req: IncomingMessage, name: string): string | undefined {
        const value = req.headers[name];

        return Array.isArray(value) ? value[0] : value;
    };

    /**
     * Returns the effective request URL.
     * Only trusts reverse-proxy headers when {@link IServerConfig.trustProxy} is true.
     *
     * @param req The incoming HTTP request.
     *
     * @returns The reconstructed URL.
     */
    public getRequestUrl(req: IncomingMessage): URL {
        const serverHost = this.getHeader(req, "host") ?? "localhost";

        if (this.config.trustProxy) {
            const proto = this.getHeader(req, "x-forwarded-proto") ?? "http";
            const host = this.getHeader(req, "x-forwarded-host") ?? serverHost;

            return new URL(req.url ?? "/", `${proto}://${host}`);
        }

        return new URL(req.url ?? "/", `http://${serverHost}`);
    };

    /**
     * Extracts the Bearer token from the Authorization header.
     *
     * @param req The incoming HTTP request.
     *
     * @returns The token string or undefined.
     */
    public extractToken(req: IncomingMessage): string | undefined {
        const header = this.getHeader(req, "authorization");

        if (!header?.startsWith("Bearer ")) {
            return undefined;
        }

        return header.slice(7);
    };

    /**
     * Extracts the authenticated user from the request, or returns undefined for anonymous.
     *
     * @param req The incoming HTTP request.
     *
     * @returns The token payload or undefined.
     */
    public getAuthUser(req: IncomingMessage): ITokenPayload | undefined {
        const token = this.extractToken(req);

        if (!token) {
            return undefined;
        }

        return Auth.verifyToken(token);
    };

    /**
     * Extracts a cookie value by name from the Cookie header.
     *
     * @param req The incoming HTTP request.
     * @param name The cookie name.
     *
     * @returns The cookie value or undefined.
     */
    public getCookie(req: IncomingMessage, name: string): string | undefined {
        const cookieHeader = this.getHeader(req, "cookie");

        if (!cookieHeader) {
            return undefined;
        }

        for (const part of cookieHeader.split(";")) {
            const [key, ...rest] = part.trim().split("=");
            if (key === name) {
                return rest.join("=");
            }
        }

        return undefined;
    };

    /**
     * Sets the refresh token as an httpOnly cookie on the response.
     *
     * @param res The HTTP response.
     * @param token The refresh token value.
     * @param maxAge The cookie max age in seconds.
     */
    public setRefreshTokenCookie(res: ServerResponse, token: string, maxAge: number): void {
        const cookie = `refreshToken=${token}; HttpOnly; Secure; Path=/; Max-Age=${maxAge}; SameSite=Lax`;

        res.setHeader("Set-Cookie", cookie);
    };

    /**
     * Clears the refresh token cookie.
     *
     * @param res The HTTP response.
     */
    public clearRefreshTokenCookie(res: ServerResponse): void {
        res.setHeader("Set-Cookie", "refreshToken=; HttpOnly; Secure; Path=/; Max-Age=0; SameSite=Lax");
    };

    /**
     * Returns the client IP address.
     * Only trusts x-forwarded-for when {@link IServerConfig.trustProxy} is true.
     *
     * @param req The incoming HTTP request.
     *
     * @returns The client IP or undefined.
     */
    public getClientIp(req: IncomingMessage): string | undefined {
        if (this.config.trustProxy) {
            const forwarded = this.getHeader(req, "x-forwarded-for");

            if (forwarded) {
                return forwarded.split(",")[0].trim() || undefined;
            }
        }

        return req.socket.remoteAddress ?? undefined;
    };

    /**
     * Checks whether a key is currently rate-limited.
     *
     * @param key The rate-limit key (e.g. `ip:email` or `ip:groupName`).
     *
     * @returns True if the request should be blocked (HTTP 429).
     */
    public checkRateLimit(key: string): boolean {
        const now = Date.now();
        const entry = RequestContext.rateLimitMap.get(key);

        if (!entry) {
            return false;
        }

        if (now < entry.blockedUntil) {
            return true;
        }

        // Attempts older than the block duration no longer count, and a block set inside that window has run out.
        if (now >= entry.since + RequestContext.blockDuration) {
            RequestContext.rateLimitMap.delete(key);
        }

        return false;
    };

    /**
     * Records an attempt for a key. The attempt that reaches the threshold starts the block.
     *
     * @param key The rate-limit key.
     *
     * @returns Whether this attempt started a block.
     */
    public recordFailedAttempt(key: string): boolean {
        const now = Date.now();
        const entry = RequestContext.rateLimitMap.get(key);

        if (!entry) {
            RequestContext.rateLimitMap.set(key, { failures: 1, since: now, blockedUntil: 0 });

            return false;
        }

        entry.failures += 1;

        if (entry.failures < RequestContext.maxFailures) {
            return false;
        }

        entry.blockedUntil = now + RequestContext.blockDuration;

        return true;
    };

    /**
     * Clears rate-limit state for a key (called on successful login).
     *
     * @param key The rate-limit key.
     */
    public clearRateLimit(key: string): void {
        RequestContext.rateLimitMap.delete(key);
    };

    /**
     * Builds a rate-limit key from client IP and a discriminator (e-mail address or group name).
     *
     * @param req           The incoming HTTP request.
     * @param discriminator The e-mail address or group name to include in the key.
     *
     * @returns The rate-limit key.
     */
    public rateLimitKey(req: IncomingMessage, discriminator: string): string {
        const ip = this.getClientIp(req) ?? "unknown";

        return `${ip}:${discriminator}`;
    };

    /**
     * @param req The incoming HTTP request.
     * @param maxSize Maximum allowed body size in bytes.
     *
     * @returns The body as text, or an empty string when the request carries none.
     */
    private readRawBody(req: IncomingMessage, maxSize: number): Promise<string> {
        return new Promise((resolve, reject) => {
            const chunks: Buffer[] = [];
            let totalSize = 0;

            req.on("data", (chunk: Buffer) => {
                totalSize += chunk.length;

                if (totalSize > maxSize) {
                    req.destroy();

                    reject(new Error("Request body too large"));

                    return;
                }

                chunks.push(chunk);
            });
            req.on("end", () => {
                resolve(Buffer.concat(chunks).toString("utf-8"));
            });
            req.on("error", reject);
        });
    };

    static {
        /** Periodically purge expired entries to prevent unbounded memory growth. */
        RequestContext.rateLimitCleanupInterval = setInterval(() => {
            const now = Date.now();

            for (const [key, entry] of RequestContext.rateLimitMap) {
                // An entry is dropped once it neither blocks nor counts any more.
                if (now >= entry.blockedUntil && now >= entry.since + RequestContext.blockDuration) {
                    RequestContext.rateLimitMap.delete(key);
                }
            }
        }, 5 * 60 * 1000); // Every 5 minutes.

        /** Allow the runtime to keep the process alive during tests (Node 22+). */
        if (typeof RequestContext.rateLimitCleanupInterval.ref === "function") {
            RequestContext.rateLimitCleanupInterval.unref();
        }
    }
}
