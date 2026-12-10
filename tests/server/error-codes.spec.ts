/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const serverDirectory = join(import.meta.dirname, "..", "..", "src", "server");

/**
 * @param directory The directory to read.
 *
 * @returns The TypeScript files of that directory and of its sub directories.
 */
const serverSources = (directory: string): string[] => {
    const result: string[] = [];

    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const child = join(directory, entry.name);

        if (entry.isDirectory()) {
            result.push(...serverSources(child));
        } else if (entry.name.endsWith(".ts")) {
            result.push(child);
        }
    }

    return result;
};

describe("server error answers", () => {
    it("names a code from the shared enum instead of a literal text", () => {
        const sources = serverSources(serverDirectory);
        const contents = sources.map((source) => {
            return { source, content: readFileSync(source, "utf-8") };
        });

        // The scan has to see the routes, otherwise an empty list would let it pass without checking anything.
        expect(sources.length).toBeGreaterThan(20);

        const calls = contents.reduce((sum, { content }) => {
            return sum + (content.match(/sendError\(/g)?.length ?? 0);
        }, 0);

        expect(calls).toBeGreaterThan(50);

        // A quoted second argument would be a finished sentence, which the client cannot translate.
        const literalReason = /sendError\(\s*[^,()]+,\s*["'`]/;

        for (const { source, content } of contents) {
            expect(literalReason.test(content), `${source} states a literal text as the reason`).toBe(false);
        }
    });
});
