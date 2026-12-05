/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { bateriaInstruments } from "../../src/bateria-instruments.js";
import { builtInGroupIds, builtInTagIds } from "../../src/core/BuiltInIds.js";
import { PortableIds, type PortableId } from "../../src/supplement/PortableIds.js";
import type { InstrumentRole } from "../../src/core/ScoreBookDataModel.js";
import { TagPalette } from "../../src/core/TagPalette.js";
import { instrumentIdOf } from "../instrument-ids.js";

/** One instrument tag of the baseline. */
interface IBaselineTag {
    id: PortableId;
    name: string;
    colorIndex: number;
    instrumentId: PortableId;
    ownerGroupId: PortableId;
    nameGroupScope: string;
}

/**
 * @param hex A binary ID as the baseline writes it.
 *
 * @returns The portable form of that ID.
 */
const portableOf = (hex: string): PortableId => {
    const id = PortableIds.parsePortableId(Buffer.from(hex, "hex").toString("base64url"));
    if (id === undefined) {
        throw new Error("The baseline contains a non-canonical portable id.");
    }

    return id;
};

/**
 * @returns The instrument tags the baseline inserts, in the order of the insert.
 */
const baselineTags = (): IBaselineTag[] => {
    // Vitest runs with the repository root as the working directory, like the tests that read stylesheets.
    const sql = readFileSync("migrations/00000000T000000_baseline.sql", "utf-8");
    const pattern = /\(X'([0-9a-f]{24})', '([^']+)', (\d+), X'([0-9a-f]{24})',\s+X'([0-9a-f]{24})',\s+'([^']*)'\)/g;

    return Array.from(sql.matchAll(pattern), (match) => {
        return {
            id: portableOf(match[1]),
            name: match[2],
            colorIndex: Number(match[3]),
            instrumentId: portableOf(match[4]),
            ownerGroupId: portableOf(match[5]),
            nameGroupScope: match[6],
        };
    });
};

/**
 * @param instrumentId The portable instrument ID.
 *
 * @returns The role of that instrument.
 */
const roleOf = (instrumentId: PortableId): InstrumentRole => {
    const instrument = bateriaInstruments.find((candidate) => {
        return candidate.id === instrumentId;
    });

    if (instrument === undefined) {
        throw new Error(`The instrument ${instrumentId} is unknown.`);
    }

    if (instrument.role === undefined) {
        throw new Error(`The instrument ${instrumentId} names no role.`);
    }

    return instrument.role;
};

describe("baseline instrument tags", () => {
    it("gives every instrument of the catalogue a tag", () => {
        const instrumentIds = baselineTags().map((tag) => {
            return tag.instrumentId;
        });

        expect(instrumentIds).toHaveLength(bateriaInstruments.length);
        expect(new Set(instrumentIds)).toEqual(new Set(bateriaInstruments.map((instrument) => {
            return instrument.id;
        })));
    });

    it("uses the catalogue IDs for the test mappings of BananaDrum instruments", () => {
        for (const instrument of bateriaInstruments) {
            expect(instrumentIdOf(instrument.typeId), instrument.displayName).toBe(instrument.id);
        }
    });

    it("lets the Admins group own every instrument tag, with the scope column mirroring the owner", () => {
        for (const tag of baselineTags()) {
            expect(tag.ownerGroupId, tag.name).toBe(builtInGroupIds.admins);
            expect(tag.nameGroupScope, tag.name).toBe(builtInGroupIds.admins);
        }
    });

    it("wears one palette colour per instrument role", () => {
        const coloursByRole = new Map<InstrumentRole, number>();

        for (const tag of baselineTags()) {
            const role = roleOf(tag.instrumentId);
            const known = coloursByRole.get(role);

            if (known === undefined) {
                coloursByRole.set(role, tag.colorIndex);
            } else {
                expect(tag.colorIndex, tag.name).toBe(known);
            }
        }

        expect(coloursByRole.size).toBeGreaterThan(1);
    });

    it("names a role for every instrument type", () => {
        for (const instrument of bateriaInstruments) {
            expect(instrument.role, instrument.displayName).toBeDefined();
        }
    });

    it("uses colours the palette holds", () => {
        for (const tag of baselineTags()) {
            expect(tag.id).toMatch(/^[A-Za-z0-9_-]{16}$/);
            expect(TagPalette.isValidIndex(tag.colorIndex), tag.name).toBe(true);
        }
    });
});

describe("baseline built-in IDs", () => {
    it("creates the groups and demo tag with the IDs used by the application", () => {
        const sql = readFileSync("migrations/00000000T000000_baseline.sql", "utf-8").replace(/\s+/g, " ");
        const admins = PortableIds.toDatabaseId(builtInGroupIds.admins).toString("hex");
        const world = PortableIds.toDatabaseId(builtInGroupIds.world).toString("hex");
        const demo = PortableIds.toDatabaseId(builtInTagIds.demo).toString("hex");

        expect(sql).toContain(`(X'${admins}', 'Admins',`);
        expect(sql).toContain(`(X'${world}', 'World',`);
        expect(sql).toContain(`(X'${demo}', 'Demo', 0, NULL, X'${admins}', '${builtInGroupIds.admins}')`);
        expect(sql).toContain(`SELECT 'tag', id, X'${world}', 0 FROM tags `
            + `WHERE instrument_id IS NOT NULL OR id = X'${demo}'`);
    });
});
