/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { ITag } from "../components/ui/framework/TagInput.js";
import type { ITagInfo } from "../core/types/tags.js";
import type { PortableId } from "../supplement/PortableIds.js";

/** Turns tag ids into the badges a tag list displays. */
export class TagBadges {
    /**
     * @param ids The tag ids to resolve.
     * @param catalogue The tags the current user can use.
     *
     * @returns The badges of those ids, without the ids the catalogue does not hold.
     */
    public static resolve(ids: readonly PortableId[], catalogue: readonly ITagInfo[]): ITag[] {
        const byId = new Map(catalogue.map((tag) => {
            return [tag.id, tag] as [PortableId, ITagInfo];
        }));

        return ids.map((id) => {
            return byId.get(id);
        }).filter((tag): tag is ITagInfo => {
            return tag !== undefined;
        }).map((tag) => {
            return { id: tag.id, caption: tag.name, colorIndex: tag.colorIndex };
        });
    }

    /**
     * @param ids The tag ids to resolve.
     * @param catalogue The tags the current user can use.
     *
     * @returns The badges of the tags a person assigned to the entity. Instrument tags are left out: they follow
     * the tracks of a score and serve the filter, not the display.
     */
    public static userTags(ids: readonly PortableId[], catalogue: readonly ITagInfo[]): ITag[] {
        const byId = new Map(catalogue.map((tag) => {
            return [tag.id, tag] as [PortableId, ITagInfo];
        }));

        return ids.map((id) => {
            return byId.get(id);
        }).filter((tag): tag is ITagInfo => {
            return tag !== undefined && tag.instrumentId === undefined;
        }).map((tag) => {
            return { id: tag.id, caption: tag.name, colorIndex: tag.colorIndex };
        });
    }
}
