/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

/**
 * Creates a SQL dump of the scores, the tags they carry and the tags' shares from the database. Only what the seed can
 * recreate before anybody registered is dumped: tags without a user as owner and owned, if at all, by a baseline group,
 * and shares with baseline groups. For instrument tags and the demo tag, the baseline supplies the tags and their
 * shares, so only their score assignments are dumped.
 *
 * Usage: npx tsx build/dump-seed.ts
 */

/* eslint-disable no-restricted-syntax */

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { builtInGroupIds, builtInTagIds } from "../src/core/BuiltInIds.js";
import { loadConfig } from "../src/server/config.js";
import { InstrumentTags } from "../src/server/InstrumentTags.js";
import { PortableIds, type PortableId } from "../src/supplement/PortableIds.js";
import { resolveDatabaseName } from "./migration.js";
import { createSeedSql, type ISeedScore, type ISeedScoreTag, type ISeedTag } from "./seed.js";

interface IDatabaseScoreRow {
    id: Buffer;
    name: string;
    content: string;
}

interface IDatabaseTagRow {
    id: Buffer;
    name: string;
    colorIndex: number;
    ownerGroupId: Buffer | null;
}

interface IDatabaseInstrumentTagRow {
    id: Buffer;
    instrumentId: Buffer;
}

interface IDatabaseShareRow {
    tagId: Buffer;
    groupId: Buffer;
}

interface IDatabaseAssignmentRow {
    scoreId: Buffer;
    tagId: Buffer;
}

const main = async (): Promise<void> => {
    const config = loadConfig();
    const { host, port, user, password, database: baseName } = config.database;
    const database = resolveDatabaseName(baseName);

    const mysql2 = await import("mysql2/promise");
    const pool = mysql2.createPool({ host, port, database, user, password, connectionLimit: 1 });

    try {
        console.log(`Collecting from ${database}…`);

        const [scoreRows] = await pool.query("SELECT id, name, content FROM scores");
        const [tagRows] = await pool.query(
            "SELECT id, name, color_index AS colorIndex, owner_group_id AS ownerGroupId FROM tags "
            + "WHERE instrument_id IS NULL AND owner_user_id IS NULL AND id <> ?",
            [PortableIds.toDatabaseId(builtInTagIds.demo)],
        );
        const [instrumentTagRows] = await pool.query(
            "SELECT id, instrument_id AS instrumentId FROM tags WHERE instrument_id IS NOT NULL",
        );
        const [shareRows] = await pool.query(
            "SELECT entity_id AS tagId, group_id AS groupId FROM entity_groups WHERE entity_type = 'tag'",
        );
        const [assignmentRows] = await pool.query("SELECT score_id AS scoreId, tag_id AS tagId FROM score_tags");

        // Only Admins and World exist when the seed is applied to a fresh baseline.
        const baselineGroupIds = new Set<PortableId>([builtInGroupIds.admins, builtInGroupIds.world]);

        const seedScores: ISeedScore[] = (scoreRows as IDatabaseScoreRow[]).map((score) => {
            return { id: PortableIds.fromDatabaseId(score.id), name: score.name, content: score.content };
        });

        const seedTags: ISeedTag[] = [];
        for (const row of tagRows as IDatabaseTagRow[]) {
            const id = PortableIds.fromDatabaseId(row.id);
            const ownerGroupId = row.ownerGroupId === null ? undefined : PortableIds.fromDatabaseId(row.ownerGroupId);

            if (ownerGroupId !== undefined && !baselineGroupIds.has(ownerGroupId)) {
                console.warn(`Skipping tag "${row.name}" (${id}): its owner group does not exist in a new database.`);

                continue;
            }

            seedTags.push({ id, name: row.name, colorIndex: row.colorIndex, ownerGroupId, sharedWith: [] });
        }

        const seedTagsById = new Map(seedTags.map((tag) => {
            return [tag.id, tag];
        }));

        for (const row of shareRows as IDatabaseShareRow[]) {
            const tag = seedTagsById.get(PortableIds.fromDatabaseId(row.tagId));
            const groupId = PortableIds.fromDatabaseId(row.groupId);

            if (tag !== undefined && baselineGroupIds.has(groupId)) {
                tag.sharedWith.push(groupId);
            }
        }

        const tagIdPerInstrument = new Map<PortableId, PortableId>();
        for (const row of instrumentTagRows as IDatabaseInstrumentTagRow[]) {
            tagIdPerInstrument.set(PortableIds.fromDatabaseId(row.instrumentId), PortableIds.fromDatabaseId(row.id));
        }

        const instrumentTagIds = new Set(tagIdPerInstrument.values());
        const assignedTags = new Map<PortableId, Set<PortableId>>();
        const seedAssignments: ISeedScoreTag[] = [];

        const assign = (scoreId: PortableId, tagId: PortableId): void => {
            const tagIds = assignedTags.get(scoreId) ?? new Set<PortableId>();

            if (!tagIds.has(tagId)) {
                tagIds.add(tagId);
                assignedTags.set(scoreId, tagIds);
                seedAssignments.push({ scoreId, tagId });
            }
        };

        for (const row of assignmentRows as IDatabaseAssignmentRow[]) {
            const scoreId = PortableIds.fromDatabaseId(row.scoreId);
            const tagId = PortableIds.fromDatabaseId(row.tagId);

            if (tagId === builtInTagIds.demo || seedTagsById.has(tagId) || instrumentTagIds.has(tagId)) {
                assign(scoreId, tagId);

                continue;
            }

            console.warn(`Skipping tag ${tagId} on score ${scoreId}: the dump does not carry that tag.`);
        }

        // A score may have been stored before its instrument tags were derived, so they are completed here.
        for (const score of seedScores) {
            for (const instrumentId of InstrumentTags.readInstrumentIds(score.content)) {
                const tagId = tagIdPerInstrument.get(instrumentId);

                if (tagId !== undefined) {
                    assign(score.id, tagId);
                }
            }
        }

        const seedSql = createSeedSql(seedScores, seedTags, seedAssignments);
        const dumpPath = resolve(process.cwd(), "build", "seed.sql");

        writeFileSync(dumpPath, seedSql, "utf-8");
        console.log(
            `Dump written: ${dumpPath} (${seedScores.length} scores, ${seedTags.length} tags, `
            + `${seedAssignments.length} assignments)`,
        );
    } finally {
        await pool.end();
    }
};

void main();
