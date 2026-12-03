/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { PortableId } from "../supplement/PortableIds.js";
import { NameText } from "./NameText.js";
import type { ITagCombination, ITagFilterGroup, ITagInfo } from "./types/tags.js";

/** A score as a combination judges it. */
export interface IFilterTarget {
    /** The tags the score carries. */
    tagIds: ReadonlySet<PortableId>;

    /** The title of the score. */
    name: string;
}

/**
 * The rules a tag combination follows: it is an OR of AND groups, each naming tags and a title text, so it is kept in
 * one canonical shape before it is stored, compared or sent to the backend.
 */
export class TagCombination {
    /** The most AND groups a combination may hold. The backend rejects a request that names more. */
    public static readonly maxGroups = 20;

    /** The most tags one AND group may hold. The backend rejects a request that names more. */
    public static readonly maxTagsPerGroup = 32;

    /** The longest title text one AND group may search. The backend rejects a request that names more. */
    public static readonly maxTextLength = 100;

    /** The combination that matches every score. */
    public static readonly empty: ITagCombination = { groups: [] };

    /**
     * @param combination The combination to canonicalise.
     *
     * @returns The combination with sorted, unique ids per group, a trimmed text, no group without a condition, and
     * the groups in a stable order.
     */
    public static normalize(combination: ITagCombination): ITagCombination {
        const groups: ITagFilterGroup[] = [];

        for (const group of combination.groups) {
            const tags = Array.from(new Set(group.tags)).sort((left, right) => {
                return left.localeCompare(right);
            });
            const text = NameText.normalize(group.text ?? "");

            if (tags.length === 0 && text.length === 0) {
                continue;
            }

            groups.push(text.length === 0 ? { tags } : { tags, text });
        }

        groups.sort((left, right) => {
            const leftOrder = left.tags.at(0);
            const rightOrder = right.tags.at(0);

            if (leftOrder === undefined && rightOrder !== undefined) {
                return 1;
            }

            if (leftOrder !== undefined && rightOrder === undefined) {
                return -1;
            }

            if (leftOrder !== undefined && rightOrder !== undefined && leftOrder !== rightOrder) {
                return leftOrder.localeCompare(rightOrder);
            }

            return (left.text ?? "").localeCompare(right.text ?? "");
        });

        return { groups };
    }

    /**
     * @param left The first combination.
     * @param right The second combination.
     *
     * @returns Whether both describe the same filter, whatever their order and grouping was.
     */
    public static equals(left: ITagCombination, right: ITagCombination): boolean {
        return JSON.stringify(TagCombination.normalize(left)) === JSON.stringify(TagCombination.normalize(right));
    }

    /**
     * @param combination The combination to test.
     * @param score The score to judge.
     *
     * @returns Whether the score satisfies the combination. An empty combination matches every score, otherwise one
     * of its AND groups has to be contained in the score's tags and its text in the score's title.
     */
    public static matches(combination: ITagCombination, score: IFilterTarget): boolean {
        const groups = TagCombination.normalize(combination).groups;

        return groups.length === 0 || groups.some((group) => {
            const carriesTags = group.tags.every((id) => {
                return score.tagIds.has(id);
            });

            return carriesTags && NameText.contains(score.name, group.text ?? "");
        });
    }

    /**
     * Drops the tag ids the current user cannot use, which happens for a stored combination when a tag was deleted
     * or belongs to a group the user left. A title text stays: it names no tag, so no right can take it away.
     *
     * @param combination The combination to restrict.
     * @param usableIds The tag ids the user can use.
     *
     * @returns The restricted, normalised combination.
     */
    public static restrict(combination: ITagCombination, usableIds: ReadonlySet<PortableId>): ITagCombination {
        return TagCombination.normalize({
            groups: combination.groups.map((group) => {
                const tags = group.tags.filter((id) => {
                    return usableIds.has(id);
                });

                return { ...group, tags };
            }),
        });
    }

    /**
     * @param combination The combination to describe.
     *
     * @returns Whether it filters anything at all.
     */
    public static isEmpty(combination: ITagCombination): boolean {
        return combination.groups.length === 0;
    }

    /**
     * @param combination The combination to count.
     *
     * @returns The number of OR groups the combination holds.
     */
    public static groupCount(combination: ITagCombination): number {
        return combination.groups.length;
    }

    /**
     * @param combination The combination to describe.
     * @param tags The known tags, from which the captions are resolved.
     *
     * @returns A readable caption like `Caixa AND Surdo OR Tamborim`, with a group that holds more than one condition
     * in parentheses and a title text quoted. The order is the one the combination carries, so a caption reads like
     * the rows it describes. Ids without a known tag are left out.
     */
    public static caption(combination: ITagCombination, tags: readonly ITagInfo[]): string {
        const namesById = new Map(tags.map((tag) => {
            return [tag.id, tag.name] as [PortableId, string];
        }));

        const groups = combination.groups.map((group) => {
            const parts = group.tags.map((id) => {
                return namesById.get(id);
            }).filter((name): name is string => {
                return name !== undefined;
            });

            if (group.text !== undefined && group.text.length > 0) {
                parts.push(`"${group.text}"`);
            }

            return parts;
        }).filter((parts) => {
            return parts.length > 0;
        });

        return groups.map((parts) => {
            const caption = parts.join(" AND ");

            return groups.length > 1 && parts.length > 1 ? `(${caption})` : caption;
        }).join(" OR ");
    }
}
