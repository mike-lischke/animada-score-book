/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { describe, expect, it } from "vitest";

import { ScoreLineupStatus } from "../../src/core/DatabaseTypes.js";
import { ScoreLineup } from "../../src/core/ScoreLineup.js";
import { arrangementSnapshotVersion } from "../../src/core/serialisation/snapshots.js";
import { instrumentIdOf } from "../instrument-ids.js";

const surdo = instrumentIdOf("5");
const caixa = instrumentIdOf("7");

/**
 * @param version The schema version of the packed arrangement.
 * @param tracks The packed tracks, each with its id, instrument and no measures.
 *
 * @returns Packed arrangement content as a score stores it.
 */
const packedContent = (version: number, tracks: Array<[number, string]>): string => {
    const packedTracks = tracks.map(([id, instrument]) => {
        return [id, instrument, []];
    });

    return JSON.stringify({ v: version, p: ["4/4", 110, 1, "q"], k: packedTracks });
};

describe("ScoreLineup", () => {
    it("reads the tracks of a current arrangement in score order", () => {
        const content = packedContent(arrangementSnapshotVersion, [[1, surdo], [2, caixa], [3, surdo]]);
        const lineup = ScoreLineup.read(content);

        expect(lineup).toEqual({
            status: ScoreLineupStatus.Ok,
            tracks: [
                { trackId: 1, instrumentId: surdo },
                { trackId: 2, instrumentId: caixa },
                { trackId: 3, instrumentId: surdo },
            ],
        });
    });

    it("keeps two tracks of the same instrument apart", () => {
        const lineup = ScoreLineup.read(packedContent(arrangementSnapshotVersion, [[4, surdo], [9, surdo]]));

        expect(lineup.tracks.map((track) => {
            return track.trackId;
        })).toEqual([4, 9]);
    });

    it("reports an older arrangement that names its instruments by BananaDrum key as unreadable", () => {
        const lineup = ScoreLineup.read(packedContent(7, [[1, "2"]]));

        expect(lineup).toEqual({ status: ScoreLineupStatus.Unreadable, tracks: [] });
    });

    it("reports an arrangement of a newer schema as unsupported", () => {
        const lineup = ScoreLineup.read(packedContent(99, [[1, surdo]]));

        expect(lineup).toEqual({ status: ScoreLineupStatus.Unsupported, tracks: [] });
    });

    it("reports content that is not a packed arrangement as unreadable", () => {
        const lineup = ScoreLineup.read("?v=1&t=Old%20Share%20Link");

        expect(lineup).toEqual({ status: ScoreLineupStatus.Unreadable, tracks: [] });
    });

    it("reports damaged JSON as unreadable", () => {
        const lineup = ScoreLineup.read("{\"v\":7,\"p\":[\"4");

        expect(lineup).toEqual({ status: ScoreLineupStatus.Unreadable, tracks: [] });
    });

    it("reports a track without an instrument as unreadable instead of a partial lineup", () => {
        const content = JSON.stringify({
            v: arrangementSnapshotVersion,
            p: ["4/4", 110, 1, "q"],
            k: [[1, surdo, []], [2, "", []]],
        });

        expect(ScoreLineup.read(content).status).toBe(ScoreLineupStatus.Unreadable);
    });

    it("reads an arrangement without tracks as an empty lineup", () => {
        const lineup = ScoreLineup.read(packedContent(arrangementSnapshotVersion, []));

        expect(lineup).toEqual({ status: ScoreLineupStatus.Ok, tracks: [] });
    });
});
