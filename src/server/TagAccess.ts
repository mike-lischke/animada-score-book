/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { type Auth, type ITokenPayload } from "./Auth.js";
import type { PortableId } from "../supplement/PortableIds.js";
import type { DbRow } from "./database.js";

/** A tag row, read with the column aliases the queries state. */
export interface ITagRow extends DbRow {
    id: PortableId;
    name: string;

    /** The index of the tag's colour in the fixed palette. */
    colorIndex: number;

    /** The user who owns the tag, or null when a group or the installation owns it. */
    ownerUserId: PortableId | null;

    /** The group that owns the tag, or null when a user or the installation owns it. */
    ownerGroupId: PortableId | null;

    /** Set only for an instrument tag: the portable ID of the instrument it stands for. */
    instrumentId: PortableId | null;
}

/**
 * The tag rules of one caller, gathered once per request: which tags the caller can see, where they may create
 * tags, and which of the visible tags they own. Building it needs three queries, the checks themselves none.
 */
export interface ITagAccessContext {
    /** Visitors without a session get no tags at all. */
    isSignedIn: boolean;
    userId?: PortableId;
    isAdmin: boolean;

    /** The groups the caller belongs to, which makes their tags usable. */
    memberGroupIds: PortableId[];

    /** The groups the caller administers, which makes their tags usable and editable. */
    adminGroupIds: PortableId[];
}

export class TagAccess {
    /** Name of the owner scope of the global tags, which the tag row itself does not carry. */
    public static readonly globalScopeName = "Global";

    /** The longest name a tag may carry. The `name` column holds 100 characters, so there is headroom left. */
    public static readonly maxNameLength = 64;

    /**
     * @param auth The authentication helper, used for the admin and group queries.
     * @param user The authenticated caller, or undefined for a visitor.
     *
     * @returns The rules that apply to this caller.
     */
    public static async contextFor(auth: Auth, user: ITokenPayload | undefined): Promise<ITagAccessContext> {
        if (!user) {
            return { isSignedIn: false, isAdmin: false, memberGroupIds: [], adminGroupIds: [] };
        }

        const isAdmin = await auth.isUserInAdminGroup(user.userId);

        let memberGroupIds: PortableId[];
        if (user.authType === "group" && user.groupId !== undefined) {
            memberGroupIds = [user.groupId];
        } else {
            const rows = await auth.adapter.query<{ groupId: PortableId; }>(
                "SELECT group_id AS groupId FROM user_groups WHERE user_id = ?", [user.userId],
            );
            memberGroupIds = rows.map((row) => {
                return row.groupId;
            });
        }

        const adminRows = await auth.adapter.query<{ id: PortableId; }>(
            "SELECT id FROM `groups` WHERE admin_id = ?", [user.userId],
        );
        const adminGroupIds = adminRows.map((row) => {
            return row.id;
        });

        return { isSignedIn: true, userId: user.userId, isAdmin, memberGroupIds, adminGroupIds };
    }

    /**
     * @param context The rules of the caller.
     * @param tag The tag in question.
     *
     * @returns Whether the caller may see and use the tag. Everything else about a tag is invisible to a caller
     * who cannot use it: it stays out of the catalogue, the completions, a score's tag row and a filter. A tag without
     * an owner is the installation's vocabulary and belongs to everybody who is signed in; an owned tag belongs to its
     * owner's group or - for a personal one - to its user. Sharing with further groups, World among them, is not part
     * of this check: it needs the stored grants, which `TagRights` reads.
     */
    public static canUse(context: ITagAccessContext, tag: ITagRow): boolean {
        if (!context.isSignedIn) {
            return false;
        }

        if (tag.ownerUserId === null && tag.ownerGroupId === null) {
            return true;
        }

        if (context.isAdmin) {
            return true;
        }

        return TagAccess.ownerGroupOf(context, tag) || tag.ownerUserId === context.userId;
    }

    /**
     * @param context The rules of the caller.
     * @param tag The tag in question.
     *
     * @returns Whether the caller may rename or delete the tag and put it on a score. The administrators answer for
     * the whole installation; otherwise the owner decides, and a member of the owning group inherits every right
     * that group has on the tag. A personal tag belongs to its user alone.
     */
    public static canManage(context: ITagAccessContext, tag: ITagRow): boolean {
        if (!context.isSignedIn) {
            return false;
        }

        if (context.isAdmin) {
            return true;
        }

        return TagAccess.ownerGroupOf(context, tag) || tag.ownerUserId === context.userId;
    }

    /**
     * @param context The rules of the caller.
     *
     * @returns Whether the caller may create tags at all, which only an administrator may. Private tags for
     * everybody are a later change, not a current one.
     */
    public static canCreate(context: ITagAccessContext): boolean {
        return context.isSignedIn && context.isAdmin;
    }

    /**
     * @param context The rules of the caller.
     * @param tag The tag in question.
     *
     * @returns Whether the caller belongs to the group that owns the tag: as a member, who inherits the group's
     * rights, or as its administrator.
     */
    private static ownerGroupOf(context: ITagAccessContext, tag: ITagRow): boolean {
        if (tag.ownerGroupId === null) {
            return false;
        }

        return context.memberGroupIds.includes(tag.ownerGroupId)
            || context.adminGroupIds.includes(tag.ownerGroupId);
    }
}
