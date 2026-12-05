/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cwd } from "node:process";

/**
 * @returns The version of the running application, or "unknown" when the manifest cannot be read.
 */
const readVersion = (): string => {
    try {
        const manifest = JSON.parse(readFileSync(resolve(cwd(), "package.json"), "utf-8")) as { version?: unknown };

        return typeof manifest.version === "string" ? manifest.version : "unknown";
    } catch {
        return "unknown";
    }
};

/** The version of the running backend, taken from the manifest next to it. */
export const backendVersion = readVersion();
