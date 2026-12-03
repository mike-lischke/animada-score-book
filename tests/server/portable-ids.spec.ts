/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { describe, expect, it } from "vitest";

import { builtInGroupIds } from "../../src/core/BuiltInIds.js";
import { PortableIds } from "../../src/supplement/PortableIds.js";

describe("PortableIds", () => {
    it("generates canonical IDs that round-trip through the database representation", () => {
        const id = PortableIds.createPortableId();
        const bytes = PortableIds.toDatabaseId(id);

        expect(id).toMatch(/^[A-Za-z0-9_-]{16}$/);
        expect(bytes).toHaveLength(12);
        expect(PortableIds.fromDatabaseId(bytes)).toBe(id);
    });

    it("encodes IDs in NOT IN and IN without changing unrelated text parameters", () => {
        const params = ["AAAAAAAAAAAAAAAA", builtInGroupIds.admins, builtInGroupIds.world, builtInGroupIds.admins];
        const encoded = PortableIds.encodeDatabaseIds(
            "SELECT id FROM `groups` WHERE name = ? AND id NOT IN (?, ?) AND owner_id IN (?)", params,
        );

        expect(encoded).toEqual([
            params[0],
            PortableIds.toDatabaseId(builtInGroupIds.admins),
            PortableIds.toDatabaseId(builtInGroupIds.world),
            PortableIds.toDatabaseId(builtInGroupIds.admins),
        ]);
        expect(() => {
            return PortableIds.encodeDatabaseIds("SELECT id FROM `groups` WHERE id NOT IN (?)", ["invalid"]);
        }).toThrow("Invalid portable ID supplied to a database query.");
    });

    it("retries generated primary key collisions without retrying other duplicate keys", async () => {
        let attempts = 0;
        const result = await PortableIds.withGeneratedIdRetry((id) => {
            attempts++;
            if (attempts === 1) {
                return Promise.reject(Object.assign(new Error("Duplicate entry for key 'PRIMARY'"), {
                    code: "ER_DUP_ENTRY",
                }));
            }

            return Promise.resolve(id);
        });

        expect(attempts).toBe(2);
        expect(result.result).toBe(result.id);

        const error = Object.assign(new Error("Duplicate entry for key 'name'"), { code: "ER_DUP_ENTRY" });
        attempts = 0;
        await expect(PortableIds.withGeneratedIdRetry(() => {
            attempts++;

            return Promise.reject(error);
        })).rejects.toBe(error);
        expect(attempts).toBe(1);
    });
});
