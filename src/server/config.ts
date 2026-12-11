/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

/* eslint-disable no-restricted-syntax */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { DatabaseEngine, isValidDatabaseEngine, type IDatabaseConfig } from "./database.js";
import { ApiErrorCode } from "../core/types/api.js";
import type { MessageParams } from "../i18n/types.js";
import { Mailer } from "./Mailer.js";

const configPath = resolve(process.cwd(), "backend-config.json");
export const uploadsPath = resolve(process.cwd(), "public", "uploads", "instruments");

/** The images the confirmation mails carry, relative to the directory the process runs in. */
export const mailImagesPath = resolve(process.cwd(), "public", "mail");

export interface IServerConfig {
    host: string;
    port: number;
    database: IDatabaseConfig;
    soundLibPath: string;

    /** Public account creation. */
    registration: IRegistrationConfig;

    /** The outgoing mail server that delivers the confirmation links. */
    mail: IMailConfig;

    /** Origins allowed for CORS. Undefined = no CORS headers (strictest). */
    allowedOrigins?: string[];

    /** When true, trust x-forwarded-* proxy headers. Default false. */
    trustProxy?: boolean;
}

/** Whether visitors may create an account themselves. */
export interface IRegistrationConfig {
    /** Default false: an installation that is not asked to stays closed. */
    enabled: boolean;
}

/**
 * The SMTP account that delivers the mail a new account needs to confirm its address. An installation without one
 * cannot create accounts at all, because every account — including the initial admin — starts unconfirmed.
 */
export interface IMailConfig {
    /** SMTP host. Empty means no mail can be sent. */
    host: string;

    port: number;

    /** True for an implicitly encrypted connection (usually port 465), false to upgrade with STARTTLS. */
    secure: boolean;

    user: string;
    password: string;

    /**
     * The From of the mails, for example `Animada Score Book <no-reply@example.com>`. A display name without an
     * address is combined with `user`, because providers reject a sender their SMTP account does not own.
     */
    from: string;

    /**
     * Origin the confirmation links name, for example `https://scores.example.com`. Left out, the link names the
     * origin the account request came in on, which is the right one for a host that serves site and backend.
     */
    publicUrl?: string;
}

/**
 * @param mail The configured mail account.
 *
 * @returns Whether the backend can send mail with it.
 */
export const isMailConfigured = (mail: IMailConfig): boolean => {
    return mail.host.trim().length > 0 && Mailer.senderOf(mail) !== undefined;
};

/** Whether the loaded configuration holds a usable database connection. */
export interface IConfigStatus {
    loaded: boolean;

    /** The reason the configuration is unusable, for the setup dialog. Undefined when it is usable. */
    errorCode?: ApiErrorCode;

    /** The values the message of the code interpolates. */
    errorParams?: MessageParams;
}

let currentStatus: IConfigStatus = { loaded: false, errorCode: ApiErrorCode.ConfigNotRead };

/** The parsed configuration file, or the reason why it could not be read. */
interface IConfigFile {
    raw: Partial<IServerConfig>;
    errorCode?: ApiErrorCode;
}

/**
 * @returns The parsed configuration file, or an empty object with the reason it could not be read.
 */
const readConfigFile = (): IConfigFile => {
    if (!existsSync(configPath)) {
        return { raw: {}, errorCode: ApiErrorCode.ConfigMissing };
    }

    try {
        return { raw: JSON.parse(readFileSync(configPath, "utf-8")) as Partial<IServerConfig> };
    } catch (e) {
        // The parser text helps nobody in the UI, so it goes to the log and the client gets the code.
        console.warn("backend-config.json is not valid JSON:", e);

        return { raw: {}, errorCode: ApiErrorCode.ConfigInvalidJson };
    }
};

/**
 * Reads the configuration file and merges it with the environment variables.
 *
 * @returns The effective configuration.
 */
export const loadConfig = (): IServerConfig => {
    const { raw, errorCode: fileError } = readConfigFile();

    // Parse ALLOWED_ORIGINS env var (comma-separated).
    const allowedOriginsEnv = process.env.ALLOWED_ORIGINS
        ? process.env.ALLOWED_ORIGINS.split(",").map((s) => {
            return s.trim();
        }).filter(Boolean)
        : undefined;

    // Environment variables take precedence over saved config.
    const requestedEngine: string | undefined = process.env.DB_ENGINE ?? raw.database?.engine;
    const engine = requestedEngine !== undefined && isValidDatabaseEngine(requestedEngine)
        ? requestedEngine
        : DatabaseEngine.MySQL;

    const merged: IServerConfig = {
        host: process.env.HOST ?? raw.host ?? "0.0.0.0",
        port: process.env.PORT ? Number(process.env.PORT) : (raw.port ?? 3100),
        allowedOrigins: allowedOriginsEnv ?? raw.allowedOrigins,
        trustProxy: process.env.TRUST_PROXY !== undefined
            ? process.env.TRUST_PROXY === "true"
            : (raw.trustProxy ?? false),
        database: {
            engine,
            host: process.env.DB_HOST ?? raw.database?.host ?? "",
            port: process.env.DB_PORT ? Number(process.env.DB_PORT) : (raw.database?.port ?? 0),
            database: process.env.DB_NAME ?? raw.database?.database ?? "",
            user: process.env.DB_USER ?? raw.database?.user ?? "",
            password: process.env.DB_PASSWORD ?? raw.database?.password ?? "",
        },
        soundLibPath: raw.soundLibPath ?? "public/sounds",
        registration: {
            enabled: process.env.REGISTRATION_ENABLED !== undefined
                ? process.env.REGISTRATION_ENABLED === "true"
                : (raw.registration?.enabled ?? false),
        },
        mail: {
            host: process.env.MAIL_HOST ?? raw.mail?.host ?? "",
            port: process.env.MAIL_PORT ? Number(process.env.MAIL_PORT) : (raw.mail?.port ?? 587),
            secure: process.env.MAIL_SECURE !== undefined
                ? process.env.MAIL_SECURE === "true"
                : (raw.mail?.secure ?? false),
            user: process.env.MAIL_USER ?? raw.mail?.user ?? "",
            password: process.env.MAIL_PASSWORD ?? raw.mail?.password ?? "",
            from: process.env.MAIL_FROM ?? raw.mail?.from ?? "",
            publicUrl: process.env.MAIL_PUBLIC_URL ?? raw.mail?.publicUrl,
        },
    };

    if (requestedEngine !== undefined && !isValidDatabaseEngine(requestedEngine)) {
        currentStatus = {
            loaded: false,
            errorCode: ApiErrorCode.ConfigUnsupportedEngine,
            errorParams: { engine: requestedEngine },
        };
    } else {
        currentStatus = statusOf(merged, fileError);
    }

    return merged;
};

/**
 * @returns The status of the configuration that was loaded last.
 */
export const getConfigStatus = (): IConfigStatus => {
    return currentStatus;
};

/**
 * @param config The effective configuration.
 * @param fileError The reason the file could not be read, if any.
 *
 * @returns Whether the database connection can be used.
 */
const statusOf = (config: IServerConfig, fileError: ApiErrorCode | undefined): IConfigStatus => {
    const { host, port, database, user } = config.database;

    const missing: string[] = [];
    if (host.length === 0) {
        missing.push("database.host");
    }

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        missing.push("database.port");
    }

    if (database.length === 0) {
        missing.push("database.database");
    }

    if (user.length === 0) {
        missing.push("database.user");
    }

    if (missing.length > 0) {
        // The file problem is the one to fix first; the missing settings show once it is gone.
        return fileError === undefined
            ? {
                loaded: false,
                errorCode: ApiErrorCode.ConfigMissingDatabase,
                errorParams: { keys: missing.join(", ") },
            }
            : { loaded: false, errorCode: fileError };
    }

    // The environment variables alone can carry a deployment, so a configuration they complete is usable without a
    // file. The file problem is no failure of its own: it explains the missing settings above and nothing else.
    return { loaded: true };
};
