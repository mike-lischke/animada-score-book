/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { builtInGroupIds, builtInTagIds } from "../src/core/BuiltInIds.js";
import { PortableIds, type PortableId } from "../src/supplement/PortableIds.js";

/** A score row of the seed data. */
export interface ISeedScore {
    id: PortableId;
    name: string;
    content: string;
}

/**
 * A tag the seed creates. The seed runs before anybody registered, so it can name only the groups of the baseline
 * schema - Admins and World - whose IDs are fixed. The baseline already supplies the instrument tags and the demo tag.
 */
export interface ISeedTag {
    id: PortableId;
    name: string;

    /** The index of the tag's colour in the fixed palette. */
    colorIndex: number;

    /** The baseline group that owns the tag; undefined for a global tag. */
    ownerGroupId?: PortableId;

    /** The baseline groups the tag is shared with, read-only. */
    sharedWith: PortableId[];
}

/** An assignment of a tag to a score. Every tag has a fixed ID, so the assignment names both by ID. */
export interface ISeedScoreTag {
    /** The score that carries the tag. */
    scoreId: PortableId;

    /** The tag on the score: one of the seed or one of the baseline. */
    tagId: PortableId;
}

/**
 * Escapes a value as MySQL string literal. MySQL reads a backslash as an escape character, so quotes and
 * backslashes both need one.
 *
 * @param value The raw value.
 *
 * @returns The value as MySQL string literal, including the quotes.
 */
const asLiteral = (value: string): string => {
    return `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
};

const asDatabaseId = (id: PortableId): string => {
    return `X'${PortableIds.toDatabaseId(id).toString("hex")}'`;
};

/**
 * @param comment The section headline.
 * @param statement The insert statement, without values.
 * @param values The formatted value rows.
 *
 * @returns The lines of a multi-row insert, or a placeholder comment when there are no rows.
 */
const insertSection = (comment: string, statement: string, values: string[]): string[] => {
    if (values.length === 0) {
        return [comment, "-- No rows.", ""];
    }

    return [comment, statement, `${values.join(",\n")};`, ""];
};

const tagSection = (tags: ISeedTag[]): string[] => {
    const values = tags.map((tag) => {
        // The scope column mirrors the owner, which is what the unique key over the name runs on.
        const owner = tag.ownerGroupId === undefined ? "NULL" : asDatabaseId(tag.ownerGroupId);
        const scope = asLiteral(tag.ownerGroupId ?? "");

        return `  (${asDatabaseId(tag.id)}, ${asLiteral(tag.name)}, ${tag.colorIndex}, ${owner}, ${scope})`;
    });

    // A database whose scores were all deleted is seeded again, and its tags may still exist.
    return insertSection("-- Tags",
        "INSERT IGNORE INTO tags (id, name, color_index, owner_group_id, name_group_scope) VALUES", values);
};

const tagShareSection = (tags: ISeedTag[]): string[] => {
    const values = tags.flatMap((tag) => {
        return tag.sharedWith.map((groupId) => {
            return `  ('tag', ${asDatabaseId(tag.id)}, ${asDatabaseId(groupId)}, 0)`;
        });
    });

    return insertSection("-- Tag shares",
        "INSERT IGNORE INTO entity_groups (entity_type, entity_id, group_id, writable) VALUES", values);
};

const scoreSection = (scores: ISeedScore[]): string[] => {
    const values = scores.map((score) => {
        return `  (${asDatabaseId(score.id)}, ${asLiteral(score.name)}, ${asLiteral(score.content)})`;
    });

    return insertSection("-- Scores", "INSERT INTO scores (id, name, content) VALUES", values);
};

const scoreTagSection = (scoreTags: ISeedScoreTag[]): string[] => {
    const values = scoreTags.map((assignment) => {
        return `  (${asDatabaseId(assignment.scoreId)}, ${asDatabaseId(assignment.tagId)})`;
    });

    return insertSection("-- Score tags", "INSERT INTO score_tags (score_id, tag_id) VALUES", values);
};

/**
 * @param scoreTags The tag assignments of the seed.
 *
 * @returns The World read grant of every demo score: the demo tag publishes a score through its permissions.
 */
const demoShareSection = (scoreTags: ISeedScoreTag[]): string[] => {
    const values = scoreTags.filter((assignment) => {
        return assignment.tagId === builtInTagIds.demo;
    }).map((assignment) => {
        return `  ('score', ${asDatabaseId(assignment.scoreId)}, ${asDatabaseId(builtInGroupIds.world)}, 0)`;
    });

    return insertSection("-- Demo score shares",
        "INSERT IGNORE INTO entity_groups (entity_type, entity_id, group_id, writable) VALUES", values);
};

/**
 * Writes the seed data as a SQL script that the backend imports into an empty database. Every row is written after
 * the rows it refers to: the tags and their shares first, then the scores, then the assignments and the World read
 * grants of the demo scores.
 *
 * @param scores The score rows to write.
 * @param tags The tags the seed creates.
 * @param scoreTags The tag assignments to write.
 *
 * @returns The seed script.
 */
export const createSeedSql = (scores: ISeedScore[], tags: ISeedTag[], scoreTags: ISeedScoreTag[]): string => {
    const lines: string[] = [
        "-- Seed data for Animada Score Book",
        `-- Generated: ${new Date().toISOString()}`,
        "",
        ...tagSection(tags),
        ...tagShareSection(tags),
        ...scoreSection(scores),
        ...scoreTagSection(scoreTags),
        ...demoShareSection(scoreTags),
    ];

    return lines.join("\n");
};
