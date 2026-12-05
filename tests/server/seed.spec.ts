/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { describe, expect, it } from "vitest";

import { createSeedSql, type ISeedScore, type ISeedTag } from "../../build/seed.js";
import { builtInGroupIds, builtInTagIds } from "../../src/core/BuiltInIds.js";
import { PortableIds, type PortableId } from "../../src/supplement/PortableIds.js";
import { testPortableId } from "../portable-id.js";

const score: ISeedScore = {
    id: testPortableId(10005),
    name: "Rock 'n' Roll",
    content: "{\"path\":\"A\\\\B\"}",
};

const tag: ISeedTag = { id: testPortableId(7), name: "Set list", colorIndex: 4, sharedWith: [] };
const demoTag: ISeedTag = {
    id: testPortableId(12), name: "Demo", colorIndex: 2, ownerGroupId: builtInGroupIds.admins,
    sharedWith: [builtInGroupIds.world],
};

const asDatabaseId = (id: number | PortableId): string => {
    const portableId = typeof id === "number" ? testPortableId(id) : id;

    return `X'${PortableIds.toDatabaseId(portableId).toString("hex")}'`;
};

describe("createSeedSql", () => {
    it("writes tags, scores and assignments", () => {
        const sql = createSeedSql([score], [tag], [{ scoreId: testPortableId(10005), tagId: testPortableId(7) }]);

        expect(sql).toContain(
            "INSERT IGNORE INTO tags (id, name, color_index, owner_group_id, name_group_scope) VALUES",
        );
        expect(sql).toContain(`  (${asDatabaseId(7)}, 'Set list', 4, NULL, '');`);
        expect(sql).toContain("INSERT INTO scores (id, name, content) VALUES");
        expect(sql).toContain(`  (${asDatabaseId(10005)}, 'Rock \\'n\\' Roll', '{"path":"A\\\\\\\\B"}');`);
        expect(sql).toContain("INSERT INTO score_tags (score_id, tag_id) VALUES");
        expect(sql).toContain(`  (${asDatabaseId(10005)}, ${asDatabaseId(7)});`);
    });

    it("writes the owner and the shares of a tag of a baseline group", () => {
        const sql = createSeedSql([], [demoTag], []);

        const adminsId = asDatabaseId(builtInGroupIds.admins);

        expect(sql).toContain(`  (${asDatabaseId(12)}, 'Demo', 2, ${adminsId}, '${builtInGroupIds.admins}');`);
        expect(sql).toContain("INSERT IGNORE INTO entity_groups (entity_type, entity_id, group_id, writable) VALUES");
        expect(sql).toContain(`  ('tag', ${asDatabaseId(12)}, ${asDatabaseId(builtInGroupIds.world)}, 0);`);
    });

    it("writes every row after the rows it refers to", () => {
        const sql = createSeedSql([score], [demoTag], [{ scoreId: testPortableId(10005), tagId: testPortableId(12) }]);

        const tagsAt = sql.indexOf("INSERT IGNORE INTO tags");
        const sharesAt = sql.indexOf("INSERT IGNORE INTO entity_groups");
        const scoresAt = sql.indexOf("INSERT INTO scores");
        const assignmentsAt = sql.indexOf("INSERT INTO score_tags");

        expect(tagsAt).toBeGreaterThanOrEqual(0);
        expect(sharesAt).toBeGreaterThan(tagsAt);
        expect(scoresAt).toBeGreaterThan(sharesAt);
        expect(assignmentsAt).toBeGreaterThan(scoresAt);
    });

    it("escapes quotes and backslashes the way MySQL reads them", () => {
        const sql = createSeedSql([score], [tag], []);

        expect(sql).toContain("'Rock \\'n\\' Roll'");
        expect(sql).toContain("'{\"path\":\"A\\\\\\\\B\"}'");
    });

    it("writes a placeholder instead of an empty insert", () => {
        const sql = createSeedSql([], [], []);

        expect(sql.match(/-- No rows\./g)).toHaveLength(5);
        expect(sql).not.toContain("INSERT");
    });

    it("grants World read access to every demo score, and only to those", () => {
        const other: ISeedScore = { ...score, id: testPortableId(10006) };
        const sql = createSeedSql([score, other], [tag], [
            { scoreId: testPortableId(10005), tagId: builtInTagIds.demo },
            { scoreId: testPortableId(10006), tagId: testPortableId(7) },
        ]);

        const worldId = asDatabaseId(builtInGroupIds.world);

        expect(sql).toContain(`  ('score', ${asDatabaseId(10005)}, ${worldId}, 0);`);
        expect(sql).not.toContain(`('score', ${asDatabaseId(10006)}`);
        expect(sql.indexOf("-- Demo score shares")).toBeGreaterThan(sql.indexOf("INSERT INTO score_tags"));
    });
});
