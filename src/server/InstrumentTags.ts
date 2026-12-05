/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { IDatabaseAdapter } from "./database.js";
import { PortableIds, type PortableId } from "../supplement/PortableIds.js";

/**
 * The instrument tags of a score are derived from the instruments its tracks use, so the owner of a score never
 * assigns them by hand. The backend derives them on every save and is the authority the catalogue shows.
 */
export class InstrumentTags {
    /**
     * Reads the instrument IDs of a packed arrangement.
     *
     * @param content The stored score content.
     *
     * @returns The distinct instrument IDs, or an empty list when the content is not a packed arrangement.
     */
    public static readInstrumentIds(content: string): PortableId[] {
        let parsed: unknown;

        try {
            parsed = JSON.parse(content);
        } catch {
            return [];
        }

        if (typeof parsed !== "object" || parsed === null) {
            return [];
        }

        const tracks = (parsed as { k?: unknown; }).k;
        if (!Array.isArray(tracks)) {
            return [];
        }

        const instrumentIds = new Set<PortableId>();
        for (const track of tracks) {
            if (!Array.isArray(track)) {
                continue;
            }

            const instrumentId: unknown = track[1];
            if (PortableIds.isPortableId(instrumentId)) {
                instrumentIds.add(instrumentId);
            }
        }

        return Array.from(instrumentIds);
    }

    /**
     * Brings the instrument tags of a score in line with its content: missing ones are assigned, tags of instruments
     * the score no longer uses are removed.
     *
     * @param adapter The database adapter to work with.
     * @param scoreId The score to sync.
     * @param content The content the score was just saved with.
     */
    public static async sync(adapter: IDatabaseAdapter, scoreId: PortableId, content: string): Promise<void> {
        const instrumentTags = await adapter.query<{ id: PortableId; instrumentId: PortableId; }>(
            "SELECT id, instrument_id AS instrumentId FROM tags WHERE instrument_id IS NOT NULL",
        );

        const tagIdPerInstrument = new Map<PortableId, PortableId>();
        for (const tag of instrumentTags) {
            tagIdPerInstrument.set(tag.instrumentId, tag.id);
        }

        const assigned = await adapter.query<{ tagId: PortableId; }>(
            "SELECT st.tag_id AS tagId FROM score_tags st JOIN tags t ON t.id = st.tag_id " +
            "WHERE st.score_id = ? AND t.instrument_id IS NOT NULL",
            [scoreId],
        );

        const instrumentTagIds = new Set(tagIdPerInstrument.values());
        const current = new Set(assigned.map((row) => {
            return row.tagId;
        }).filter((tagId) => {
            return instrumentTagIds.has(tagId);
        }));

        const desired = new Set<PortableId>();
        for (const instrumentId of InstrumentTags.readInstrumentIds(content)) {
            const tagId = tagIdPerInstrument.get(instrumentId);

            if (tagId !== undefined) {
                desired.add(tagId);
            }
        }

        for (const tagId of current) {
            if (!desired.has(tagId)) {
                await adapter.execute("DELETE FROM score_tags WHERE score_id = ? AND tag_id = ?", [scoreId, tagId]);
            }
        }

        for (const tagId of desired) {
            if (!current.has(tagId)) {
                await adapter.execute("INSERT IGNORE INTO score_tags (score_id, tag_id) VALUES (?, ?)",
                    [scoreId, tagId]);
            }
        }
    }

    /**
     * @param adapter The database adapter to query.
     * @param scoreId The score in question.
     * @param tagId An instrument tag.
     *
     * @returns Whether the score still uses the instrument the tag stands for.
     */
    public static async isInUse(adapter: IDatabaseAdapter, scoreId: PortableId,
        tagId: PortableId): Promise<boolean> {
        const rows = await adapter.query<{ content: string; }>(
            "SELECT content FROM scores WHERE id = ?", [scoreId],
        );

        if (rows.length === 0) {
            return false;
        }

        const tags = await adapter.query<{ instrumentId: PortableId | null; }>(
            "SELECT instrument_id AS instrumentId FROM tags WHERE id = ?", [tagId],
        );

        const instrumentId = tags[0]?.instrumentId ?? null;
        if (instrumentId === null) {
            return false;
        }

        return InstrumentTags.readInstrumentIds(rows[0].content).includes(instrumentId);
    }
}
