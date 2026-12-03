/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { knownArrangementExtensionChunks } from "../../core/serialisation/snapshots.js";
import { builtInGroupIds } from "../../core/BuiltInIds.js";
import type { PortableId } from "../../supplement/PortableIds.js";
import type { DbRead, DbRow, IDatabaseAdapter } from "../database.js";
import { backendVersion } from "../version.js";
import {
    Archive, type IArchiveDocument, type IArchiveExternalDependency, type IArchiveProblem, type IArchiveSections,
} from "./Archive.js";

/** What an export needs beyond the database. */
export interface IArchiveExportOptions {
    createdAt?: Date;
}

interface IGroupRow extends DbRow {
    id: PortableId;
    name: string;
    description: string | null;
    colorIndex: number;
}

interface IScoreRow extends DbRow {
    id: PortableId;
    name: string;
    content: string;
    notes: string | null;
}

interface IInstrumentRow extends DbRow {
    id: PortableId;
    name: string;
    description: string | null;
    imageUrl: string | null;
    articulations: unknown;
}

interface ITagRow extends DbRow {
    id: PortableId;
    name: string;
    colorIndex: number;
    instrumentId: PortableId | null;
    ownerGroupId: PortableId | null;
    userOwned: number | boolean;
}

interface IScoreTagRow extends DbRow {
    scoreId: PortableId;
    tagId: PortableId;
}

interface ISetListRow extends DbRow {
    id: PortableId;
    tagId: PortableId;
}

interface ISetListEntryRow extends DbRow {
    id: PortableId;
    setListId: PortableId;
    kind: string;
    scoreId: PortableId | null;
    position: number;
    note: string | null;
    icon: string | null;
    durationSeconds: number | null;
}

interface IGrantRow extends DbRow {
    entityType: string;
    entityId: PortableId;
    groupId: PortableId;
    writable: number;
}

interface IRawRecords {
    groups: IGroupRow[];
    scores: IScoreRow[];
    instruments: IInstrumentRow[];
    tags: ITagRow[];
    scoreTags: IScoreTagRow[];
    setLists: ISetListRow[];
    setListEntries: ISetListEntryRow[];
    grants: IGrantRow[];
}

/**
 * Reads the restorable content of the installation and writes it as an archive. All database reads run on one
 * consistent snapshot. Accounts, memberships, ownership links and media are deliberately not read: the archive can
 * neither recreate an account nor make one administrator, and a restore hands the content to the importing
 * administrator.
 */
export class ArchiveExport {
    /**
     * @param adapter The database to read from.
     * @param options What the export needs beyond the database.
     *
     * @returns The archive document.
     */
    public static async create(adapter: IDatabaseAdapter,
        options: IArchiveExportOptions = {}): Promise<IArchiveDocument> {
        const raw = await adapter.withConsistentRead((read) => {
            return ArchiveExport.readRecords(read);
        });

        const problems: IArchiveProblem[] = [];
        ArchiveExport.collectScoreProblems(raw.scores, problems);

        return Archive.build({
            createdAt: (options.createdAt ?? new Date()).toISOString(),
            generator: { name: Archive.generatorName, version: backendVersion },
            sections: ArchiveExport.toSections(raw),
            externalDependencies: ArchiveExport.collectExternalDependencies(raw),
            problems,
        });
    }

    private static async readRecords(read: DbRead): Promise<IRawRecords> {
        const groups = await read<IGroupRow>(
            "SELECT id, name, description, color_index AS colorIndex FROM `groups` "
            + "WHERE id NOT IN (?, ?) ORDER BY id",
            [builtInGroupIds.admins, builtInGroupIds.world],
        );
        const scores = await read<IScoreRow>("SELECT id, name, content, notes FROM scores ORDER BY id");
        const instruments = await read<IInstrumentRow>(
            "SELECT id, name, description, imageurl AS imageUrl, articulations FROM instruments ORDER BY id",
        );
        const tags = await read<ITagRow>(
            "SELECT id, name, color_index AS colorIndex, instrument_id AS instrumentId, "
            + "owner_group_id AS ownerGroupId, (owner_user_id IS NOT NULL) AS userOwned FROM tags ORDER BY id",
        );
        const scoreTags = await read<IScoreTagRow>(
            "SELECT score_id AS scoreId, tag_id AS tagId FROM score_tags ORDER BY score_id",
        );
        const setLists = await read<ISetListRow>("SELECT id, tag_id AS tagId FROM set_lists ORDER BY id");
        const setListEntries = await read<ISetListEntryRow>(
            "SELECT id, set_list_id AS setListId, kind, score_id AS scoreId, position, note, icon, "
            + "duration_seconds AS durationSeconds FROM set_list_entries ORDER BY set_list_id, position",
        );
        const grants = await read<IGrantRow>(
            "SELECT entity_type AS entityType, entity_id AS entityId, group_id AS groupId, writable "
            + "FROM entity_groups ORDER BY entity_type",
        );

        return { groups, scores, instruments, tags, scoreTags, setLists, setListEntries, grants };
    }

    private static toSections(raw: IRawRecords): IArchiveSections {
        return {
            groups: raw.groups.map((row) => {
                return {
                    id: row.id, name: row.name, colorIndex: row.colorIndex,
                    description: row.description ?? undefined,
                };
            }),
            scores: raw.scores.map((row) => {
                return { id: row.id, name: row.name, content: row.content, notes: row.notes ?? undefined };
            }),
            instruments: raw.instruments.map((row) => {
                return {
                    id: row.id, name: row.name, articulations: readArticulations(row.articulations),
                    description: row.description ?? undefined, imageUrl: row.imageUrl ?? undefined,
                };
            }),
            tags: raw.tags.map((row) => {
                const userOwned = row.userOwned === true || row.userOwned === 1;

                return {
                    id: row.id, name: row.name, colorIndex: row.colorIndex,
                    instrumentId: row.instrumentId ?? undefined,
                    ownerGroupId: row.ownerGroupId ?? undefined,
                    userOwned: userOwned ? true : undefined,
                };
            }),
            scoreTags: raw.scoreTags,
            setLists: raw.setLists,
            setListEntries: raw.setListEntries.map((row) => {
                return {
                    id: row.id, setListId: row.setListId, kind: row.kind, position: row.position,
                    scoreId: row.scoreId ?? undefined, note: row.note ?? undefined, icon: row.icon ?? undefined,
                    durationSeconds: row.durationSeconds ?? undefined,
                };
            }),
            grants: raw.grants.map((row) => {
                return {
                    entityType: row.entityType, entityId: row.entityId, groupId: row.groupId,
                    writable: Boolean(row.writable),
                };
            }),
        };
    }

    private static collectExternalDependencies(raw: IRawRecords): IArchiveExternalDependency[] {
        const dependencies: IArchiveExternalDependency[] = [];

        for (const instrument of raw.instruments) {
            if (instrument.imageUrl !== null && instrument.imageUrl.length > 0) {
                dependencies.push({
                    kind: "instrument-image-url", objectId: instrument.id, detail: instrument.imageUrl,
                });
            }
        }

        // Instrument samples belong to the deployment, not to the installation's data.
        if (raw.scores.length > 0) {
            dependencies.push({
                kind: "sound-library",
                detail: "The instrument samples are deployment assets and are not part of the archive.",
            });
        }

        return dependencies;
    }

    private static collectScoreProblems(scores: IScoreRow[], problems: IArchiveProblem[]): void {
        for (const score of scores) {
            const unknown = ArchiveExport.unknownExtensionChunks(score.content);
            if (unknown.length > 0) {
                problems.push({
                    kind: "unsupported-extension",
                    objectId: score.id,
                    detail: `The score carries extension chunks this build does not understand: `
                        + `${unknown.join(", ")}. They are preserved verbatim.`,
                });
            }
        }
    }

    private static unknownExtensionChunks(content: string): string[] {
        let parsed: unknown;
        try {
            parsed = JSON.parse(content);
        } catch {
            // Legacy BananaDrum content is not JSON and carries no extension chunks.
            return [];
        }

        const packed = asRecord(parsed);
        const chunks = packed === undefined ? undefined : asRecord(packed.c);
        if (chunks === undefined) {
            return [];
        }

        return Object.keys(chunks).filter((name) => {
            return !knownArrangementExtensionChunks.has(name);
        });
    }
}

/**
 * @param value The `articulations` column of an instrument.
 *
 * @returns The parsed JSON; the raw value when the driver returned text that is not valid JSON.
 */
const readArticulations = (value: unknown): unknown => {
    if (typeof value !== "string") {
        return value;
    }

    try {
        return JSON.parse(value) as unknown;
    } catch {
        return value;
    }
};

const asRecord = (value: unknown): Record<string, unknown> | undefined => {
    return typeof value === "object" && value !== null && !Array.isArray(value)
        ? value as Record<string, unknown>
        : undefined;
};
