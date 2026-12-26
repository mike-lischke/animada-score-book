/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiErrorCode } from "../../src/core/types/api.js";
import { getConfigStatus, loadConfig } from "../../src/server/config.js";

// A run that does not isolate its files shares one module graph between them. An earlier file may therefore already
// have loaded the real configuration module, whose file access the mock below could not replace any more, so the
// graph starts clean.
vi.hoisted(() => {
    vi.resetModules();
});

/**
 * The state the file system mock answers with. Only the configuration file is affected; every other path reaches the
 * real implementation.
 */
const configFile = vi.hoisted(() => {
    return { present: false, content: "" };
});

vi.mock("node:fs", async (importOriginal) => {
    const actual = await importOriginal<typeof import("node:fs")>();
    const isConfigFile = (path: unknown): boolean => {
        return typeof path === "string" && path.endsWith("backend-config.json");
    };

    return {
        ...actual,
        existsSync: (path: string) => {
            return isConfigFile(path) ? configFile.present : actual.existsSync(path);
        },
        readFileSync: (path: string, encoding?: BufferEncoding) => {
            if (isConfigFile(path)) {
                return configFile.content;
            }

            return encoding === undefined ? actual.readFileSync(path) : actual.readFileSync(path, encoding);
        },
    };
});

const databaseEnvironment = ["DB_ENGINE", "DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD"];

const clearDatabaseEnvironment = (): void => {
    databaseEnvironment.forEach((name) => {
        vi.stubEnv(name, undefined);
    });
};

describe("Backend configuration status", { concurrent: false }, () => {
    beforeEach(() => {
        configFile.present = false;
        configFile.content = "";
        clearDatabaseEnvironment();
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("reports a configuration completed by the environment as loaded without a file", () => {
        vi.stubEnv("DB_ENGINE", "mysql");
        vi.stubEnv("DB_HOST", "db.example.com");
        vi.stubEnv("DB_PORT", "3306");
        vi.stubEnv("DB_NAME", "animada");
        vi.stubEnv("DB_USER", "scorebook");

        loadConfig();

        expect(getConfigStatus().loaded).toBe(true);
    });

    it("reports the missing file when the environment leaves database settings open", () => {
        loadConfig();

        expect(getConfigStatus()).toEqual({ loaded: false, errorCode: ApiErrorCode.ConfigMissing });
    });

    it("reports incomplete settings of a file that the environment only fills partly", () => {
        configFile.present = true;
        configFile.content = JSON.stringify({ database: { host: "db.example.com", port: 3306 } });

        loadConfig();

        expect(getConfigStatus()).toEqual({
            loaded: false,
            errorCode: ApiErrorCode.ConfigMissingDatabase,
            errorParams: { keys: "database.database, database.user" },
        });
    });

    it("reports an unreadable file when the environment leaves database settings open", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {
            // The parser text belongs in the log, not in the interface.
        });

        configFile.present = true;
        configFile.content = "{ not JSON";

        loadConfig();

        expect(getConfigStatus()).toEqual({ loaded: false, errorCode: ApiErrorCode.ConfigInvalidJson });
        expect(warn).toHaveBeenCalled();

        warn.mockRestore();
    });
});
