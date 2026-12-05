/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { describe, expect, it } from "vitest";

import {
    isPackedArrangement, packArrangementSnapshot, stringifyPackedArrangement, tryParsePackedArrangement,
    unpackArrangementSnapshot, type IPackedArrangement
} from "../../../src/core/serialisation/snapshot-packing.js";
import { arrangementSnapshotVersion } from "../../../src/core/serialisation/snapshots.js";
import type { IArrangementSnapshot } from "../../../src/core/types/general.js";
import { bateriaInstrumentKeys, instrumentIdOf } from "../../instrument-ids.js";
import { testPortableId } from "../../portable-id.js";

const sampleSnapshot: IArrangementSnapshot = {
    version: arrangementSnapshotVersion,
    title: "Sample",
    timeParams: { timeSignature: "4/4", tempo: 120, length: 2, pulse: "4n" },
    tracks: [
        {
            id: 1,
            instrumentId: instrumentIdOf("0"),
            measures: [
                {
                    number: 1,
                    meter: {
                        beats: 4,
                        beatUnits: 4,
                    },
                    events: [
                        {
                            start: { numerator: 0, denominator: 1 },
                            duration: { numerator: 1, denominator: 16 },
                            noteStyleId: "x",
                        },
                        { start: { numerator: 1, denominator: 16 }, duration: { numerator: 3, denominator: 16 } },
                        {
                            start: { numerator: 1, denominator: 4 },
                            duration: { numerator: 1, denominator: 16 },
                            noteStyleId: "o",
                        },
                        { start: { numerator: 5, denominator: 16 }, duration: { numerator: 11, denominator: 16 } },
                    ],
                    subdivisions: [],
                },
                {
                    number: 2,
                    meter: {
                        beats: 4,
                        beatUnits: 4,
                    },
                    events: [{ start: { numerator: 0, denominator: 1 }, duration: { numerator: 1, denominator: 1 } }],
                    subdivisions: [],
                },
            ],
        },
        {
            id: 2,
            instrumentId: instrumentIdOf("3"),
            measures: [{
                number: 1,
                meter: {
                    beats: 4,
                    beatUnits: 4,
                },
                events: [{ start: { numerator: 0, denominator: 1 }, duration: { numerator: 1, denominator: 1 } }],
                subdivisions: [],
            }],
        },
    ],
};

describe("CompactSnapshot", () => {
    const instruments = bateriaInstrumentKeys;

    it("packs and unpacks an arrangement snapshot losslessly", () => {
        const packed = packArrangementSnapshot(sampleSnapshot);
        const restored = unpackArrangementSnapshot(packed, instruments);
        expect(restored).toEqual(sampleSnapshot);
    });

    it("omits the title field when undefined", () => {
        const withoutTitle: IArrangementSnapshot = { ...sampleSnapshot };
        delete withoutTitle.title;
        const packed = packArrangementSnapshot(withoutTitle);
        expect(packed.t).toBeUndefined();
        expect(unpackArrangementSnapshot(packed, instruments).title).toBeUndefined();
    });

    it("produces a smaller JSON than the verbose snapshot", () => {
        const compact = stringifyPackedArrangement(sampleSnapshot);
        const verbose = JSON.stringify(sampleSnapshot);
        expect(compact.length).toBeLessThan(verbose.length);
    });

    it("recognises packed payloads via the type guard", () => {
        const packed = packArrangementSnapshot(sampleSnapshot);
        expect(isPackedArrangement(packed)).toBe(true);
        expect(isPackedArrangement(sampleSnapshot)).toBe(false);
        expect(isPackedArrangement(null)).toBe(false);
        expect(isPackedArrangement("xyz")).toBe(false);
    });

    it("tryParsePackedArrangement returns undefined for non-JSON input", () => {
        expect(tryParsePackedArrangement("a2=ab12&t=foo", instruments)).toBeUndefined();
        expect(tryParsePackedArrangement("not json", instruments)).toBeUndefined();
        expect(tryParsePackedArrangement("{not valid}", instruments)).toBeUndefined();
        expect(tryParsePackedArrangement("[1,2,3]", instruments)).toBeUndefined();
    });

    it("tryParsePackedArrangement round-trips compact JSON", () => {
        const json = stringifyPackedArrangement(sampleSnapshot);
        const restored = tryParsePackedArrangement(json, instruments);
        expect(restored).toEqual(sampleSnapshot);
    });

    it("rejects packed content of an older schema version", () => {
        const packed: IPackedArrangement = { ...packArrangementSnapshot(sampleSnapshot), v: 4 };

        expect(() => {
            unpackArrangementSnapshot(packed, instruments);
        }).toThrowError("Unsupported snapshot schema version: 4");
    });

    it("maps the BananaDrum keys of schema 7 to instrument IDs and drops the score ID", () => {
        const current = packArrangementSnapshot(sampleSnapshot);
        const keyedTracks = current.k.map(([id, , measures], index) => {
            return [id, index === 0 ? "0" : "3", measures];
        });
        const packed = { ...current, v: 7, k: keyedTracks, s: "12345" } as unknown as IPackedArrangement;

        const restored = unpackArrangementSnapshot(packed, instruments);

        expect(restored.tracks.map((track) => {
            return track.instrumentId;
        })).toEqual([instrumentIdOf("0"), instrumentIdOf("3")]);
        expect(restored.scoreId).toBeUndefined();
    });

    it("rejects a schema 7 track whose BananaDrum key names no instrument", () => {
        const current = packArrangementSnapshot(sampleSnapshot);
        const keyedTracks = current.k.map(([id, , measures]) => {
            return [id, "zz", measures];
        });
        const packed = { ...current, v: 7, k: keyedTracks } as unknown as IPackedArrangement;

        expect(() => {
            unpackArrangementSnapshot(packed, instruments);
        }).toThrowError("Invalid packed arrangement: unknown instrument \"zz\"");
    });

    it("rejects a current track whose instrument ID is not portable", () => {
        const current = packArrangementSnapshot(sampleSnapshot);
        const packed = { ...current, k: [[1, "0", current.k[0][2]]] } as unknown as IPackedArrangement;

        expect(() => {
            unpackArrangementSnapshot(packed, instruments);
        }).toThrowError("Invalid packed arrangement: invalid instrument ID");
    });

    it("carries extension chunks through a round-trip", () => {
        const extensions = { measureWidths: { 3: 2000 }, someLaterChunk: [1, 2, 3] };
        const withExtensions: IArrangementSnapshot = { ...sampleSnapshot, extensions };

        const packed = packArrangementSnapshot(withExtensions);

        expect(packed.c).toEqual(extensions);
        expect(unpackArrangementSnapshot(packed, instruments).extensions).toEqual(extensions);
    });

    it("omits the chunk container while no feature stores anything", () => {
        const packed = packArrangementSnapshot(sampleSnapshot);

        expect(packed.c).toBeUndefined();
        expect(unpackArrangementSnapshot(packed, instruments).extensions).toBeUndefined();
    });

    it("treats an empty chunk container as no extensions", () => {
        const packed: IPackedArrangement = { ...packArrangementSnapshot(sampleSnapshot), c: {} };

        expect(unpackArrangementSnapshot(packed, instruments).extensions).toBeUndefined();
    });

    it("preserves scoreId through pack → stringify → parse → unpack round-trip", () => {
        const withScoreId: IArrangementSnapshot = { ...sampleSnapshot, scoreId: testPortableId(12345) };
        const packed = packArrangementSnapshot(withScoreId);
        const json = JSON.stringify(packed);
        const restored = tryParsePackedArrangement(json, instruments);

        expect(restored).toBeDefined();
        expect(restored!.scoreId).toBe(testPortableId(12345));
    });

    it("omits scoreId from packed output when not set", () => {
        const withoutScoreId: IArrangementSnapshot = { ...sampleSnapshot };
        delete withoutScoreId.scoreId;

        const packed = packArrangementSnapshot(withoutScoreId);
        const json = JSON.stringify(packed);
        const restored = tryParsePackedArrangement(json, instruments);

        expect(restored).toBeDefined();
        expect(restored!.scoreId).toBeUndefined();
    });
});
