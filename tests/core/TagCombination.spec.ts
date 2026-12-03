/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { describe, expect, it } from "vitest";

import { TagCombination } from "../../src/core/TagCombination.js";
import type { PortableId } from "../../src/supplement/PortableIds.js";
import type { ITagInfo } from "../../src/core/types/tags.js";
import { instrumentIdOf } from "../instrument-ids.js";
import { testPortableId } from "../portable-id.js";

const id = testPortableId;

const tag = (id: PortableId, name: string): ITagInfo => {
    return {
        id, name, colorIndex: 2, editable: false, assignable: true, usageCount: 0,
        instrumentId: instrumentIdOf(name),
    };
};

const tags = [tag(id(1), "Caixa"), tag(id(2), "Surdo"), tag(id(3), "Tamborim")];

describe("TagCombination — normalize", () => {
    it("sorts and de-duplicates the ids of every group", () => {
        expect(TagCombination.normalize({ groups: [{ tags: [id(3), id(1), id(3)] }] }))
            .toEqual({ groups: [{ tags: [id(1), id(3)] }] });
    });

    it("drops the groups without a condition", () => {
        expect(TagCombination.normalize({ groups: [{ tags: [] }, { tags: [id(2)] }] }))
            .toEqual({ groups: [{ tags: [id(2)] }] });
    });

    it("trims the title text of a group and drops a text that was only white space", () => {
        expect(TagCombination.normalize({ groups: [{ tags: [], text: "  samba  " }, { tags: [], text: "   " }] }))
            .toEqual({ groups: [{ tags: [], text: "samba" }] });
    });

    it("keeps a group that only searches a title", () => {
        expect(TagCombination.normalize({ groups: [{ tags: [], text: "samba" }, { tags: [id(2)] }] }))
            .toEqual({ groups: [{ tags: [id(2)] }, { tags: [], text: "samba" }] });
    });

    it("brings the groups into a stable order", () => {
        const first = TagCombination.normalize({ groups: [{ tags: [id(3)] }, { tags: [id(1)] }] });
        const second = TagCombination.normalize({ groups: [{ tags: [id(1)] }, { tags: [id(3)] }] });

        expect(first).toEqual(second);
    });
});

describe("TagCombination — equals", () => {
    it("treats both orders as the same combination", () => {
        expect(TagCombination.equals({ groups: [{ tags: [id(1), id(2)] }] },
            { groups: [{ tags: [id(2), id(1)] }] }))
            .toBe(true);
        expect(TagCombination.equals({ groups: [{ tags: [id(1)] }, { tags: [id(2)] }] },
            { groups: [{ tags: [id(2)] }, { tags: [id(1)] }] })).toBe(true);
    });

    it("keeps AND apart from OR", () => {
        expect(TagCombination.equals({ groups: [{ tags: [id(1), id(2)] }] },
            { groups: [{ tags: [id(1)] }, { tags: [id(2)] }] }))
            .toBe(false);
    });

    it("tells a title text apart from a group without one", () => {
        expect(TagCombination.equals({ groups: [{ tags: [id(1)], text: "samba" }] },
            { groups: [{ tags: [id(1)] }] }))
            .toBe(false);
    });
});

describe("TagCombination — matches", () => {
    it("matches every score for the empty combination", () => {
        expect(TagCombination.matches(TagCombination.empty, { tagIds: new Set<PortableId>(), name: "Samba" }))
            .toBe(true);
    });

    it("requires every tag of one AND group", () => {
        expect(TagCombination.matches({ groups: [{ tags: [id(1), id(2)] }] },
            { tagIds: new Set([id(1), id(2)]), name: "" }))
            .toBe(true);
        expect(TagCombination.matches({ groups: [{ tags: [id(1), id(2)] }] }, { tagIds: new Set([id(1)]), name: "" }))
            .toBe(false);
    });

    it("accepts a score that satisfies any one of the OR groups", () => {
        const combination = { groups: [{ tags: [id(1), id(2)] }, { tags: [id(3)] }] };

        expect(TagCombination.matches(combination, { tagIds: new Set([id(1), id(2)]), name: "" })).toBe(true);
        expect(TagCombination.matches(combination, { tagIds: new Set([id(3), id(9)]), name: "" })).toBe(true);
        expect(TagCombination.matches(combination, { tagIds: new Set([id(1)]), name: "" })).toBe(false);
    });

    it("ignores the tags a score carries in addition", () => {
        expect(TagCombination.matches({ groups: [{ tags: [id(1)] }] },
            { tagIds: new Set([id(1), id(2), id(3)]), name: "" }))
            .toBe(true);
    });

    it("searches the title text the way the collation compares names", () => {
        const combination = { groups: [{ tags: [], text: "cafe" }] };

        expect(TagCombination.matches(combination, { tagIds: new Set<PortableId>(), name: "Café Rumba" })).toBe(true);
        expect(TagCombination.matches(combination, { tagIds: new Set<PortableId>(), name: "Samba" })).toBe(false);
    });

    it("needs both the tags and the text of a group", () => {
        const combination = { groups: [{ tags: [id(1)], text: "samba" }] };

        expect(TagCombination.matches(combination, { tagIds: new Set([id(1)]), name: "Samba Reggae" })).toBe(true);
        expect(TagCombination.matches(combination, { tagIds: new Set([id(1)]), name: "Ijesha" })).toBe(false);
        expect(TagCombination.matches(combination, { tagIds: new Set<PortableId>(), name: "Samba Reggae" }))
            .toBe(false);
    });
});

describe("TagCombination — restrict", () => {
    it("removes the ids the user cannot use", () => {
        const restricted = TagCombination.restrict({ groups: [{ tags: [id(1), id(2)] }, { tags: [id(3)] }] },
            new Set([id(1)]));

        expect(restricted).toEqual({ groups: [{ tags: [id(1)] }] });
    });

    it("drops a group that becomes empty that way", () => {
        const restricted = TagCombination.restrict({ groups: [{ tags: [id(1)] }, { tags: [id(3)] }] },
            new Set([id(1)]));

        expect(restricted).toEqual({ groups: [{ tags: [id(1)] }] });
    });

    it("keeps the title text of a group whose tags it drops", () => {
        const restricted = TagCombination.restrict({ groups: [{ tags: [id(3)], text: "samba" }] }, new Set([id(1)]));

        expect(restricted).toEqual({ groups: [{ tags: [], text: "samba" }] });
    });

    it("yields the empty combination when no id survives", () => {
        expect(TagCombination.restrict({ groups: [{ tags: [id(3)] }] }, new Set([id(1)])))
            .toEqual(TagCombination.empty);
    });
});

describe("TagCombination — caption", () => {
    it("names a single group without parentheses", () => {
        expect(TagCombination.caption({ groups: [{ tags: [id(1), id(2)] }] }, tags)).toBe("Caixa AND Surdo");
    });

    it("brackets the groups when they are OR-ed", () => {
        expect(TagCombination.caption({ groups: [{ tags: [id(1), id(2)] }, { tags: [id(3)] }] }, tags))
            .toBe("(Caixa AND Surdo) OR Tamborim");
    });

    it("keeps the order the combination carries, so the caption reads like its rows", () => {
        expect(TagCombination.caption({ groups: [{ tags: [id(3)] }, { tags: [id(1)] }] }, tags))
            .toBe("Tamborim OR Caixa");
    });

    it("quotes the title text of a group", () => {
        expect(TagCombination.caption({ groups: [{ tags: [id(1)], text: "samba" }] }, tags))
            .toBe('Caixa AND "samba"');
    });

    it("leaves out ids that no known tag explains", () => {
        expect(TagCombination.caption({ groups: [{ tags: [id(1), id(9)] }] }, tags)).toBe("Caixa");
    });

    it("is empty for the empty combination", () => {
        expect(TagCombination.caption(TagCombination.empty, tags)).toBe("");
    });
});
