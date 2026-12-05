/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { PortableId } from "../supplement/PortableIds.js";

/**
 * The order of one set list: the places of its members, the scores that become members later, and the effect of a
 * caller reordering the part of the list it can see. These are pure rules, so the routes only read and write; they
 * never build an order themselves.
 */
export class SetListOrder {
    /**
     * @param storedIds The members whose place the list stores, in their stored order.
     * @param matchingIds The scores that carry the list's tag right now.
     *
     * @returns The canonical order: every stored member keeps its place, and a member without a stored place is
     * appended by ascending id. The tie-breaker is the same for every caller and session, so such a score lands in
     * the same place everywhere; assigning the tag normally appends it right away.
     */
    public static merge(storedIds: readonly PortableId[], matchingIds: Iterable<PortableId>): PortableId[] {
        const known = new Set(storedIds);
        const appended: PortableId[] = [];

        for (const scoreId of matchingIds) {
            if (!known.has(scoreId)) {
                appended.push(scoreId);
            }
        }

        appended.sort((left, right) => {
            return left < right ? -1 : left > right ? 1 : 0;
        });

        return [...storedIds, ...appended];
    }

    /**
     * @param canonicalIds The order of every known entry.
     * @param visibleIds The entries the caller sees, in canonical order.
     * @param submittedIds The order the caller wants for exactly those visible entries.
     *
     * @returns The canonical order with the visible entries rearranged among their own places, so entries the caller
     * does not see keep their slots, or undefined when the submitted ids are not exactly the visible ones.
     */
    public static applyVisibleOrder<T>(canonicalIds: readonly T[], visibleIds: readonly T[],
        submittedIds: readonly T[]): T[] | undefined {
        const visible = new Set(visibleIds);
        const submitted = new Set(submittedIds);

        if (submitted.size !== visible.size || submitted.size !== submittedIds.length) {
            return undefined;
        }

        for (const entryId of submitted) {
            if (!visible.has(entryId)) {
                return undefined;
            }
        }

        let next = 0;

        return canonicalIds.map((entryId) => {
            return visible.has(entryId) ? submittedIds[next++] : entryId;
        });
    }
}
