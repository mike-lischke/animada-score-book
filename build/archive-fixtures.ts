/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

/**
 * Writes the checked-in archive fixtures for the restore work through the same serializer the backend uses. Each run
 * produces the same bytes, so a regeneration only changes what the format itself changed.
 *
 * Usage: npx tsx build/archive-fixtures.ts
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { cwd } from "node:process";

import { builtInGroupIds, builtInInstrumentIds } from "../src/core/BuiltInIds.js";
import {
    Archive, type IArchiveExternalDependency, type IArchiveInput, type IArchiveSections,
} from "../src/server/archive/Archive.js";
import { backendVersion } from "../src/server/version.js";
import { PortableIds, type PortableId } from "../src/supplement/PortableIds.js";

const id = (value: number): PortableId => {
    const parsed = PortableIds.parsePortableId(String(value).padStart(16, "0"));
    if (parsed === undefined) {
        throw new Error(`Fixture ID ${value} is not a portable ID.`);
    }

    return parsed;
};

const bateriaGroupId = id(201);
const instrumentTagId = id(301);
const setListTagId = id(302);
const collectionTagId = id(303);
const sambaScoreId = id(401);
const rockScoreId = id(402);
const repertoireListId = id(501);

const packedScore = (scoreId: PortableId, extensionChunks: Record<string, unknown>): string => {
    return JSON.stringify({
        v: 8,
        p: ["4/4", 120, 8, "1/4"],
        k: [[1, builtInInstrumentIds.caixa, [[1, [4, 4], [[[1, 1], "open"]], [], false]]]],
        s: scoreId,
        c: extensionChunks,
    });
};

const scores: IArchiveSections["scores"] = [
    {
        id: sambaScoreId,
        name: "Samba de Enredo",
        content: packedScore(sambaScoreId, {
            measureWidths: { "1": 240 },
            repeatBars: { "1": { start: true } },
            rangeArticulations: [],
        }),
    },
    {
        id: rockScoreId,
        name: "Rock 'n' Roll",
        content: packedScore(rockScoreId, { repeatBars: { "1": { end: true } } }),
        notes: "Fixture score with a note.",
    },
];

const tags: IArchiveSections["tags"] = [
    {
        id: instrumentTagId,
        name: "Caixa",
        colorIndex: 0,
        instrumentId: builtInInstrumentIds.caixa,
        ownerGroupId: builtInGroupIds.admins,
    },
    { id: setListTagId, name: "Repertoire", colorIndex: 4, userOwned: true },
    { id: collectionTagId, name: "Groovy", colorIndex: 1 },
];

const scoreTags: IArchiveSections["scoreTags"] = [
    { scoreId: sambaScoreId, tagId: instrumentTagId },
    { scoreId: sambaScoreId, tagId: collectionTagId },
    { scoreId: rockScoreId, tagId: collectionTagId },
    { scoreId: rockScoreId, tagId: setListTagId },
];

const soundLibrary: IArchiveExternalDependency = {
    kind: "sound-library",
    detail: "The instrument samples are deployment assets and are not part of the archive.",
};

const installationSections: IArchiveSections = {
    groups: [{ id: bateriaGroupId, name: "Bateria", description: "Fixture group", colorIndex: 2 }],
    scores,
    instruments: [{
        id: builtInInstrumentIds.caixa,
        name: "Caixa",
        description: "Snare drum",
        imageUrl: "https://example.invalid/caixa.png",
        articulations: [{ id: "open", file: "Caixa_Open.mp3" }],
    }],
    tags,
    scoreTags,
    setLists: [{ id: repertoireListId, tagId: setListTagId }],
    setListEntries: [
        {
            id: id(601),
            setListId: repertoireListId,
            kind: "score",
            scoreId: sambaScoreId,
            position: 10,
            note: "Opener",
            icon: "Star",
        },
        {
            id: id(602),
            setListId: repertoireListId,
            kind: "element",
            position: 20,
            note: "Announcement",
            icon: "Microphone",
            durationSeconds: 60,
        },
        { id: id(603), setListId: repertoireListId, kind: "score", scoreId: rockScoreId, position: 30 },
    ],
    grants: [
        { entityType: "score", entityId: sambaScoreId, groupId: builtInGroupIds.world, writable: false },
        { entityType: "score", entityId: sambaScoreId, groupId: bateriaGroupId, writable: true },
        { entityType: "tag", entityId: instrumentTagId, groupId: builtInGroupIds.world, writable: false },
        { entityType: "setlist", entityId: repertoireListId, groupId: builtInGroupIds.world, writable: false },
    ],
};

/** The same scores with what a score transfer needs: the tags they carry, and no installation structure. */
const scoreTransferSections: IArchiveSections = {
    groups: [],
    scores,
    instruments: [],
    tags,
    scoreTags,
    setLists: [],
    setListEntries: [],
    grants: [],
};

const baseInput = (sections: IArchiveSections,
    externalDependencies: IArchiveExternalDependency[]): IArchiveInput => {
    return {
        createdAt: "2026-12-01T00:00:00.000Z",
        generator: { name: Archive.generatorName, version: backendVersion },
        sections,
        externalDependencies,
        problems: [],
    };
};

const fixtures: Array<{ file: string; input: IArchiveInput; }> = [
    {
        file: "installation-v1.json",
        input: baseInput(installationSections, [
            {
                kind: "instrument-image-url",
                objectId: builtInInstrumentIds.caixa,
                detail: "https://example.invalid/caixa.png",
            },
            soundLibrary,
        ]),
    },
    { file: "scores-v1.json", input: baseInput(scoreTransferSections, [soundLibrary]) },
];

const targetFolder = resolve(cwd(), "tests", "fixtures", "archives");

mkdirSync(targetFolder, { recursive: true });

for (const fixture of fixtures) {
    const document = Archive.build(fixture.input);
    const text = Archive.serialize(document);

    writeFileSync(resolve(targetFolder, fixture.file), text, "utf-8");
    console.log(`Wrote ${fixture.file} (${text.length} characters).`);
}
