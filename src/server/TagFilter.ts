/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { NameText } from "../core/NameText.js";
import { PortableIds, type PortableId } from "../supplement/PortableIds.js";
import { TagCombination } from "../core/TagCombination.js";
import type { ITagFilterGroup } from "../core/types/tags.js";
import { type Auth, type ITokenPayload } from "./Auth.js";
import { TagRights } from "./TagRights.js";
import { type ITagRow } from "./TagAccess.js";

/** A SQL condition and the parameters it takes, in the order its placeholders appear. */
export interface IFilterCondition {
    /** The condition, written for the alias `s` of the scores table; empty when the filter matches every score. */
    sql: string;
    params: unknown[];
}

/** What keeps a requested filter from being used. Appended to as needed; the numbers are part of the API. */
export enum TagFilterProblem {
    /** The value is not a tag combination within the limits. */
    Malformed,

    /** A tag of the combination no longer exists. */
    UnavailableTag,

    /** A tag of the combination belongs to a scope the caller may not use. */
    NotUsable,
}

/**
 * The rules of the manual tag filter: an OR of AND groups, each naming tags and a title text. It narrows what a
 * caller sees but never widens it, so a tag the caller cannot use turns the request into an explicit rejection
 * instead of being dropped silently. The score collection and the set-list routes both read a filter through here,
 * so they cannot drift apart.
 */
export class TagFilter {
    /** The filter that matches every score. */
    public static readonly empty: ITagFilterGroup[] = [];

    /**
     * Reads the AND groups of a requested filter. Duplicate tags and groups without a condition drop out; everything
     * outside the limits is rejected instead of being repaired.
     *
     * @param value The combination to read: one object per group, with the tag ids and the title text it names.
     *
     * @returns The AND groups, or undefined when the value is not a combination.
     */
    public static readGroups(value: unknown): ITagFilterGroup[] | undefined {
        if (!Array.isArray(value) || value.length > TagCombination.maxGroups) {
            return undefined;
        }

        const groups: ITagFilterGroup[] = [];
        for (const rawGroup of value) {
            const group = TagFilter.readGroup(rawGroup);
            if (group === undefined) {
                return undefined;
            }

            if (group.tags.length > 0 || group.text !== undefined) {
                groups.push(group);
            }
        }

        return groups;
    }

    /**
     * @param groups The AND groups of a combination.
     *
     * @returns Every tag id the combination names.
     */
    public static tagIds(groups: readonly ITagFilterGroup[]): PortableId[] {
        return Array.from(new Set(groups.flatMap((group) => {
            return group.tags;
        })));
    }

    /**
     * @param groups The AND groups of a filter.
     *
     * @returns The condition that matches the scores of that filter, written for the alias `s` of the scores table,
     * with its parameters. An empty filter matches every score, so the condition is empty then.
     */
    public static scoreCondition(groups: readonly ITagFilterGroup[]): IFilterCondition {
        const conditions: string[] = [];
        const params: unknown[] = [];

        for (const group of groups) {
            const parts: string[] = [];

            if (group.tags.length > 0) {
                const placeholders = group.tags.map(() => {
                    return "?";
                }).join(", ");

                parts.push(`s.id IN (SELECT score_id FROM score_tags WHERE tag_id IN (${placeholders}) `
                    + "GROUP BY score_id HAVING COUNT(DISTINCT tag_id) = ?)");
                params.push(...group.tags, group.tags.length);
            }

            if (group.text !== undefined) {
                parts.push("s.name LIKE ?");
                params.push(`%${TagFilter.likeText(group.text)}%`);
            }

            conditions.push(parts.join(" AND "));
        }

        return {
            sql: conditions.length === 0 ? "" : `(${conditions.join(" OR ")})`,
            params,
        };
    }

    /**
     * @param problem The reason a filter cannot be used.
     *
     * @returns The sentence the client shows for it.
     */
    public static problemMessage(problem: TagFilterProblem): string {
        switch (problem) {
            case TagFilterProblem.UnavailableTag: {
                return "The filter names a tag that no longer exists.";
            }

            case TagFilterProblem.NotUsable: {
                return "The filter names a tag you cannot use.";
            }

            case TagFilterProblem.Malformed: {
                return "The tag filter is not valid.";
            }
        }
    }

    /**
     * Checks a requested filter against the tags the caller may use. An unknown tag and a tag of a scope the caller
     * cannot use are reported separately, because the client can offer different remedies for them.
     *
     * @param auth The authentication helper, used for the tag rows.
     * @param user The authenticated caller, or undefined for a visitor.
     * @param groups The AND groups of the filter.
     *
     * @returns The reason the filter cannot be used, if any.
     */
    public static async problem(auth: Auth, user: ITokenPayload | undefined,
        groups: readonly ITagFilterGroup[]): Promise<TagFilterProblem | undefined> {
        const tagIds = TagFilter.tagIds(groups);
        if (tagIds.length === 0) {
            return undefined;
        }

        const placeholders = tagIds.map(() => {
            return "?";
        }).join(", ");
        const tags = await auth.adapter.query<ITagRow>(
            "SELECT id, name, color_index AS colorIndex, owner_user_id AS ownerUserId, "
            + "owner_group_id AS ownerGroupId, instrument_id AS instrumentId "
            + `FROM tags WHERE id IN (${placeholders})`, tagIds,
        );

        const known = new Map(tags.map((tag) => {
            return [tag.id, tag];
        }));
        const usableIds = new Set((await TagRights.readable(auth, user, tags)).map((tag) => {
            return tag.id;
        }));

        for (const tagId of tagIds) {
            if (!known.has(tagId)) {
                return TagFilterProblem.UnavailableTag;
            }

            if (!usableIds.has(tagId)) {
                return TagFilterProblem.NotUsable;
            }
        }

        return undefined;
    }

    /**
     * @param value One requested AND group.
     *
     * @returns The group as it is stored, or undefined when it is not one.
     */
    private static readGroup(value: unknown): ITagFilterGroup | undefined {
        if (typeof value !== "object" || value === null) {
            return undefined;
        }

        const raw = value as { tags?: unknown; text?: unknown; };
        const rawTags = raw.tags ?? [];
        if (!Array.isArray(rawTags) || rawTags.length > TagCombination.maxTagsPerGroup) {
            return undefined;
        }

        const tags: PortableId[] = [];
        for (const rawTagId of rawTags) {
            const tagId = PortableIds.parsePortableId(rawTagId);
            if (tagId === undefined) {
                return undefined;
            }

            tags.push(tagId);
        }

        if (raw.text !== undefined && raw.text !== null && typeof raw.text !== "string") {
            return undefined;
        }

        const text = NameText.normalize((raw.text as string | undefined) ?? "");
        if (NameText.codePointCount(text) > TagCombination.maxTextLength) {
            return undefined;
        }

        return text.length === 0
            ? { tags: Array.from(new Set(tags)) }
            : { tags: Array.from(new Set(tags)), text };
    }

    /**
     * @param text The title text of a group.
     *
     * @returns The text as the pattern of a `LIKE` comparison, with the characters that pattern treats specially
     * escaped, so a title is searched for the text the user typed.
     */
    private static likeText(text: string): string {
        return text.replace(/[\\%_]/g, (character) => {
            return `\\${character}`;
        });
    }
}
