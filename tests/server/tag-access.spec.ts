/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { describe, expect, it } from "vitest";

import { instrumentIdOf } from "../instrument-ids.js";
import { testPortableId } from "../portable-id.js";
import { builtInTagIds } from "../../src/core/BuiltInIds.js";
import { TagAccess, type ITagAccessContext, type ITagRow } from "../../src/server/TagAccess.js";

const id = testPortableId;

/** Stands in for the Admins group, which owns the instrument tags and the demo tag. */
const adminsGroupId = id(30);

const demoTag: ITagRow = {
    id: builtInTagIds.demo, name: "Demo Score", colorIndex: 1, ownerUserId: null, ownerGroupId: adminsGroupId,
    instrumentId: null,
};
const instrumentTag: ITagRow = {
    id: id(2), name: "Caixa", colorIndex: 2, ownerUserId: null, ownerGroupId: adminsGroupId,
    instrumentId: instrumentIdOf("5"),
};
const administeredTag: ITagRow = {
    id: id(3), name: "Set list", colorIndex: 4, ownerUserId: null, ownerGroupId: id(10), instrumentId: null,
};
const foreignTag: ITagRow = {
    id: id(4), name: "Internal", colorIndex: 5, ownerUserId: null, ownerGroupId: id(20), instrumentId: null,
};
const personalTag: ITagRow = {
    id: id(5), name: "Meins", colorIndex: 6, ownerUserId: id(3), ownerGroupId: null, instrumentId: null,
};
const unownedTag: ITagRow = {
    id: id(6), name: "Wettkampf", colorIndex: 7, ownerUserId: null, ownerGroupId: null, instrumentId: null,
};

const administrator: ITagAccessContext = {
    isSignedIn: true, userId: id(1), isAdmin: true, memberGroupIds: [adminsGroupId], adminGroupIds: [],
};
const groupAdmin: ITagAccessContext = {
    isSignedIn: true, userId: id(2), isAdmin: false, memberGroupIds: [id(10)], adminGroupIds: [id(10)],
};
const member: ITagAccessContext = {
    isSignedIn: true, userId: id(3), isAdmin: false, memberGroupIds: [id(20)], adminGroupIds: [],
};
const visitor: ITagAccessContext = { isSignedIn: false, isAdmin: false, memberGroupIds: [], adminGroupIds: [] };

describe("TagAccess — usable tags", () => {
    it("gives a visitor without a session no tags", () => {
        expect(TagAccess.canUse(visitor, demoTag)).toBe(false);
        expect(TagAccess.canUse(visitor, instrumentTag)).toBe(false);
        expect(TagAccess.canUse(visitor, unownedTag)).toBe(false);
    });

    it("keeps a row that belongs to nobody with the administrators", () => {
        expect(TagAccess.canUse(member, unownedTag)).toBe(false);
        expect(TagAccess.canUse(groupAdmin, unownedTag)).toBe(false);
        expect(TagAccess.canUse(administrator, unownedTag)).toBe(true);
    });

    it("treats the instrument tags and the demo tag like any tag of the Admins group", () => {
        expect(TagAccess.canUse(administrator, demoTag)).toBe(true);
        expect(TagAccess.canUse(administrator, instrumentTag)).toBe(true);

        // Everybody else reaches them through the grant to World, which TagRights checks.
        expect(TagAccess.canUse(member, demoTag)).toBe(false);
        expect(TagAccess.canUse(groupAdmin, instrumentTag)).toBe(false);
    });

    it("keeps a group tag with the members of that group", () => {
        expect(TagAccess.canUse(member, foreignTag)).toBe(true);
        expect(TagAccess.canUse(member, administeredTag)).toBe(false);
        expect(TagAccess.canUse(groupAdmin, administeredTag)).toBe(true);
    });

    it("keeps a personal tag with its user", () => {
        expect(TagAccess.canUse(member, personalTag)).toBe(true);
        expect(TagAccess.canUse(groupAdmin, personalTag)).toBe(false);
    });

    it("lets an administrator reach every tag", () => {
        expect(TagAccess.canUse(administrator, foreignTag)).toBe(true);
        expect(TagAccess.canUse(administrator, personalTag)).toBe(true);
    });
});

describe("TagAccess — managing tags", () => {
    it("gives an administrator every tag", () => {
        expect(TagAccess.canManage(administrator, demoTag)).toBe(true);
        expect(TagAccess.canManage(administrator, administeredTag)).toBe(true);
        expect(TagAccess.canManage(administrator, personalTag)).toBe(true);
    });

    it("gives a member the tags of every group it belongs to, the owning group included", () => {
        expect(TagAccess.canManage(groupAdmin, administeredTag)).toBe(true);
        expect(TagAccess.canManage(member, foreignTag)).toBe(true);
        expect(TagAccess.canManage(member, administeredTag)).toBe(false);
    });

    it("gives nobody but the administrators an unowned tag", () => {
        expect(TagAccess.canManage(member, unownedTag)).toBe(false);
        expect(TagAccess.canManage(groupAdmin, instrumentTag)).toBe(false);
    });

    it("keeps a personal tag with its user", () => {
        expect(TagAccess.canManage(member, personalTag)).toBe(true);
        expect(TagAccess.canManage(groupAdmin, personalTag)).toBe(false);
    });
});

describe("TagAccess — creating tags", () => {
    it("allows creating tags to administrators only", () => {
        expect(TagAccess.canCreate(administrator)).toBe(true);
        expect(TagAccess.canCreate(groupAdmin)).toBe(false);
        expect(TagAccess.canCreate(member)).toBe(false);
        expect(TagAccess.canCreate(visitor)).toBe(false);
    });
});
