/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { PortableId } from "../../supplement/PortableIds.js";

/**
 * @param tag The tag whose owner the UI names.
 *
 * @returns The caption of the owning scope: the name of the group that owns the tag, or the name of the account it
 * belongs to. A tag always has one of the two.
 */
export const tagOwnerCaption = (tag: ITagInfo): string | undefined => {
    return tag.userOwned === true ? tag.ownerName : tag.groupName;
};

/**
 * A tag as the backend describes it. Every tag belongs to exactly one owner: a group or a single account. The
 * installation's vocabulary belongs to the Admins group, which is why it is usable by every signed-in user.
 */
export interface ITagInfo {
    readonly id: PortableId;
    readonly name: string;

    /** The index of the tag's colour in the fixed palette, which `TagPalette` resolves. */
    readonly colorIndex: number;

    /** The owning group; absent for a tag that belongs to a single account. */
    readonly groupId?: PortableId;

    /** The name of the owning group; absent for a tag that belongs to a single account. */
    readonly groupName?: string;

    /** The tag belongs to a single account, whose name `ownerName` carries. */
    readonly userOwned?: boolean;

    /** The name of the account the tag belongs to; absent for every tag a group owns. */
    readonly ownerName?: string;

    /** The instrument the tag stands for; set for instrument tags only, which map an instrument to its tag. */
    readonly instrumentId?: PortableId;

    /** The set list this tag defines; absent for an ordinary metadata tag. */
    readonly setListId?: PortableId;

    /**
     * The groups the tag is shared with, which may use it read-only. Present only for a tag the current user may
     * manage; the group that owns the tag is left out, because its members already inherit every right. For a
     * set-list tag these are the groups the list is shared with.
     */
    readonly sharedGroupIds?: PortableId[];

    /** The current user owns the tag's scope, so they may rename, recolour and delete it. */
    readonly editable: boolean;

    /** The current user may put the tag on a score. */
    readonly assignable: boolean;

    /** How many scores the current user can read carry the tag. */
    readonly usageCount: number;
}

/**
 * The owner a tag is given: a group or the current user. Every tag has exactly one of the two, so there is no
 * unowned vocabulary and no global scope. Only an administrator may move an ordinary tag.
 */
export interface ITagOwnerChange {
    /** The group that is to own the tag. */
    readonly groupId?: PortableId;

    /** The account that is to own the tag, which is always the one making the request. */
    readonly userId?: PortableId;
}

/** An owner scope a user may create tags in: their own account or a group. */
export interface ITagOwnerScope {
    /** The account the scope belongs to, which is always the one making the request. */
    readonly userId?: PortableId;

    /** The group the scope names; absent for the account's own scope. */
    readonly groupId?: PortableId;

    readonly name: string;
}

/**
 * One AND group of a tag filter: the tags a score has to carry and the text its title has to contain. A group with
 * neither names no condition, so it carries nothing to filter and is dropped.
 */
export interface ITagFilterGroup {
    /** The tags the score has to carry, all of them. */
    tags: PortableId[];

    /** The text the score's title has to contain. Absent when the group only names tags. */
    text?: string;
}

/**
 * A tag filter: an OR of AND groups, so `[{ tags: [a, b] }, { tags: [c], text: "samba" }]` means
 * `(a AND b) OR (c AND title contains "samba")`. It is stored exactly as it is, so a favourite restores what the
 * user picked.
 */
export interface ITagCombination {
    groups: ITagFilterGroup[];
}
