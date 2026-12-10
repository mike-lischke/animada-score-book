/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { builtInGroupIds } from "../../core/BuiltInIds.js";
import type { PortableId } from "../../supplement/PortableIds.js";
import { EntityType } from "../Auth.js";
import type { DbRead, DbRow, IDatabaseAdapter, IDbStatement } from "../database.js";
import { Archive, ArchiveSection, type IArchiveDocument } from "./Archive.js";
import { ApiErrorCode } from "../../core/types/api.js";
import { ArchiveFormatError } from "./ArchiveFormatError.js";
import {
    ArchiveOperation, ArchivePlan, grantKey, scoreTagKey, type IArchivePlan, type IArchivePlanObject,
} from "./ArchivePlan.js";
import { type IArchiveIssue, type IArchiveModel } from "./ArchiveValidation.js";

/** What happened to the objects of one section. */
export interface IArchiveApplySection {
    section: ArchiveSection;
    created: number;
    reused: number;
    mapped: number;
}

/** The outcome of an applied archive, without the content it carried. */
export interface IArchiveApplyReport {
    planDigest: string;
    ownerAccountId: PortableId;
    sections: IArchiveApplySection[];
    warnings: IArchiveIssue[];
}

/** The plan a caller confirmed has blocking conflicts. */
export class ArchivePlanBlockedError extends Error {
    public constructor(public readonly blockers: IArchiveIssue[]) {
        super("The restore plan has blocking conflicts.");
        this.name = "ArchivePlanBlockedError";
    }
}

/**
 * Serializes restores of every installation on the database server. The lock name is deliberately not scoped to a
 * database: two rare administrative restores that only share a server wait for each other instead of interleaving.
 */
const restoreLockName = "animada_score_book_archive_restore";

/** How long a restore waits for a running one to finish, in seconds. */
const restoreLockTimeout = 10;

/** The entity type grants on tags carry, as the plan reads it from the archive. */
const tagEntityType: string = EntityType.Tag;

/**
 * Applies a confirmed restore plan: recomputes the plan on the write transaction, refuses a target that changed since
 * the preview, and writes the missing objects in dependency order. Every statement runs on the one connection that
 * holds the transaction, so a failure leaves the database untouched.
 */
export class ArchiveApply {
    /**
     * @param adapter The target database.
     * @param ownerAccountId The administrator who applies the archive and owns what it creates.
     * @param document The verified archive.
     * @param planDigest The plan digest the caller confirmed.
     * @param selectionInput The requested selection, or undefined for everything.
     * @param mappingsInput The requested destination mappings.
     *
     * @returns What the apply created, reused and mapped.
     */
    public static async apply(adapter: IDatabaseAdapter, ownerAccountId: PortableId, document: IArchiveDocument,
        planDigest: string, selectionInput?: unknown, mappingsInput?: unknown): Promise<IArchiveApplyReport> {
        return adapter.withTransaction(async (transaction) => {
            const acquired = await transaction.query<{ acquired: number | null; }>(
                "SELECT GET_LOCK(?, ?) AS acquired", [restoreLockName, restoreLockTimeout],
            );

            if ((acquired[0]?.acquired ?? 0) !== 1) {
                throw new ArchiveFormatError(ApiErrorCode.ArchiveRestoreBusy,
                    "Another restore is running. Try again once it has finished.");
            }

            try {
                const read: DbRead = <R extends DbRow = DbRow>(sql: string, params?: unknown[]) => {
                    return transaction.query<R>(sql, params);
                };

                const derivation = await ArchivePlan.derive(read, true, ownerAccountId, document,
                    selectionInput, mappingsInput);

                if (derivation.plan.blockers.length > 0) {
                    throw new ArchivePlanBlockedError(derivation.plan.blockers);
                }

                if (derivation.plan.planDigest !== planDigest) {
                    throw new ArchiveFormatError(ApiErrorCode.ArchiveStalePlan,
                        "The destination changed since the preview. Review the new plan before applying it.");
                }

                for (const statement of ArchiveApply.statements(derivation.plan, derivation.model,
                    ownerAccountId)) {
                    await transaction.execute(statement.sql, statement.params);
                }

                return ArchiveApply.report(derivation.plan);
            } finally {
                await transaction.query("SELECT RELEASE_LOCK(?) AS released", [restoreLockName]);
            }
        });
    }

    private static statements(plan: IArchivePlan, model: IArchiveModel, ownerAccountId: PortableId): IDbStatement[] {
        const resolved = new Map<string, PortableId>();
        for (const object of plan.objects) {
            if (object.id !== undefined) {
                resolved.set(`${object.section}:${object.id}`, object.targetId ?? object.id);
            }
        }

        const resolve = (section: ArchiveSection, id: PortableId): PortableId => {
            return resolved.get(`${section}:${id}`) ?? id;
        };

        const creates = (section: ArchiveSection): IArchivePlanObject[] => {
            return plan.objects.filter((object) => {
                return object.section === section && object.operation === ArchiveOperation.Create;
            });
        };

        const statements: IDbStatement[] = [];

        for (const object of creates(ArchiveSection.Groups)) {
            const group = model.groups.get(object.id!)!;
            statements.push({
                sql: "INSERT INTO `groups` (id, name, description, color_index) VALUES (?, ?, ?, ?)",
                params: [group.id, group.name, group.description ?? null, group.colorIndex],
            });
        }

        for (const object of creates(ArchiveSection.Instruments)) {
            const instrument = model.instruments.get(object.id!)!;
            statements.push({
                sql: "INSERT INTO instruments (id, name, description, imageurl, articulations) "
                    + "VALUES (?, ?, ?, ?, ?)",
                params: [
                    instrument.id,
                    instrument.name,
                    instrument.description ?? null,
                    instrument.imageUrl ?? null,
                    Archive.canonicalJson(instrument.articulations),
                ],
            });
        }

        for (const object of creates(ArchiveSection.Tags)) {
            const tag = model.tags.get(object.id!)!;
            const ownerUserId = tag.userOwned === true ? ownerAccountId : null;
            const ownerGroupId = tag.ownerGroupId === undefined
                ? null
                : resolve(ArchiveSection.Groups, tag.ownerGroupId);

            statements.push({
                sql: "INSERT INTO tags (id, name, color_index, instrument_id, owner_user_id, owner_group_id, "
                    + "name_user_scope, name_group_scope) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                params: [
                    tag.id,
                    tag.name,
                    tag.colorIndex,
                    tag.instrumentId ?? null,
                    ownerUserId,
                    ownerGroupId,
                    ownerUserId ?? "",
                    ownerGroupId ?? "",
                ],
            });
        }

        for (const object of creates(ArchiveSection.Scores)) {
            const score = model.scores.get(object.id!)!;
            statements.push({
                sql: "INSERT INTO scores (id, name, content, notes) VALUES (?, ?, ?, ?)",
                params: [score.id, score.name, score.content, score.notes ?? null],
            });
            statements.push({
                sql: "INSERT INTO permissions (entity_type, entity_id, owner_id) VALUES (?, ?, ?)",
                params: [EntityType.Score, score.id, ownerAccountId],
            });
        }

        for (const object of creates(ArchiveSection.ScoreTags)) {
            const assignment = model.scoreTags.find((candidate) => {
                return scoreTagKey(candidate) === object.key;
            });

            if (assignment === undefined) {
                continue;
            }

            statements.push({
                sql: "INSERT INTO score_tags (score_id, tag_id) VALUES (?, ?)",
                params: [
                    resolve(ArchiveSection.Scores, assignment.scoreId),
                    resolve(ArchiveSection.Tags, assignment.tagId),
                ],
            });
        }

        for (const object of creates(ArchiveSection.SetLists)) {
            const list = model.setLists.get(object.id!)!;
            statements.push({
                sql: "INSERT INTO set_lists (id, tag_id) VALUES (?, ?)",
                params: [list.id, resolve(ArchiveSection.Tags, list.tagId)],
            });
            statements.push({
                sql: "INSERT INTO permissions (entity_type, entity_id, owner_id) VALUES (?, ?, ?)",
                params: [EntityType.SetList, list.id, ownerAccountId],
            });
        }

        for (const object of creates(ArchiveSection.SetListEntries)) {
            const entry = model.setListEntries.get(object.id!)!;
            statements.push({
                sql: "INSERT INTO set_list_entries (id, set_list_id, kind, score_id, position, note, icon, "
                    + "duration_seconds) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                params: [
                    entry.id,
                    entry.setListId,
                    entry.kind,
                    entry.scoreId === undefined ? null : resolve(ArchiveSection.Scores, entry.scoreId),
                    entry.position,
                    entry.note ?? null,
                    entry.icon ?? null,
                    entry.durationSeconds ?? null,
                ],
            });
        }

        for (const object of creates(ArchiveSection.Grants)) {
            const grant = model.grants.find((candidate) => {
                return grantKey(candidate) === object.key;
            });

            if (grant === undefined) {
                continue;
            }

            const groupId = resolve(ArchiveSection.Groups, grant.groupId);
            const entityId = grant.entityType === tagEntityType
                ? resolve(ArchiveSection.Tags, grant.entityId)
                : grant.entityId;

            statements.push({
                sql: "INSERT INTO entity_groups (entity_type, entity_id, group_id, writable) VALUES (?, ?, ?, ?)",
                params: [grant.entityType, entityId, groupId,
                    // The World group is always read-only, whatever the archive states.
                    groupId === builtInGroupIds.world ? 0 : (grant.writable ? 1 : 0)],
            });
        }

        return statements;
    }

    private static report(plan: IArchivePlan): IArchiveApplyReport {
        const sections = new Map<ArchiveSection, IArchiveApplySection>();

        for (const object of plan.objects) {
            const section = sections.get(object.section)
                ?? { section: object.section, created: 0, reused: 0, mapped: 0 };

            switch (object.operation) {
                case ArchiveOperation.Create: {
                    section.created += 1;

                    break;
                }

                case ArchiveOperation.Reuse: {
                    section.reused += 1;

                    break;
                }

                case ArchiveOperation.Map: {
                    section.mapped += 1;

                    break;
                }
            }

            sections.set(object.section, section);
        }

        return {
            planDigest: plan.planDigest,
            ownerAccountId: plan.ownerAccountId,
            sections: [...sections.values()],
            warnings: plan.warnings,
        };
    }
}
