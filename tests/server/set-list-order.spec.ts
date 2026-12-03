/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { describe, expect, it } from "vitest";

import { SetListOrder } from "../../src/server/SetListOrder.js";
import { testPortableId } from "../portable-id.js";

const id = testPortableId;

describe("SetListOrder — merge", () => {
    it("keeps the stored order and appends new matches by ascending id", () => {
        expect(SetListOrder.merge([id(9), id(7)], [id(12), id(7), id(9), id(11)]))
            .toEqual([id(9), id(7), id(11), id(12)]);
    });

    it("appends a new match after the known scores, whatever its id", () => {
        expect(SetListOrder.merge([id(9), id(7)], [id(3)])).toEqual([id(9), id(7), id(3)]);
    });

    it("keeps the place of a score that does not match at the moment", () => {
        expect(SetListOrder.merge([id(9), id(7), id(5)], [id(9), id(5)])).toEqual([id(9), id(7), id(5)]);
    });

    it("keeps the stored order when every known score matches", () => {
        expect(SetListOrder.merge([id(9), id(7), id(5)], [id(7), id(5), id(9)]))
            .toEqual([id(9), id(7), id(5)]);
    });

    it("returns the stored order when nothing matches", () => {
        expect(SetListOrder.merge([id(9), id(7), id(5)], [])).toEqual([id(9), id(7), id(5)]);
    });
});

describe("SetListOrder — applyVisibleOrder", () => {
    it("rearranges the visible scores among their own places", () => {
        expect(SetListOrder.applyVisibleOrder([id(5), id(9), id(7), id(3)], [id(9), id(7)], [id(7), id(9)]))
            .toEqual([id(5), id(7), id(9), id(3)]);
    });

    it("leaves the scores the caller does not see in their slots", () => {
        expect(SetListOrder.applyVisibleOrder([id(5), id(9), id(7), id(3)], [id(3)], [id(3)]))
            .toEqual([id(5), id(9), id(7), id(3)]);
    });

    it("accepts an empty order for a list the caller sees no scores of", () => {
        expect(SetListOrder.applyVisibleOrder([id(5), id(9)], [], [])).toEqual([id(5), id(9)]);
    });

    it("refuses an order that leaves out a visible score", () => {
        expect(SetListOrder.applyVisibleOrder([id(5), id(9), id(7)], [id(9), id(7)], [id(7)])).toBeUndefined();
    });

    it("refuses ids the caller cannot see", () => {
        expect(SetListOrder.applyVisibleOrder([id(5), id(9), id(7)], [id(9), id(7)], [id(7), id(5)]))
            .toBeUndefined();
    });

    it("refuses duplicates", () => {
        expect(SetListOrder.applyVisibleOrder([id(5), id(9)], [id(5), id(9)], [id(5), id(5)])).toBeUndefined();
    });
});
