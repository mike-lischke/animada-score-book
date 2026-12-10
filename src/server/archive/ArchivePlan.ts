/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { builtInGroupIds, builtInInstrumentIds } from "../../core/BuiltInIds.js";
import { NameText } from "../../core/NameText.js";
import { PortableIds, type PortableId } from "../../supplement/PortableIds.js";
import type { DbRead, DbRow, IDatabaseAdapter } from "../database.js";
import {
    Archive, ArchiveSection, type IArchiveDocument, type IArchiveGrant, type IArchiveScoreTag,
} from "./Archive.js";
import { ApiErrorCode } from "../../core/types/api.js";
import { ArchiveFormatError } from "./ArchiveFormatError.js";
import { ArchiveValidation, type IArchiveIssue, type IArchiveModel } from "./ArchiveValidation.js";

/** What the planner will do with one archived object. */
export enum ArchiveOperation {
    /** The target does not hold the object yet. */
    Create,

    /** The target already holds an identical object. */
    Reuse,

    /** The object is bound to an existing target object by an explicit mapping. */
    Map,
}

/** One object of a selection or of a required dependency. */
export interface IArchiveSelectionItem {
    section: ArchiveSection;
    id: PortableId;
}

/** A selection by domain area, by individual object, or both. An empty selection means the whole archive. */
export interface IArchiveSelection {
    sections: ArchiveSection[];
    objects: IArchiveSelectionItem[];
}

/** An explicit binding of an archived group or tag to an object that already exists in the target. */
export interface IArchiveMapping {
    section: ArchiveSection;
    archiveId: PortableId;
    targetId: PortableId;
}

/** Why an object is part of the plan. */
export interface IArchiveRequirement {
    section: ArchiveSection;
    key: string;
}

/** One resolved operation of the plan. */
export interface IArchivePlanObject {
    section: ArchiveSection;

    /** The portable ID for objects, or a stable composite key for relationship rows. */
    key: string;
    id?: PortableId;
    operation: ArchiveOperation;
    targetId?: PortableId;
    requiredBy?: IArchiveRequirement;
}

/** A deployment object the archive refers to instead of carrying it. */
export interface IArchiveReservedBinding {
    kind: "group" | "instrument";
    id: PortableId;
    detail: string;
}

/** A validated, stable plan that a later apply step can confirm. */
export interface IArchivePlan {
    archiveDigest: string;
    planDigest: string;
    destinationDigest: string;
    ownerAccountId: PortableId;
    selection: IArchiveSelection;
    mappings: IArchiveMapping[];
    objects: IArchivePlanObject[];
    reserved: IArchiveReservedBinding[];
    blockers: IArchiveIssue[];
    warnings: IArchiveIssue[];
}

/** A destination group an explicit mapping may bind to. */
export interface IArchiveTargetGroup {
    id: PortableId;
    name: string;
    description?: string;
}

/** A destination tag an explicit mapping may bind to. */
export interface IArchiveTargetTag {
    id: PortableId;
    name: string;
    ownerUserId?: PortableId;
    ownerGroupId?: PortableId;
    instrumentId?: PortableId;
}

/** The destination objects a mapping can bind an archived group or tag to. */
export interface IArchiveTargets {
    groups: IArchiveTargetGroup[];
    tags: IArchiveTargetTag[];
}

/** A plan together with the archive records it was derived from, which the apply step writes. */
export interface IArchivePlanDerivation {
    plan: IArchivePlan;
    model: IArchiveModel;
}

interface ITargetGroupRow extends DbRow {
    id: PortableId;
    name: string;
    description: string | null;
    colorIndex: number;
}

interface ITargetScoreRow extends DbRow {
    id: PortableId;
    name: string;
    content: string;
    notes: string | null;
}

interface ITargetInstrumentRow extends DbRow {
    id: PortableId;
    name: string;
    description: string | null;
    imageUrl: string | null;
    articulations: unknown;
}

interface ITargetTagRow extends DbRow {
    id: PortableId;
    name: string;
    colorIndex: number;
    instrumentId: PortableId | null;
    ownerUserId: PortableId | null;
    ownerGroupId: PortableId | null;
}

interface ITargetScoreTagRow extends DbRow {
    scoreId: PortableId;
    tagId: PortableId;
}

interface ITargetSetListRow extends DbRow {
    id: PortableId;
    tagId: PortableId;
}

interface ITargetEntryRow extends DbRow {
    id: PortableId;
    setListId: PortableId;
    kind: string;
    scoreId: PortableId | null;
    position: number;
    note: string | null;
    icon: string | null;
    durationSeconds: number | null;
}

interface ITargetGrantRow extends DbRow {
    entityType: string;
    entityId: PortableId;
    groupId: PortableId;
    writable: number;
}

interface ITargetState {
    groups: Map<PortableId, ITargetGroupRow>;
    groupsByName: Map<string, ITargetGroupRow>;
    scores: Map<PortableId, ITargetScoreRow>;
    instruments: Map<PortableId, ITargetInstrumentRow>;
    tags: Map<PortableId, ITargetTagRow>;
    tagsByScopeName: Map<string, ITargetTagRow>;
    tagsByInstrument: Map<PortableId, ITargetTagRow>;
    scoreTags: Set<string>;
    setLists: Map<PortableId, ITargetSetListRow>;
    listsByTag: Map<PortableId, ITargetSetListRow>;
    entries: Map<PortableId, ITargetEntryRow>;
    entriesByList: Map<PortableId, ITargetEntryRow[]>;
    grants: Map<string, ITargetGrantRow>;
}

interface ITargetRead {
    state: ITargetState;
    digest: string;
}

interface IIncludedItem {
    section: ArchiveSection;
    key: string;
    id?: PortableId;
    requiredBy?: IArchiveRequirement;
}

interface IPlanSink {
    blockers: IArchiveIssue[];
    warnings: IArchiveIssue[];
}

const selectableSectionList: ArchiveSection[] = [
    ArchiveSection.Groups,
    ArchiveSection.Scores,
    ArchiveSection.Instruments,
    ArchiveSection.Tags,
    ArchiveSection.SetLists,
    ArchiveSection.SetListEntries,
];

const selectableSections: ReadonlySet<string> = new Set(selectableSectionList);

/**
 * Turns a verified archive into a read-only restore plan: resolves the requested selection and its dependency
 * closure, compares every object with the target installation and reports create, reuse and mapping operations,
 * blockers and warnings. No statement written here changes the database.
 */
export class ArchivePlan {
    /**
     * @param adapter The target database.
     * @param ownerAccountId The administrator who will own the imported content.
     * @param document The verified archive.
     * @param selectionInput The requested selection, or undefined for everything.
     * @param mappingsInput The requested destination mappings.
     *
     * @returns The plan, including blockers and warnings.
     */
    public static async preview(adapter: IDatabaseAdapter, ownerAccountId: PortableId,
        document: IArchiveDocument, selectionInput?: unknown,
        mappingsInput?: unknown): Promise<IArchivePlan> {
        const derivation = await adapter.withConsistentRead((read) => {
            return ArchivePlan.derive(read, false, ownerAccountId, document, selectionInput, mappingsInput);
        });

        return derivation.plan;
    }

    /**
     * Lists the destination objects an explicit mapping may bind to. The built-in groups are not offered, because a
     * mapping to them is refused.
     *
     * @param adapter The target database.
     *
     * @returns The groups and tags of the target installation.
     */
    public static async targets(adapter: IDatabaseAdapter): Promise<IArchiveTargets> {
        return adapter.withConsistentRead((read) => {
            return ArchivePlan.readTargets(read);
        });
    }

    /**
     * Derives a plan on a caller-supplied reader, so an apply step can compute and lock it inside its own
     * transaction.
     *
     * @param read The reads of the destination comparison.
     * @param locking Whether the compared destination rows must stay locked until the transaction ends.
     * @param ownerAccountId The administrator who will own the imported content.
     * @param document The verified archive.
     * @param selectionInput The requested selection, or undefined for everything.
     * @param mappingsInput The requested destination mappings.
     *
     * @returns The plan with the archive records it was derived from.
     */
    public static async derive(read: DbRead, locking: boolean, ownerAccountId: PortableId,
        document: IArchiveDocument, selectionInput?: unknown,
        mappingsInput?: unknown): Promise<IArchivePlanDerivation> {
        const validation = ArchiveValidation.validate(document);
        const sink: IPlanSink = { blockers: [...validation.blockers], warnings: [...validation.warnings] };

        // A backup written before tags carried an owner holds tags of the installation's shared vocabulary. The model
        // has no unowned tag, so they are restored as tags of the Admins group, exactly as the database migration
        // hands the stored rows over to it.
        for (const tag of validation.model.tags.values()) {
            if (tag.userOwned !== true && tag.ownerGroupId === undefined) {
                tag.ownerGroupId = builtInGroupIds.admins;
                warn(sink, "tag-owned-by-administrators",
                    "The archived tag belongs to no group; it is restored as a tag of the Admins group.",
                    ArchiveSection.Tags, tag.id);
            }
        }

        const selection = ArchivePlan.readSelection(validation.model, selectionInput, sink);
        const target = await ArchivePlan.readTarget(read, locking);
        const mappings = ArchivePlan.readMappings(validation.model, target.state, ownerAccountId,
            mappingsInput, sink);
        const mappingByArchiveId = new Map(mappings.map((mapping) => {
            return [mapping.archiveId, mapping];
        }));

        const included = ArchivePlan.collect(validation.model, selection, sink);
        for (const mapping of mappings) {
            if (!included.has(itemKey(mapping.section, mapping.archiveId))) {
                warn(sink, "unused-mapping", "A mapping binds an object that the selection does not include.",
                    mapping.section, mapping.archiveId);
            }
        }

        ArchivePlan.checkResolvedKeys(validation.model, target.state, included, mappingByArchiveId,
            ownerAccountId, sink);

        const operations = ArchivePlan.resolve(validation.model, target.state, ownerAccountId,
            included, mappingByArchiveId, sink);
        const reserved = ArchivePlan.collectReserved(validation.model, target.state, included, sink);

        const archiveDigest = Archive.sha256(Archive.canonicalJson(document));
        const objects = ArchivePlan.sortObjects(operations);
        const planDigest = Archive.sha256(Archive.canonicalJson({
            archiveDigest,
            ownerAccountId,
            selection,
            mappings,
            destinationDigest: target.digest,
            objects: objects.map((object) => {
                return {
                    section: object.section, key: object.key, operation: object.operation, targetId: object.targetId,
                };
            }),
            reserved,
        }));

        return {
            plan: {
                archiveDigest,
                planDigest,
                destinationDigest: target.digest,
                ownerAccountId,
                selection,
                mappings,
                objects,
                reserved,
                blockers: ArchivePlan.uniqueIssues(sink.blockers),
                warnings: ArchivePlan.uniqueIssues(sink.warnings),
            },
            model: validation.model,
        };
    }

    private static readSelection(model: IArchiveModel, value: unknown, sink: IPlanSink): IArchiveSelection {
        if (value === undefined) {
            return ArchivePlan.selectEverything(model);
        }

        const record = asRecord(value);
        if (record === undefined) {
            throw new ArchiveFormatError(ApiErrorCode.ArchiveInvalidSelection, "The selection is not an object.");
        }

        const selection: IArchiveSelection = { sections: [], objects: [] };

        if (record.sections !== undefined) {
            if (!Array.isArray(record.sections)) {
                throw new ArchiveFormatError(ApiErrorCode.ArchiveInvalidSelection,
                    "The selected sections are not a list.");
            }

            for (const section of record.sections) {
                if (!isSelectableSection(section)) {
                    throw new ArchiveFormatError(ApiErrorCode.ArchiveInvalidSelection,
                        "Relationship rows cannot be selected directly; select their objects instead.");
                }

                if (!selection.sections.includes(section)) {
                    selection.sections.push(section);
                }
            }
        }

        if (record.objects !== undefined) {
            if (!Array.isArray(record.objects)) {
                throw new ArchiveFormatError(ApiErrorCode.ArchiveInvalidSelection,
                    "The selected objects are not a list.");
            }

            for (const item of record.objects) {
                const entry = asRecord(item);
                const section = entry?.section;
                const id = entry?.id;
                if (!isSelectableSection(section) || !PortableIds.isPortableId(id)) {
                    throw new ArchiveFormatError(ApiErrorCode.ArchiveInvalidSelection,
                        "A selected object needs a selectable section and a portable ID.");
                }

                if (!modelHas(model, section, id)) {
                    blocker(sink, "unknown-selection", "The selection names an object the archive does not hold.",
                        section, id);

                    continue;
                }

                selection.objects.push({ section, id });
            }
        }

        if (selection.sections.length === 0 && selection.objects.length === 0) {
            return ArchivePlan.selectEverything(model);
        }

        return selection;
    }

    private static readMappings(model: IArchiveModel, target: ITargetState, ownerAccountId: PortableId,
        value: unknown, sink: IPlanSink): IArchiveMapping[] {
        if (value === undefined) {
            return [];
        }

        if (!Array.isArray(value)) {
            throw new ArchiveFormatError(ApiErrorCode.ArchiveInvalidMapping, "The mappings are not a list.");
        }

        const mappings: IArchiveMapping[] = [];
        const archiveIds = new Set<string>();
        const targetIds = new Set<string>();

        for (const item of value) {
            const record = asRecord(item);
            const section = record?.section;
            const archiveId = record?.archiveId;
            const targetId = record?.targetId;

            if ((section !== ArchiveSection.Groups && section !== ArchiveSection.Tags)
                || !PortableIds.isPortableId(archiveId) || !PortableIds.isPortableId(targetId)) {
                throw new ArchiveFormatError(ApiErrorCode.ArchiveInvalidMapping,
                    "A mapping binds an archived group or tag to an existing group or tag.");
            }

            if (!modelHas(model, section, archiveId)) {
                blocker(sink, "mapping-unknown-object", "A mapping names an object the archive does not hold.",
                    section, archiveId);

                continue;
            }

            if (!targetHas(target, section, targetId)) {
                blocker(sink, "mapping-unknown-target", "A mapping names an object the target does not hold.",
                    section, targetId);

                continue;
            }

            if (archiveIds.has(`${section}:${archiveId}`) || targetIds.has(`${section}:${targetId}`)) {
                blocker(sink, "mapping-duplicate", "Two mappings bind the same object or target.",
                    section, archiveId);

                continue;
            }

            archiveIds.add(`${section}:${archiveId}`);
            targetIds.add(`${section}:${targetId}`);
            mappings.push({ section, archiveId, targetId });
        }

        ArchivePlan.checkMappingScope(model, target, ownerAccountId, mappings, sink);

        return mappings;
    }

    private static checkMappingScope(model: IArchiveModel, target: ITargetState, ownerAccountId: PortableId,
        mappings: IArchiveMapping[], sink: IPlanSink): void {
        const groupMappings = new Map(mappings.filter((mapping) => {
            return mapping.section === ArchiveSection.Groups;
        }).map((mapping) => {
            return [mapping.archiveId, mapping.targetId];
        }));

        for (const mapping of mappings) {
            if (mapping.section === ArchiveSection.Groups && isReservedGroup(mapping.targetId)) {
                blocker(sink, "mapping-not-allowed",
                    "A group cannot be bound to a built-in group; the Admins and World groups stay with the target.",
                    ArchiveSection.Groups, mapping.archiveId);

                continue;
            }

            if (mapping.section !== ArchiveSection.Tags) {
                continue;
            }

            const tag = model.tags.get(mapping.archiveId);
            const targetTag = target.tags.get(mapping.targetId);
            if (tag === undefined || targetTag === undefined) {
                continue;
            }

            const targetGroupId = tag.ownerGroupId === undefined
                ? undefined
                : groupMappings.get(tag.ownerGroupId) ?? tag.ownerGroupId;
            const expectedUserId = tag.userOwned === true ? ownerAccountId : null;
            const expectedGroupId = tag.userOwned === true ? null : targetGroupId ?? null;
            const instrumentId = tag.instrumentId ?? null;

            if (targetTag.ownerUserId !== expectedUserId || targetTag.ownerGroupId !== expectedGroupId
                || (targetTag.instrumentId ?? null) !== instrumentId) {
                blocker(sink, "mapping-scope-mismatch",
                    "The target tag has a different owner scope or instrument than the archived tag.",
                    ArchiveSection.Tags, mapping.archiveId);
            }
        }
    }

    private static selectEverything(model: IArchiveModel): IArchiveSelection {
        return { sections: [...selectableSectionList], objects: [] };
    }

    private static checkResolvedKeys(model: IArchiveModel, target: ITargetState,
        included: Map<string, IIncludedItem>, mappingByArchiveId: Map<PortableId, IArchiveMapping>,
        ownerAccountId: PortableId, sink: IPlanSink): void {
        const resolveGroup = (id: PortableId): PortableId => {
            return mappingByArchiveId.get(id)?.targetId ?? id;
        };

        const resolveTag = ArchivePlan.tagResolver(model, target, ownerAccountId, mappingByArchiveId);

        const tagScopes = new Map<string, PortableId>();
        const listTags = new Map<PortableId, PortableId>();
        const assignments = new Map<string, PortableId>();
        const grants = new Map<string, PortableId>();

        for (const item of included.values()) {
            switch (item.section) {
                case ArchiveSection.Tags: {
                    const tag = model.tags.get(item.id!);
                    if (tag !== undefined) {
                        if (resolveTag(tag.id) === tag.id) {
                            const ownerUserId = tag.userOwned === true ? ownerAccountId : null;
                            const ownerGroupId = tag.ownerGroupId === undefined
                                ? null
                                : resolveGroup(tag.ownerGroupId);
                            const key = tagScopeKey(ownerUserId, ownerGroupId, tag.name);
                            if (tagScopes.has(key)) {
                                blocker(sink, "duplicate-key",
                                    "Two selected tags end up with the same name in the same target scope.",
                                    ArchiveSection.Tags, tag.id);
                            }

                            tagScopes.set(key, tag.id);
                        }
                    }

                    break;
                }

                case ArchiveSection.SetLists: {
                    const list = model.setLists.get(item.id!);
                    if (list !== undefined) {
                        const resolvedTag = resolveTag(list.tagId);
                        if (listTags.has(resolvedTag)) {
                            blocker(sink, "duplicate-key",
                                "Two selected set lists end up with the same defining tag.",
                                ArchiveSection.SetLists, list.id);
                        }

                        listTags.set(resolvedTag, list.id);
                    }

                    break;
                }

                case ArchiveSection.ScoreTags: {
                    const assignment = model.scoreTags.find((candidate) => {
                        return scoreTagKey(candidate) === item.key;
                    });

                    if (assignment !== undefined) {
                        const key = `${assignment.scoreId}:${resolveTag(assignment.tagId)}`;
                        if (assignments.has(key)) {
                            blocker(sink, "duplicate-key",
                                "Two selected assignments end up on the same score and tag.",
                                ArchiveSection.ScoreTags, assignment.scoreId);
                        }

                        assignments.set(key, assignment.scoreId);
                    }

                    break;
                }

                case ArchiveSection.Grants: {
                    const grant = model.grants.find((candidate) => {
                        return grantKey(candidate) === item.key;
                    });

                    if (grant !== undefined) {
                        const entityId = grant.entityType === "tag" ? resolveTag(grant.entityId) : grant.entityId;
                        const key = grantTargetKey(grant.entityType, entityId, resolveGroup(grant.groupId));
                        if (grants.has(key)) {
                            blocker(sink, "duplicate-key",
                                "Two selected grants end up on the same entity and group.",
                                ArchiveSection.Grants, grant.entityId);
                        }

                        grants.set(key, grant.entityId);
                    }

                    break;
                }

                default: {
                    break;
                }
            }
        }
    }

    private static collect(model: IArchiveModel, selection: IArchiveSelection,
        sink: IPlanSink): Map<string, IIncludedItem> {
        const included = new Map<string, IIncludedItem>();
        const queue: IIncludedItem[] = [];

        const add = (section: ArchiveSection, id: PortableId, requiredBy?: IArchiveRequirement): void => {
            const key = itemKey(section, id);
            if (included.has(key)) {
                return;
            }

            if (!modelHas(model, section, id)) {
                blocker(sink, "missing-dependency",
                    "A selected object requires an object the archive does not hold.", section, id);

                return;
            }

            const item: IIncludedItem = { section, key, id };
            if (requiredBy !== undefined) {
                item.requiredBy = requiredBy;
            }

            included.set(key, item);
            queue.push(item);
        };

        const addGrant = (grant: IArchiveGrant, requiredBy?: IArchiveRequirement): void => {
            const key = grantKey(grant);
            if (!included.has(key)) {
                const item: IIncludedItem = { section: ArchiveSection.Grants, key };
                if (requiredBy !== undefined) {
                    item.requiredBy = requiredBy;
                }

                included.set(key, item);
                queue.push(item);
            }
        };

        const addScoreTags = (scoreId: PortableId, requiredBy: IArchiveRequirement): void => {
            for (const assignment of model.scoreTags) {
                if (assignment.scoreId !== scoreId) {
                    continue;
                }

                const key = scoreTagKey(assignment);
                if (!included.has(key)) {
                    const item: IIncludedItem = { section: ArchiveSection.ScoreTags, key };
                    item.requiredBy = requiredBy;
                    included.set(key, item);
                    queue.push(item);
                }
            }
        };

        for (const section of selection.sections) {
            for (const item of itemsOfSection(model, section)) {
                add(section, item);
            }
        }

        for (const item of selection.objects) {
            add(item.section, item.id);
        }

        while (queue.length > 0) {
            const item = queue.shift()!;
            const requirement = { section: item.section, key: item.key };

            switch (item.section) {
                case ArchiveSection.Scores: {
                    addScoreTags(item.id!, requirement);
                    for (const instrumentId of model.instrumentIdsOfScore.get(item.id!) ?? []) {
                        if (model.instruments.has(instrumentId)) {
                            add(ArchiveSection.Instruments, instrumentId, requirement);
                        }
                    }

                    ArchivePlan.addGrants(model, item.id!, "score", requirement, addGrant);

                    break;
                }

                case ArchiveSection.Tags: {
                    const tag = model.tags.get(item.id!);
                    if (tag?.ownerGroupId !== undefined && model.groups.has(tag.ownerGroupId)) {
                        add(ArchiveSection.Groups, tag.ownerGroupId, requirement);
                    }

                    if (tag?.instrumentId !== undefined && model.instruments.has(tag.instrumentId)) {
                        add(ArchiveSection.Instruments, tag.instrumentId, requirement);
                    }

                    ArchivePlan.addGrants(model, item.id!, "tag", requirement, addGrant);

                    break;
                }

                case ArchiveSection.SetLists: {
                    const list = model.setLists.get(item.id!);
                    if (list !== undefined) {
                        add(ArchiveSection.Tags, list.tagId, requirement);
                    }

                    for (const entryId of model.entriesOfList.get(item.id!) ?? []) {
                        add(ArchiveSection.SetListEntries, entryId, requirement);
                    }

                    ArchivePlan.addGrants(model, item.id!, "setlist", requirement, addGrant);

                    break;
                }

                case ArchiveSection.SetListEntries: {
                    const entry = model.setListEntries.get(item.id!);
                    if (entry !== undefined) {
                        add(ArchiveSection.SetLists, entry.setListId, requirement);
                        if (entry.scoreId !== undefined) {
                            add(ArchiveSection.Scores, entry.scoreId, requirement);
                        }
                    }

                    break;
                }

                case ArchiveSection.ScoreTags: {
                    const assignment = model.scoreTags.find((candidate) => {
                        return scoreTagKey(candidate) === item.key;
                    });

                    if (assignment !== undefined) {
                        add(ArchiveSection.Scores, assignment.scoreId, requirement);
                        add(ArchiveSection.Tags, assignment.tagId, requirement);
                    }

                    break;
                }

                case ArchiveSection.Grants: {
                    const grant = model.grants.find((candidate) => {
                        return grantKey(candidate) === item.key;
                    });

                    if (grant !== undefined) {
                        ArchivePlan.addEntity(model, grant, requirement, add);
                        if (model.groups.has(grant.groupId)) {
                            add(ArchiveSection.Groups, grant.groupId, requirement);
                        }
                    }

                    break;
                }

                case ArchiveSection.Groups:
                case ArchiveSection.Instruments: {
                    break;
                }
            }
        }

        return included;
    }

    private static addGrants(model: IArchiveModel, id: PortableId, entityType: string,
        requiredBy: IArchiveRequirement,
        addGrant: (grant: IArchiveGrant, requiredBy?: IArchiveRequirement) => void): void {
        for (const grant of model.grantsOfEntity.get(`${entityType}:${id}`) ?? []) {
            addGrant(grant, requiredBy);
        }
    }

    private static addEntity(model: IArchiveModel, grant: IArchiveGrant, requiredBy: IArchiveRequirement,
        add: (section: ArchiveSection, id: PortableId, requiredBy?: IArchiveRequirement) => void): void {
        switch (grant.entityType) {
            case "score": {
                add(ArchiveSection.Scores, grant.entityId, requiredBy);

                break;
            }

            case "tag": {
                add(ArchiveSection.Tags, grant.entityId, requiredBy);

                break;
            }

            case "setlist": {
                add(ArchiveSection.SetLists, grant.entityId, requiredBy);

                break;
            }

            default: {
                break;
            }
        }
    }

    private static resolve(model: IArchiveModel, target: ITargetState, ownerAccountId: PortableId,
        included: Map<string, IIncludedItem>, mappingByArchiveId: Map<PortableId, IArchiveMapping>,
        sink: IPlanSink): IArchivePlanObject[] {
        const objects: IArchivePlanObject[] = [];
        const resolveGroup = (id: PortableId): PortableId => {
            return mappingByArchiveId.get(id)?.targetId ?? id;
        };

        const resolveTag = ArchivePlan.tagResolver(model, target, ownerAccountId, mappingByArchiveId);

        for (const item of included.values()) {
            switch (item.section) {
                case ArchiveSection.Groups: {
                    objects.push(ArchivePlan.resolveGroup(model, target, item, mappingByArchiveId, sink));

                    break;
                }

                case ArchiveSection.Instruments: {
                    objects.push(ArchivePlan.resolveInstrument(model, target, item, sink));

                    break;
                }

                case ArchiveSection.Tags: {
                    objects.push(ArchivePlan.resolveTag(model, target, ownerAccountId, item, resolveTag,
                        mappingByArchiveId, sink));

                    break;
                }

                case ArchiveSection.Scores: {
                    objects.push(ArchivePlan.resolveScore(model, target, item, sink));

                    break;
                }

                case ArchiveSection.SetLists: {
                    objects.push(ArchivePlan.resolveSetList(model, target, resolveTag, item, sink));

                    break;
                }

                case ArchiveSection.SetListEntries: {
                    objects.push(ArchivePlan.resolveEntry(model, target, item, sink));

                    break;
                }

                case ArchiveSection.ScoreTags: {
                    objects.push(ArchivePlan.resolveScoreTag(model, target, resolveTag, item, sink));

                    break;
                }

                case ArchiveSection.Grants: {
                    objects.push(ArchivePlan.resolveGrant(model, target, resolveGroup, resolveTag, item, sink));

                    break;
                }
            }
        }

        return objects;
    }

    private static resolveGroup(model: IArchiveModel, target: ITargetState, item: IIncludedItem,
        mappingByArchiveId: Map<PortableId, IArchiveMapping>, sink: IPlanSink): IArchivePlanObject {
        const group = model.groups.get(item.id!)!;
        const mapping = mappingByArchiveId.get(group.id);
        if (mapping !== undefined) {
            return planObject(ArchiveSection.Groups, group.id, ArchiveOperation.Map, mapping.targetId, item, group.id);
        }

        const existing = target.groups.get(group.id);
        if (existing !== undefined) {
            if (!sameGroup(existing, group)) {
                blocker(sink, "content-conflict", "A group with the same portable ID holds different content.",
                    ArchiveSection.Groups, group.id);
            }

            return planObject(ArchiveSection.Groups, group.id, ArchiveOperation.Reuse, undefined, item, group.id);
        }

        const nameMatch = target.groupsByName.get(NameText.fold(group.name));
        if (nameMatch !== undefined) {
            blocker(sink, "name-conflict",
                "A different group already uses this name; bind the archived group to it explicitly.",
                ArchiveSection.Groups, group.id);
        }

        return planObject(ArchiveSection.Groups, group.id, ArchiveOperation.Create, undefined, item, group.id);
    }

    private static resolveInstrument(model: IArchiveModel, target: ITargetState,
        item: IIncludedItem, sink: IPlanSink): IArchivePlanObject {
        const instrument = model.instruments.get(item.id!)!;
        const existing = target.instruments.get(instrument.id);
        if (existing !== undefined) {
            if (!sameInstrument(existing, instrument)) {
                blocker(sink, "content-conflict", "An instrument with the same portable ID holds different content.",
                    ArchiveSection.Instruments, instrument.id);
            }

            return planObject(ArchiveSection.Instruments, instrument.id, ArchiveOperation.Reuse, undefined, item,
                instrument.id);
        }

        return planObject(ArchiveSection.Instruments, instrument.id, ArchiveOperation.Create, undefined, item,
            instrument.id);
    }

    private static resolveTag(model: IArchiveModel, target: ITargetState, ownerAccountId: PortableId,
        item: IIncludedItem, resolveTag: (id: PortableId) => PortableId,
        mappingByArchiveId: Map<PortableId, IArchiveMapping>, sink: IPlanSink): IArchivePlanObject {
        const tag = model.tags.get(item.id!)!;
        const mapping = mappingByArchiveId.get(tag.id);
        if (mapping !== undefined) {
            return planObject(ArchiveSection.Tags, tag.id, ArchiveOperation.Map, mapping.targetId, item, tag.id);
        }

        const expectedUserId = tag.userOwned === true ? ownerAccountId : null;
        const expectedGroupId = tag.ownerGroupId === undefined
            ? null
            : (mappingByArchiveId.get(tag.ownerGroupId)?.targetId ?? tag.ownerGroupId);

        const existing = target.tags.get(tag.id);
        if (existing !== undefined) {
            if (!sameTag(existing, tag, expectedUserId, expectedGroupId)) {
                blocker(sink, "content-conflict", "A tag with the same portable ID holds different content.",
                    ArchiveSection.Tags, tag.id);
            }

            return planObject(ArchiveSection.Tags, tag.id, ArchiveOperation.Reuse, undefined, item, tag.id);
        }

        const boundId = resolveTag(tag.id);
        if (boundId !== tag.id) {
            // The database holds at most one tag per instrument, and every installation seeds its instrument tags.
            // Binding the archived tag to that one keeps the identity, as long as the scope matches.
            warn(sink, "instrument-tag-bound",
                "The target already holds the tag of this instrument; the archived tag is bound to it.",
                ArchiveSection.Tags, tag.id);

            return planObject(ArchiveSection.Tags, tag.id, ArchiveOperation.Map, boundId, item, tag.id);
        }

        if (tag.instrumentId !== undefined && target.tagsByInstrument.has(tag.instrumentId)) {
            blocker(sink, "instrument-conflict",
                "A tag in another scope already stands for this instrument; bind the archived tag explicitly.",
                ArchiveSection.Tags, tag.id);
        }

        const scopeKey = tagScopeKey(expectedUserId, expectedGroupId, tag.name);
        if (target.tagsByScopeName.has(scopeKey)) {
            blocker(sink, "name-conflict",
                "A different tag already uses this name in the same scope; bind the archived tag to it explicitly.",
                ArchiveSection.Tags, tag.id);
        }

        return planObject(ArchiveSection.Tags, tag.id, ArchiveOperation.Create, undefined, item, tag.id);
    }

    /**
     * @param model The archive records.
     * @param target The destination state.
     * @param ownerAccountId The administrator who imports the content.
     * @param mappingByArchiveId The explicit mappings of the plan.
     *
     * @returns The ID every reference to an archived tag has to use: the mapping target, the target tag that already
     * stands for the tag's instrument, or the archived ID itself.
     */
    private static tagResolver(model: IArchiveModel, target: ITargetState, ownerAccountId: PortableId,
        mappingByArchiveId: Map<PortableId, IArchiveMapping>): (id: PortableId) => PortableId {
        const resolveGroup = (id: PortableId): PortableId => {
            return mappingByArchiveId.get(id)?.targetId ?? id;
        };

        return (id: PortableId): PortableId => {
            const mapping = mappingByArchiveId.get(id);
            if (mapping !== undefined) {
                return mapping.targetId;
            }

            const tag = model.tags.get(id);
            if (tag?.instrumentId === undefined) {
                return id;
            }

            const instrumentTag = target.tagsByInstrument.get(tag.instrumentId);
            if (instrumentTag === undefined) {
                return id;
            }

            const expectedUserId = tag.userOwned === true ? ownerAccountId : null;
            const expectedGroupId = tag.ownerGroupId === undefined ? null : resolveGroup(tag.ownerGroupId);
            if (instrumentTag.ownerUserId !== expectedUserId || instrumentTag.ownerGroupId !== expectedGroupId) {
                return id;
            }

            return instrumentTag.id;
        };
    }

    private static resolveScore(model: IArchiveModel, target: ITargetState,
        item: IIncludedItem, sink: IPlanSink): IArchivePlanObject {
        const score = model.scores.get(item.id!)!;
        const existing = target.scores.get(score.id);
        if (existing !== undefined) {
            if (!sameScore(existing, score)) {
                blocker(sink, "content-conflict", "A score with the same portable ID holds different content.",
                    ArchiveSection.Scores, score.id);
            }

            return planObject(ArchiveSection.Scores, score.id, ArchiveOperation.Reuse, undefined, item, score.id);
        }

        return planObject(ArchiveSection.Scores, score.id, ArchiveOperation.Create, undefined, item, score.id);
    }

    private static resolveSetList(model: IArchiveModel, target: ITargetState,
        resolveTag: (id: PortableId) => PortableId, item: IIncludedItem, sink: IPlanSink): IArchivePlanObject {
        const list = model.setLists.get(item.id!)!;
        const targetTagId = resolveTag(list.tagId);
        const existing = target.setLists.get(list.id);

        if (existing !== undefined) {
            const entriesEqual = targetTagId === existing.tagId
                && ArchivePlan.sameEntries(model, target, list.id, existing.id);

            if (!entriesEqual) {
                blocker(sink, "list-content-conflict",
                    "The set list with the same portable ID holds a different order or different entries.",
                    ArchiveSection.SetLists, list.id);
            }

            return planObject(ArchiveSection.SetLists, list.id, ArchiveOperation.Reuse, undefined, item, list.id);
        }

        const tagMatch = target.listsByTag.get(targetTagId);
        if (tagMatch !== undefined) {
            blocker(sink, "list-conflict",
                "Another set list already defines this tag; merging running orders is not supported.",
                ArchiveSection.SetLists, list.id);
        }

        return planObject(ArchiveSection.SetLists, list.id, ArchiveOperation.Create, undefined, item, list.id);
    }

    private static resolveEntry(model: IArchiveModel, target: ITargetState,
        item: IIncludedItem, sink: IPlanSink): IArchivePlanObject {
        const entry = model.setListEntries.get(item.id!)!;
        const list = model.setLists.get(entry.setListId);
        const listExisting = list === undefined ? undefined : target.setLists.get(list.id);
        const existing = target.entries.get(entry.id);

        if (existing !== undefined) {
            const same = listExisting?.id === existing.setListId
                && existing.kind === entry.kind
                && existing.position === entry.position
                && (existing.scoreId ?? undefined) === entry.scoreId
                && (existing.note ?? undefined) === entry.note
                && (existing.icon ?? undefined) === entry.icon
                && (existing.durationSeconds ?? undefined) === entry.durationSeconds;

            if (!same) {
                blocker(sink, "entry-conflict", "A set-list entry with the same portable ID holds different content.",
                    ArchiveSection.SetListEntries, entry.id);
            }

            return planObject(ArchiveSection.SetListEntries, entry.id, ArchiveOperation.Reuse, undefined, item,
                entry.id);
        }

        if (listExisting !== undefined) {
            const collision = (target.entriesByList.get(listExisting.id) ?? []).some((candidate) => {
                return candidate.position === entry.position
                    || (entry.scoreId !== undefined && candidate.scoreId === entry.scoreId);
            });

            if (collision) {
                blocker(sink, "entry-conflict",
                    "The target list already holds an entry at this position or with this score.",
                    ArchiveSection.SetListEntries, entry.id);
            }
        }

        return planObject(ArchiveSection.SetListEntries, entry.id, ArchiveOperation.Create, undefined, item, entry.id);
    }

    private static resolveScoreTag(model: IArchiveModel, target: ITargetState,
        resolveTag: (id: PortableId) => PortableId, item: IIncludedItem, sink: IPlanSink): IArchivePlanObject {
        const assignment = model.scoreTags.find((candidate) => {
            return scoreTagKey(candidate) === item.key;
        });

        if (assignment === undefined) {
            blocker(sink, "missing-dependency", "The assignment is not part of the archive.",
                ArchiveSection.ScoreTags);

            return planObject(ArchiveSection.ScoreTags, item.key, ArchiveOperation.Create, undefined, item);
        }

        const targetKey = `${assignment.scoreId}:${resolveTag(assignment.tagId)}`;
        const operation = target.scoreTags.has(targetKey) ? ArchiveOperation.Reuse : ArchiveOperation.Create;

        return planObject(ArchiveSection.ScoreTags, item.key, operation, undefined, item);
    }

    private static resolveGrant(model: IArchiveModel, target: ITargetState,
        resolveGroup: (id: PortableId) => PortableId, resolveTag: (id: PortableId) => PortableId,
        item: IIncludedItem, sink: IPlanSink): IArchivePlanObject {
        const grant = model.grants.find((candidate) => {
            return grantKey(candidate) === item.key;
        });

        if (grant === undefined) {
            blocker(sink, "missing-dependency", "The grant is not part of the archive.", ArchiveSection.Grants);

            return planObject(ArchiveSection.Grants, item.key, ArchiveOperation.Create, undefined, item);
        }

        const entityId = grant.entityType === "tag" ? resolveTag(grant.entityId) : grant.entityId;
        const targetKey = grantTargetKey(grant.entityType, entityId, resolveGroup(grant.groupId));
        const existing = target.grants.get(targetKey);

        if (existing !== undefined) {
            if (Boolean(existing.writable) !== grant.writable) {
                blocker(sink, "grant-conflict", "The target grant states a different write permission.",
                    ArchiveSection.Grants, grant.entityId);
            }

            return planObject(ArchiveSection.Grants, item.key, ArchiveOperation.Reuse, undefined, item);
        }

        return planObject(ArchiveSection.Grants, item.key, ArchiveOperation.Create, undefined, item);
    }

    private static collectReserved(model: IArchiveModel, target: ITargetState,
        included: Map<string, IIncludedItem>, sink: IPlanSink): IArchiveReservedBinding[] {
        const bindings = new Map<string, IArchiveReservedBinding>();
        const addGroup = (id: PortableId): void => {
            if (!isReservedGroup(id)) {
                return;
            }

            const group = target.groups.get(id);
            if (group === undefined) {
                blocker(sink, "reserved-missing", "The target installation lacks a built-in group.",
                    ArchiveSection.Groups, id);

                return;
            }

            bindings.set(`group:${id}`, { kind: "group", id, detail: group.name });
        };

        const addInstrument = (id: PortableId): void => {
            if (!deploymentInstrumentIds.has(id)) {
                return;
            }

            bindings.set(`instrument:${id}`, {
                kind: "instrument", id, detail: "Deployment instrument from the application catalogue",
            });
        };

        for (const item of included.values()) {
            if (item.section === ArchiveSection.Tags) {
                const tag = model.tags.get(item.id!);
                if (tag?.ownerGroupId !== undefined) {
                    addGroup(tag.ownerGroupId);
                }

                if (tag?.instrumentId !== undefined) {
                    addInstrument(tag.instrumentId);
                }
            }

            if (item.section === ArchiveSection.Scores) {
                for (const instrumentId of model.instrumentIdsOfScore.get(item.id!) ?? []) {
                    addInstrument(instrumentId);
                }
            }

            if (item.section === ArchiveSection.Grants) {
                const grant = model.grants.find((candidate) => {
                    return grantKey(candidate) === item.key;
                });

                if (grant !== undefined) {
                    addGroup(grant.groupId);
                }
            }
        }

        return [...bindings.values()].sort((left, right) => {
            return compareStrings(`${left.kind}:${left.id}`, `${right.kind}:${right.id}`);
        });
    }

    private static sameEntries(model: IArchiveModel, target: ITargetState, archiveListId: PortableId,
        targetListId: PortableId): boolean {
        const archiveEntryIds = model.entriesOfList.get(archiveListId) ?? [];
        const targetEntries = target.entriesByList.get(targetListId) ?? [];

        if (archiveEntryIds.length !== targetEntries.length) {
            return false;
        }

        for (const entryId of archiveEntryIds) {
            const entry = model.setListEntries.get(entryId)!;
            const existing = target.entries.get(entryId);
            if (existing?.setListId !== targetListId
                || existing.kind !== entry.kind
                || existing.position !== entry.position
                || (existing.scoreId ?? undefined) !== entry.scoreId
                || (existing.note ?? undefined) !== entry.note
                || (existing.icon ?? undefined) !== entry.icon
                || (existing.durationSeconds ?? undefined) !== entry.durationSeconds) {
                return false;
            }
        }

        return true;
    }

    private static sortObjects(objects: IArchivePlanObject[]): IArchivePlanObject[] {
        const order = Archive.readSectionNames();

        return [...objects].sort((left, right) => {
            const sectionOrder = order.indexOf(left.section) - order.indexOf(right.section);

            return sectionOrder !== 0 ? sectionOrder : compareStrings(left.key, right.key);
        });
    }

    private static uniqueIssues(issues: IArchiveIssue[]): IArchiveIssue[] {
        const seen = new Set<string>();

        return issues.filter((issue) => {
            const key = `${issue.code}|${issue.section ?? ""}|${issue.objectId ?? ""}|${issue.message}`;
            if (seen.has(key)) {
                return false;
            }

            seen.add(key);

            return true;
        });
    }

    private static async readTargets(read: DbRead): Promise<IArchiveTargets> {
        const groups = await read<ITargetGroupRow>(
            "SELECT id, name, description, color_index AS colorIndex FROM `groups` ORDER BY name",
        );
        const tags = await read<ITargetTagRow>(
            "SELECT id, name, color_index AS colorIndex, instrument_id AS instrumentId, "
            + "owner_user_id AS ownerUserId, owner_group_id AS ownerGroupId FROM tags ORDER BY name",
        );

        return {
            groups: groups.filter((group) => {
                return !isReservedGroup(group.id);
            }).map((group) => {
                return { id: group.id, name: group.name, description: group.description ?? undefined };
            }),
            tags: tags.map((tag) => {
                return {
                    id: tag.id,
                    name: tag.name,
                    ownerUserId: tag.ownerUserId ?? undefined,
                    ownerGroupId: tag.ownerGroupId ?? undefined,
                    instrumentId: tag.instrumentId ?? undefined,
                };
            }),
        };
    }

    private static async readTarget(read: DbRead, locking: boolean): Promise<ITargetRead> {
        // A locking read sees the latest committed rows and holds them until the transaction ends, so a plan
        // computed for an apply cannot be invalidated by a concurrent writer.
        const lock = locking ? " FOR UPDATE" : "";
        const groups = await read<ITargetGroupRow>(
            "SELECT id, name, description, color_index AS colorIndex FROM `groups` ORDER BY id" + lock,
        );
        const scores = await read<ITargetScoreRow>(
            "SELECT id, name, content, notes FROM scores ORDER BY id" + lock,
        );
        const instruments = await read<ITargetInstrumentRow>(
            "SELECT id, name, description, imageurl AS imageUrl, articulations FROM instruments ORDER BY id" + lock,
        );
        const tags = await read<ITargetTagRow>(
            "SELECT id, name, color_index AS colorIndex, instrument_id AS instrumentId, "
            + "owner_user_id AS ownerUserId, owner_group_id AS ownerGroupId FROM tags ORDER BY id" + lock,
        );
        const scoreTags = await read<ITargetScoreTagRow>(
            "SELECT score_id AS scoreId, tag_id AS tagId FROM score_tags ORDER BY score_id, tag_id" + lock,
        );
        const setLists = await read<ITargetSetListRow>(
            "SELECT id, tag_id AS tagId FROM set_lists ORDER BY id" + lock,
        );
        const entries = await read<ITargetEntryRow>(
            "SELECT id, set_list_id AS setListId, kind, score_id AS scoreId, position, note, icon, "
            + "duration_seconds AS durationSeconds FROM set_list_entries ORDER BY id" + lock,
        );
        const grants = await read<ITargetGrantRow>(
            "SELECT entity_type AS entityType, entity_id AS entityId, group_id AS groupId, writable "
            + "FROM entity_groups ORDER BY entity_type, entity_id, group_id" + lock,
        );

        const state = targetState(groups, scores, instruments, tags, scoreTags, setLists, entries, grants);
        const digest = Archive.sha256(Archive.canonicalJson({
            groups, scores, instruments, tags, scoreTags, setLists, setListEntries: entries, grants,
        }));

        return { state, digest };
    }
}

const targetState = (groups: ITargetGroupRow[], scores: ITargetScoreRow[], instruments: ITargetInstrumentRow[],
    tags: ITargetTagRow[], scoreTags: ITargetScoreTagRow[], setLists: ITargetSetListRow[],
    entries: ITargetEntryRow[], grants: ITargetGrantRow[]): ITargetState => {
    const state: ITargetState = {
        groups: new Map(), groupsByName: new Map(),
        scores: new Map(),
        instruments: new Map(),
        tags: new Map(), tagsByScopeName: new Map(), tagsByInstrument: new Map(),
        scoreTags: new Set(),
        setLists: new Map(), listsByTag: new Map(),
        entries: new Map(), entriesByList: new Map(),
        grants: new Map(),
    };

    for (const group of groups) {
        state.groups.set(group.id, group);
        state.groupsByName.set(NameText.fold(group.name), group);
    }

    for (const score of scores) {
        state.scores.set(score.id, score);
    }

    for (const instrument of instruments) {
        state.instruments.set(instrument.id, instrument);
    }

    for (const tag of tags) {
        state.tags.set(tag.id, tag);
        state.tagsByScopeName.set(tagScopeKey(tag.ownerUserId, tag.ownerGroupId, tag.name), tag);
        if (tag.instrumentId !== null) {
            state.tagsByInstrument.set(tag.instrumentId, tag);
        }
    }

    for (const assignment of scoreTags) {
        state.scoreTags.add(`${assignment.scoreId}:${assignment.tagId}`);
    }

    for (const list of setLists) {
        state.setLists.set(list.id, list);
        state.listsByTag.set(list.tagId, list);
    }

    for (const entry of entries) {
        state.entries.set(entry.id, entry);
        const listEntries = state.entriesByList.get(entry.setListId) ?? [];
        listEntries.push(entry);
        state.entriesByList.set(entry.setListId, listEntries);
    }

    for (const grant of grants) {
        state.grants.set(grantTargetKey(grant.entityType, grant.entityId, grant.groupId), grant);
    }

    return state;
};

const deploymentInstrumentIds: ReadonlySet<string> = new Set(Object.values(builtInInstrumentIds));

const isReservedGroup = (id: PortableId): boolean => {
    return id === builtInGroupIds.admins || id === builtInGroupIds.world;
};

const isSelectableSection = (value: unknown): value is ArchiveSection => {
    return typeof value === "string" && selectableSections.has(value);
};

const modelHas = (model: IArchiveModel, section: ArchiveSection, id: PortableId): boolean => {
    switch (section) {
        case ArchiveSection.Groups: {
            return model.groups.has(id);
        }

        case ArchiveSection.Scores: {
            return model.scores.has(id);
        }

        case ArchiveSection.Instruments: {
            return model.instruments.has(id);
        }

        case ArchiveSection.Tags: {
            return model.tags.has(id);
        }

        case ArchiveSection.SetLists: {
            return model.setLists.has(id);
        }

        case ArchiveSection.SetListEntries: {
            return model.setListEntries.has(id);
        }

        default: {
            return false;
        }
    }
};

const targetHas = (target: ITargetState, section: ArchiveSection, id: PortableId): boolean => {
    switch (section) {
        case ArchiveSection.Groups: {
            return target.groups.has(id);
        }

        case ArchiveSection.Tags: {
            return target.tags.has(id);
        }

        default: {
            return false;
        }
    }
};

const itemsOfSection = (model: IArchiveModel, section: ArchiveSection): PortableId[] => {
    switch (section) {
        case ArchiveSection.Groups: {
            return [...model.groups.keys()];
        }

        case ArchiveSection.Scores: {
            return [...model.scores.keys()];
        }

        case ArchiveSection.Instruments: {
            return [...model.instruments.keys()];
        }

        case ArchiveSection.Tags: {
            return [...model.tags.keys()];
        }

        case ArchiveSection.SetLists: {
            return [...model.setLists.keys()];
        }

        case ArchiveSection.SetListEntries: {
            return [...model.setListEntries.keys()];
        }

        default: {
            return [];
        }
    }
};

const itemKey = (section: ArchiveSection, id: PortableId): string => {
    return `${section}:${id}`;
};

/**
 * @param assignment The tag assignment of a score.
 *
 * @returns The plan key of the relationship row, built from the archived IDs.
 */
export const scoreTagKey = (assignment: IArchiveScoreTag): string => {
    return `scoreTag:${assignment.scoreId}:${assignment.tagId}`;
};

/**
 * @param grant The grant of a group on an entity.
 *
 * @returns The plan key of the relationship row, built from the archived IDs.
 */
export const grantKey = (grant: IArchiveGrant): string => {
    return `grant:${grant.entityType}:${grant.entityId}:${grant.groupId}`;
};

const grantTargetKey = (entityType: string, entityId: PortableId, groupId: PortableId): string => {
    return `${entityType}:${entityId}:${groupId}`;
};

const tagScopeKey = (ownerUserId: PortableId | null, ownerGroupId: PortableId | null, name: string): string => {
    const scope = ownerUserId !== null
        ? `user:${ownerUserId}`
        : ownerGroupId !== null ? `group:${ownerGroupId}` : "global";

    return `${scope}|${NameText.fold(name)}`;
};

const planObject = (section: ArchiveSection, key: string, operation: ArchiveOperation,
    targetId: PortableId | undefined, item: IIncludedItem, id?: PortableId): IArchivePlanObject => {
    const object: IArchivePlanObject = { section, key, operation };

    if (id !== undefined) {
        object.id = id;
    }

    if (targetId !== undefined) {
        object.targetId = targetId;
    }

    if (item.requiredBy !== undefined) {
        object.requiredBy = item.requiredBy;
    }

    return object;
};

const sameGroup = (existing: ITargetGroupRow,
    group: { name: string; description?: string; colorIndex: number; }): boolean => {
    return NameText.equals(existing.name, group.name)
        && (existing.description ?? undefined) === group.description
        && existing.colorIndex === group.colorIndex;
};

const sameInstrument = (existing: ITargetInstrumentRow,
    instrument: { name: string; description?: string; imageUrl?: string; articulations: unknown; }): boolean => {
    return existing.name === instrument.name
        && (existing.description ?? undefined) === instrument.description
        && (existing.imageUrl ?? undefined) === instrument.imageUrl
        && Archive.canonicalJson(existing.articulations) === Archive.canonicalJson(instrument.articulations);
};

const sameTag = (existing: ITargetTagRow, tag: { name: string; colorIndex: number; instrumentId?: PortableId; },
    expectedUserId: PortableId | null, expectedGroupId: PortableId | null): boolean => {
    return NameText.equals(existing.name, tag.name)
        && existing.colorIndex === tag.colorIndex
        && (existing.instrumentId ?? undefined) === tag.instrumentId
        && existing.ownerUserId === expectedUserId
        && existing.ownerGroupId === expectedGroupId;
};

const sameScore = (existing: ITargetScoreRow, score: { name: string; content: string; notes?: string; }): boolean => {
    return NameText.equals(existing.name, score.name)
        && existing.content === score.content
        && (existing.notes ?? undefined) === score.notes;
};

const blocker = (sink: IPlanSink, code: string, message: string, section?: ArchiveSection,
    objectId?: PortableId): void => {
    sink.blockers.push({ code, message, section, objectId });
};

const warn = (sink: IPlanSink, code: string, message: string, section?: ArchiveSection,
    objectId?: PortableId): void => {
    sink.warnings.push({ code, message, section, objectId });
};

const compareStrings = (left: string, right: string): number => {
    return left < right ? -1 : left > right ? 1 : 0;
};

const asRecord = (value: unknown): Record<string, unknown> | undefined => {
    return typeof value === "object" && value !== null && !Array.isArray(value)
        ? value as Record<string, unknown>
        : undefined;
};
