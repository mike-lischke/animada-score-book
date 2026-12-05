/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { DbRow, IDatabaseAdapter, IDbStatement } from "./database.js";
import { PortableIds, type PortableId } from "../supplement/PortableIds.js";

/** What a row of a running order stands for. */
export enum SetListEntryKind {
    /** A score of the list. The row exists while the score carries the list's tag. */
    Score = "score",

    /** A pause or an announcement between two scores, which the running-order editor creates. */
    Element = "element",
}

/** One row of a running order, as the database holds it. */
export interface ISetListEntryRow extends DbRow {
    id: PortableId;

    /** What the row stands for. The column is a string; the enum is what the code compares with. */
    kind: SetListEntryKind;

    /** The score of a score row; absent on an element. */
    scoreId?: PortableId;

    position: number;

    /** The description of a score entry, or the text of an element. */
    note?: string;

    /** The icon the entry shows, as a key of the icon catalogue. */
    icon?: string;

    /** How long an element takes; absent on a score row. */
    durationSeconds?: number;
}

/** The columns every read of the running order needs, in the order the table holds them. */
const entryColumns = "id, kind, score_id AS scoreId, position, note, icon, duration_seconds AS durationSeconds";

/**
 * The running order of a set list: its score rows and the elements between them. The rows share one table, so one
 * position space orders both, and an entry is addressed by its own id - a score row by a score, an element by nothing
 * but itself.
 */
export class SetListEntries {
    /**
     * @param adapter The database adapter to query.
     * @param listId The list whose entries are wanted.
     *
     * @returns Every entry of the list in its stored order, elements and score rows alike.
     */
    public static async read(adapter: IDatabaseAdapter, listId: PortableId): Promise<ISetListEntryRow[]> {
        const rows = await adapter.query<ISetListEntryRow>(
            `SELECT ${entryColumns} FROM set_list_entries WHERE set_list_id = ? ORDER BY position, id`, [listId],
        );

        return rows.map((row) => {
            return {
                ...row,
                scoreId: row.scoreId ?? undefined,
                note: row.note ?? undefined,
                icon: row.icon ?? undefined,
                durationSeconds: row.durationSeconds ?? undefined,
            };
        });
    }

    /**
     * @param entries The entries of one list, in their stored order.
     *
     * @returns The ids of the score rows only, which is the stored membership.
     */
    public static scoreIdsOf(entries: readonly ISetListEntryRow[]): PortableId[] {
        return entries.filter((entry) => {
            return entry.kind === SetListEntryKind.Score && entry.scoreId !== undefined;
        }).map((entry) => {
            return entry.scoreId!;
        });
    }

    /**
     * Stores the order the caller composed. Only the positions change, so an entry keeps its id - an element keeps
     * its text, and a score row keeps the description it carries in this list.
     *
     * @param adapter The database adapter to write with.
     * @param listId The list whose order changes.
     * @param entryIds The complete order the list is to hold.
     */
    public static async storeOrder(adapter: IDatabaseAdapter, listId: PortableId,
        entryIds: readonly PortableId[]): Promise<void> {
        const statements: IDbStatement[] = entryIds.map((entryId, index) => {
            return {
                sql: "UPDATE set_list_entries SET position = ? WHERE id = ? AND set_list_id = ?",
                params: [index + 1, entryId, listId],
            };
        });

        await adapter.executeTransaction(statements);
    }

    /**
     * Puts an element into the order and moves every later entry one place back, so the element takes the place the
     * caller dropped it on.
     *
     * @param adapter The database adapter to write with.
     * @param listId The list to change.
     * @param beforeEntryId The entry the element is to precede; absent appends it to the end of the list.
     * @param note The text of the element.
     * @param icon The icon it shows, as a key of the icon catalogue.
     * @param durationSeconds How long it takes.
     *
     * @returns The id of the new element.
     */
    public static async insertElement(adapter: IDatabaseAdapter, listId: PortableId,
        beforeEntryId: PortableId | undefined, note: string | undefined, icon: string | undefined,
        durationSeconds: number | undefined): Promise<PortableId> {
        const position = beforeEntryId === undefined
            ? await SetListEntries.endPosition(adapter, listId)
            : await SetListEntries.positionOf(adapter, listId, beforeEntryId);

        if (position === undefined) {
            throw new Error("The entry the element is dropped on is not part of the list.");
        }

        const { id } = await PortableIds.withGeneratedIdRetry(async (entryId) => {
            const statements: IDbStatement[] = [
                {
                    sql: "UPDATE set_list_entries SET position = position + 1 "
                        + "WHERE set_list_id = ? AND position >= ?",
                    params: [listId, position],
                },
                {
                    sql: "INSERT INTO set_list_entries "
                        + "(id, set_list_id, kind, position, note, icon, duration_seconds) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?)",
                    params: [entryId, listId, SetListEntryKind.Element, position, note ?? null, icon ?? null,
                        durationSeconds ?? null],
                },
            ];
            await adapter.executeTransaction(statements);
        });

        const rows = await adapter.query<{ id: PortableId; }>(
            "SELECT id FROM set_list_entries WHERE set_list_id = ? AND kind = ? AND position = ?",
            [listId, SetListEntryKind.Element, position],
        );

        return rows[0]?.id ?? id;
    }

    /**
     * @param adapter The database adapter to write with.
     * @param listId The list that holds the element.
     * @param entryId The element to take out.
     *
     * @returns Whether an element with that id was part of the list. A score row is never removed here: membership is
     * the tag assignment.
     */
    public static async removeElement(adapter: IDatabaseAdapter, listId: PortableId,
        entryId: PortableId): Promise<boolean> {
        const result = await adapter.execute(
            "DELETE FROM set_list_entries WHERE id = ? AND set_list_id = ? AND kind = ?",
            [entryId, listId, SetListEntryKind.Element],
        );

        return result.affectedRows > 0;
    }

    /**
     * @param adapter The database adapter to query.
     * @param listId The list in question.
     *
     * @returns The position an entry appended to the list would take.
     */
    private static async endPosition(adapter: IDatabaseAdapter, listId: PortableId): Promise<number> {
        const rows = await adapter.query<{ position: number; }>(
            "SELECT COALESCE(MAX(position), 0) + 1 AS position FROM set_list_entries WHERE set_list_id = ?",
            [listId],
        );

        return rows[0]?.position ?? 1;
    }

    /**
     * @param adapter The database adapter to query.
     * @param listId The list that holds the entry.
     * @param entryId The entry whose place is wanted.
     *
     * @returns Its position, or undefined when the list holds no such entry.
     */
    private static async positionOf(adapter: IDatabaseAdapter, listId: PortableId,
        entryId: PortableId): Promise<number | undefined> {
        const rows = await adapter.query<{ position: number; }>(
            "SELECT position FROM set_list_entries WHERE id = ? AND set_list_id = ?", [entryId, listId],
        );

        return rows.length === 0 ? undefined : rows[0].position;
    }
}
