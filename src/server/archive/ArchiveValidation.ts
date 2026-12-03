/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { builtInGroupIds, builtInInstrumentIds } from "../../core/BuiltInIds.js";
import { setListEntryNoteLimit } from "../../core/DatabaseTypes.js";
import { NameText } from "../../core/NameText.js";
import { isSetListIconKey } from "../../core/SetListIcons.js";
import { isReadableSnapshotVersion } from "../../core/serialisation/snapshots.js";
import { TagPalette } from "../../core/TagPalette.js";
import { PortableIds, type PortableId } from "../../supplement/PortableIds.js";
import { Auth } from "../Auth.js";
import { SetListEntryKind } from "../SetListEntries.js";
import { TagAccess } from "../TagAccess.js";
import {
    ArchiveSection, type IArchiveDocument, type IArchiveGrant, type IArchiveGroup, type IArchiveInstrument,
    type IArchiveScore, type IArchiveScoreTag, type IArchiveSetList, type IArchiveSetListEntry, type IArchiveTag,
} from "./Archive.js";

/** A reason an archive record cannot be restored as written. */
export interface IArchiveIssue {
    code: string;
    message: string;
    section?: ArchiveSection;
    objectId?: PortableId;
}

/** The records of a verified archive, indexed for selection and planning. */
export interface IArchiveModel {
    groups: Map<PortableId, IArchiveGroup>;
    scores: Map<PortableId, IArchiveScore>;
    instruments: Map<PortableId, IArchiveInstrument>;
    tags: Map<PortableId, IArchiveTag>;
    setLists: Map<PortableId, IArchiveSetList>;
    setListEntries: Map<PortableId, IArchiveSetListEntry>;
    scoreTags: IArchiveScoreTag[];
    grants: IArchiveGrant[];
    scoreTagsOfScore: Map<PortableId, PortableId[]>;
    scoreTagsOfTag: Map<PortableId, PortableId[]>;
    entriesOfList: Map<PortableId, PortableId[]>;
    listOfTag: Map<PortableId, PortableId>;
    grantsOfEntity: Map<string, IArchiveGrant[]>;
    instrumentIdsOfScore: Map<PortableId, PortableId[]>;
}

/** The outcome of validating an archive against its own schema and references. */
export interface IArchiveValidationResult {
    model: IArchiveModel;
    blockers: IArchiveIssue[];
    warnings: IArchiveIssue[];
}

interface IIssueSink {
    blockers: IArchiveIssue[];
    warnings: IArchiveIssue[];
}

const deploymentInstrumentIds: ReadonlySet<string> = new Set(Object.values(builtInInstrumentIds));
const reservedGroupIds: ReadonlySet<PortableId> = new Set([builtInGroupIds.admins, builtInGroupIds.world]);
const reservedGroupNames: readonly string[] = [Auth.adminGroupName, Auth.worldGroupName];

/**
 * Checks an archive against its own schema: field types and limits, portable IDs, duplicate records and keys, and
 * every reference between records. Destination conflicts are the planner's job; this step needs no database.
 */
export class ArchiveValidation {
    /**
     * @param document The archive to check.
     *
     * @returns The indexed records, with blocking and non-blocking findings.
     */
    public static validate(document: IArchiveDocument): IArchiveValidationResult {
        const sink: IIssueSink = { blockers: [], warnings: [] };
        const model = emptyModel();

        for (const raw of document.sections.groups as unknown[]) {
            ArchiveValidation.readGroup(raw, model, sink);
        }

        for (const raw of document.sections.instruments as unknown[]) {
            ArchiveValidation.readInstrument(raw, model, sink);
        }

        for (const raw of document.sections.scores as unknown[]) {
            ArchiveValidation.readScore(raw, model, sink);
        }

        for (const raw of document.sections.tags as unknown[]) {
            ArchiveValidation.readTag(raw, model, sink);
        }

        for (const raw of document.sections.setLists as unknown[]) {
            ArchiveValidation.readSetList(raw, model, sink);
        }

        for (const raw of document.sections.setListEntries as unknown[]) {
            ArchiveValidation.readSetListEntry(raw, model, sink);
        }

        for (const raw of document.sections.scoreTags as unknown[]) {
            ArchiveValidation.readScoreTag(raw, model, sink);
        }

        for (const raw of document.sections.grants as unknown[]) {
            ArchiveValidation.readGrant(raw, model, sink);
        }

        for (const problem of document.manifest.problems) {
            sink.warnings.push({ code: problem.kind, message: problem.detail, objectId: problem.objectId });
        }

        ArchiveValidation.checkReferences(model, sink);
        ArchiveValidation.checkUniqueNames(model, sink);

        return { model, blockers: sink.blockers, warnings: sink.warnings };
    }

    private static readGroup(raw: unknown, model: IArchiveModel, sink: IIssueSink): void {
        const record = asRecord(raw);
        if (record === undefined) {
            blocker(sink, "invalid-record", "A group record is not an object.", ArchiveSection.Groups);

            return;
        }

        const id = readId(record.id, ArchiveSection.Groups, sink);
        const name = readName(record.name, ArchiveSection.Groups, id, 255, sink);
        const description = readOptionalText(record.description, ArchiveSection.Groups, id, sink);
        const colorIndex = readColorIndex(record.colorIndex, ArchiveSection.Groups, id, sink);

        if (id === undefined || name === undefined || colorIndex === undefined) {
            return;
        }

        if ((id === builtInGroupIds.admins && NameText.equals(name, Auth.adminGroupName))
            || (id === builtInGroupIds.world && NameText.equals(name, Auth.worldGroupName))) {
            warning(sink, "reserved-object-ignored",
                `The archive contains the built-in ${name} group; the destination's group will be used instead.`,
                ArchiveSection.Groups, id);

            return;
        }

        if (reservedGroupIds.has(id) || reservedGroupNames.some((reserved) => {
            return NameText.equals(reserved, name);
        })) {
            blocker(sink, "reserved-object", "A group uses a reserved name or ID that does not match a built-in group.",
                ArchiveSection.Groups, id);

            return;
        }

        if (model.groups.has(id)) {
            blocker(sink, "duplicate-id", "The archive declares the group twice.", ArchiveSection.Groups, id);

            return;
        }

        const group: IArchiveGroup = { id, name, colorIndex };
        if (description !== undefined) {
            group.description = description;
        }

        model.groups.set(id, group);
    }

    private static readInstrument(raw: unknown, model: IArchiveModel, sink: IIssueSink): void {
        const record = asRecord(raw);
        if (record === undefined) {
            blocker(sink, "invalid-record", "An instrument record is not an object.", ArchiveSection.Instruments);

            return;
        }

        const id = readId(record.id, ArchiveSection.Instruments, sink);
        const name = readName(record.name, ArchiveSection.Instruments, id, 255, sink);
        const description = readOptionalText(record.description, ArchiveSection.Instruments, id, sink);
        const imageUrl = readOptionalText(record.imageUrl, ArchiveSection.Instruments, id, sink);
        const articulations = record.articulations;

        if (id === undefined || name === undefined || !Array.isArray(articulations)) {
            if (id !== undefined && name !== undefined) {
                blocker(sink, "invalid-field", "Instrument articulations must be a JSON array.",
                    ArchiveSection.Instruments, id);
            }

            return;
        }

        if (model.instruments.has(id)) {
            blocker(sink, "duplicate-id", "The archive declares the instrument twice.",
                ArchiveSection.Instruments, id);

            return;
        }

        const instrument: IArchiveInstrument = { id, name, articulations };
        if (description !== undefined) {
            instrument.description = description;
        }

        if (imageUrl !== undefined) {
            instrument.imageUrl = imageUrl;
        }

        model.instruments.set(id, instrument);
    }

    private static readScore(raw: unknown, model: IArchiveModel, sink: IIssueSink): void {
        const record = asRecord(raw);
        if (record === undefined) {
            blocker(sink, "invalid-record", "A score record is not an object.", ArchiveSection.Scores);

            return;
        }

        const id = readId(record.id, ArchiveSection.Scores, sink);
        const name = readName(record.name, ArchiveSection.Scores, id, 255, sink);
        const content = typeof record.content === "string" ? record.content : undefined;
        const notes = readOptionalText(record.notes, ArchiveSection.Scores, id, sink);

        if (id === undefined || name === undefined || content === undefined) {
            if (id !== undefined && name !== undefined) {
                blocker(sink, "invalid-field", "The score content is not a string.", ArchiveSection.Scores, id);
            }

            return;
        }

        if (model.scores.has(id)) {
            blocker(sink, "duplicate-id", "The archive declares the score twice.", ArchiveSection.Scores, id);

            return;
        }

        const score: IArchiveScore = { id, name, content };
        if (notes !== undefined) {
            score.notes = notes;
        }

        model.scores.set(id, score);
        ArchiveValidation.inspectScoreContent(score, model, sink);
    }

    private static inspectScoreContent(score: IArchiveScore, model: IArchiveModel, sink: IIssueSink): void {
        let parsed: unknown;
        try {
            parsed = JSON.parse(score.content);
        } catch {
            // Content from before the compact format is carried verbatim and has no chunks to check.
            return;
        }

        const packed = asRecord(parsed);
        if (packed === undefined) {
            warning(sink, "unreadable-content", "The score content is not a packed arrangement.",
                ArchiveSection.Scores, score.id);

            return;
        }

        if (typeof packed.v === "number" && !isReadableSnapshotVersion(packed.v)) {
            warning(sink, "unsupported-snapshot",
                `The score uses snapshot version ${packed.v}, which this build does not read.`,
                ArchiveSection.Scores, score.id);
        }

        if (packed.s !== undefined && packed.s !== score.id) {
            blocker(sink, "identity-mismatch",
                "The packed arrangement names a different score than the record that carries it.",
                ArchiveSection.Scores, score.id);
        }

        const chunks = asRecord(packed.c);
        if (chunks !== undefined) {
            const unknown = Object.keys(chunks).filter((name) => {
                return name !== "measureWidths" && name !== "repeatBars" && name !== "rangeArticulations";
            });

            if (unknown.length > 0) {
                warning(sink, "unsupported-extension",
                    `The score carries extension chunks this build does not understand: ${unknown.join(", ")}.`,
                    ArchiveSection.Scores, score.id);
            }
        }

        const tracks = packed.k;
        if (Array.isArray(tracks)) {
            const instrumentIds: PortableId[] = [];
            for (const track of tracks) {
                if (Array.isArray(track) && PortableIds.isPortableId(track[1])) {
                    instrumentIds.push(track[1]);
                }
            }

            if (instrumentIds.length > 0) {
                model.instrumentIdsOfScore.set(score.id, instrumentIds);
            }
        }
    }

    private static readTag(raw: unknown, model: IArchiveModel, sink: IIssueSink): void {
        const record = asRecord(raw);
        if (record === undefined) {
            blocker(sink, "invalid-record", "A tag record is not an object.", ArchiveSection.Tags);

            return;
        }

        const id = readId(record.id, ArchiveSection.Tags, sink);
        const name = readName(record.name, ArchiveSection.Tags, id, TagAccess.maxNameLength, sink);
        const colorIndex = readColorIndex(record.colorIndex, ArchiveSection.Tags, id, sink);
        const instrumentId = readOptionalId(record.instrumentId, ArchiveSection.Tags, id, sink);
        const ownerGroupId = readOptionalId(record.ownerGroupId, ArchiveSection.Tags, id, sink);
        const userOwned = readOptionalBoolean(record.userOwned, ArchiveSection.Tags, id, sink);

        if (id === undefined || name === undefined || colorIndex === undefined) {
            return;
        }

        if (userOwned === true && ownerGroupId !== undefined) {
            blocker(sink, "invalid-field", "A tag cannot be owned by a user and by a group at the same time.",
                ArchiveSection.Tags, id);

            return;
        }

        if (model.tags.has(id)) {
            blocker(sink, "duplicate-id", "The archive declares the tag twice.", ArchiveSection.Tags, id);

            return;
        }

        const tag: IArchiveTag = { id, name, colorIndex };
        if (instrumentId !== undefined) {
            tag.instrumentId = instrumentId;
        }

        if (ownerGroupId !== undefined) {
            tag.ownerGroupId = ownerGroupId;
        }

        if (userOwned === true) {
            tag.userOwned = true;
        }

        model.tags.set(id, tag);
    }

    private static readSetList(raw: unknown, model: IArchiveModel, sink: IIssueSink): void {
        const record = asRecord(raw);
        if (record === undefined) {
            blocker(sink, "invalid-record", "A set list record is not an object.", ArchiveSection.SetLists);

            return;
        }

        const id = readId(record.id, ArchiveSection.SetLists, sink);
        const tagId = readId(record.tagId, ArchiveSection.SetLists, sink, id);

        if (id === undefined || tagId === undefined) {
            return;
        }

        if (model.setLists.has(id)) {
            blocker(sink, "duplicate-id", "The archive declares the set list twice.", ArchiveSection.SetLists, id);

            return;
        }

        if (model.listOfTag.has(tagId)) {
            blocker(sink, "duplicate-key", "Two set lists name the same defining tag.", ArchiveSection.SetLists, id);

            return;
        }

        model.setLists.set(id, { id, tagId });
        model.listOfTag.set(tagId, id);
    }

    private static readSetListEntry(raw: unknown, model: IArchiveModel, sink: IIssueSink): void {
        const record = asRecord(raw);
        if (record === undefined) {
            blocker(sink, "invalid-record", "A set-list entry is not an object.", ArchiveSection.SetListEntries);

            return;
        }

        const id = readId(record.id, ArchiveSection.SetListEntries, sink);
        const setListId = readId(record.setListId, ArchiveSection.SetListEntries, sink, id);
        const kind = record.kind;
        const scoreId = readOptionalId(record.scoreId, ArchiveSection.SetListEntries, id, sink);
        const position = readInteger(record.position, 1, ArchiveSection.SetListEntries, id, sink);
        const note = readOptionalText(record.note, ArchiveSection.SetListEntries, id, sink, setListEntryNoteLimit);
        const icon = readOptionalIcon(record.icon, ArchiveSection.SetListEntries, id, sink);
        const durationSeconds = readOptionalInteger(record.durationSeconds, 0, ArchiveSection.SetListEntries, id, sink);

        if (id === undefined || setListId === undefined || position === undefined) {
            return;
        }

        if (kind !== SetListEntryKind.Score && kind !== SetListEntryKind.Element) {
            blocker(sink, "invalid-field", "The entry kind must be score or element.",
                ArchiveSection.SetListEntries, id);

            return;
        }

        if (kind === SetListEntryKind.Score && scoreId === undefined) {
            blocker(sink, "invalid-field", "A score entry needs a score.", ArchiveSection.SetListEntries, id);

            return;
        }

        if (kind === SetListEntryKind.Element && scoreId !== undefined) {
            blocker(sink, "invalid-field", "An element must not name a score.", ArchiveSection.SetListEntries, id);

            return;
        }

        if (model.setListEntries.has(id)) {
            blocker(sink, "duplicate-id", "The archive declares the entry twice.", ArchiveSection.SetListEntries, id);

            return;
        }

        const entry: IArchiveSetListEntry = { id, setListId, kind, position };
        if (scoreId !== undefined) {
            entry.scoreId = scoreId;
        }

        if (note !== undefined) {
            entry.note = note;
        }

        if (icon !== undefined) {
            entry.icon = icon;
        }

        if (durationSeconds !== undefined) {
            entry.durationSeconds = durationSeconds;
        }

        model.setListEntries.set(id, entry);
        const listEntries = model.entriesOfList.get(setListId) ?? [];
        listEntries.push(id);
        model.entriesOfList.set(setListId, listEntries);
    }

    private static readScoreTag(raw: unknown, model: IArchiveModel, sink: IIssueSink): void {
        const record = asRecord(raw);
        if (record === undefined) {
            blocker(sink, "invalid-record", "A tag assignment is not an object.", ArchiveSection.ScoreTags);

            return;
        }

        const scoreId = readId(record.scoreId, ArchiveSection.ScoreTags, sink);
        const tagId = readId(record.tagId, ArchiveSection.ScoreTags, sink);

        if (scoreId === undefined || tagId === undefined) {
            return;
        }

        const key = `${scoreId}:${tagId}`;
        if (model.scoreTags.some((assignment) => {
            return `${assignment.scoreId}:${assignment.tagId}` === key;
        })) {
            blocker(sink, "duplicate-key", "The archive assigns the same tag to the score twice.",
                ArchiveSection.ScoreTags, scoreId);

            return;
        }

        model.scoreTags.push({ scoreId, tagId });
        model.scoreTagsOfScore.set(scoreId, [...(model.scoreTagsOfScore.get(scoreId) ?? []), tagId]);
        model.scoreTagsOfTag.set(tagId, [...(model.scoreTagsOfTag.get(tagId) ?? []), scoreId]);
    }

    private static readGrant(raw: unknown, model: IArchiveModel, sink: IIssueSink): void {
        const record = asRecord(raw);
        if (record === undefined) {
            blocker(sink, "invalid-record", "A grant is not an object.", ArchiveSection.Grants);

            return;
        }

        const entityType = record.entityType;
        const entityId = readId(record.entityId, ArchiveSection.Grants, sink);
        const groupId = readId(record.groupId, ArchiveSection.Grants, sink);
        const writable = record.writable;

        if (typeof entityType !== "string" || !isGrantEntityType(entityType)) {
            blocker(sink, "invalid-field", "A grant names an unknown entity type.", ArchiveSection.Grants, entityId);

            return;
        }

        if (typeof writable !== "boolean") {
            blocker(sink, "invalid-field", "A grant states whether it is writable as a boolean.",
                ArchiveSection.Grants, entityId);

            return;
        }

        if (entityId === undefined || groupId === undefined) {
            return;
        }

        const key = `${entityType}:${entityId}:${groupId}`;
        if (model.grants.some((grant) => {
            return `${grant.entityType}:${grant.entityId}:${grant.groupId}` === key;
        })) {
            blocker(sink, "duplicate-key", "The archive declares the same grant twice.",
                ArchiveSection.Grants, entityId);

            return;
        }

        const grant: IArchiveGrant = { entityType, entityId, groupId, writable };
        model.grants.push(grant);
        const entityKey = `${entityType}:${entityId}`;
        model.grantsOfEntity.set(entityKey, [...(model.grantsOfEntity.get(entityKey) ?? []), grant]);
    }

    private static checkReferences(model: IArchiveModel, sink: IIssueSink): void {
        for (const tag of model.tags.values()) {
            if (tag.ownerGroupId !== undefined && !isKnownGroup(tag.ownerGroupId, model)) {
                blocker(sink, "unresolved-reference", "The tag names an unknown owner group.",
                    ArchiveSection.Tags, tag.id);
            }

            if (tag.instrumentId !== undefined && !isKnownInstrument(tag.instrumentId, model)) {
                blocker(sink, "unresolved-reference", "The tag names an unknown instrument.",
                    ArchiveSection.Tags, tag.id);
            }
        }

        for (const [scoreId, instrumentIds] of model.instrumentIdsOfScore) {
            for (const instrumentId of instrumentIds) {
                if (!isKnownInstrument(instrumentId, model)) {
                    blocker(sink, "unresolved-reference", "The score plays an unknown instrument.",
                        ArchiveSection.Scores, scoreId);
                }
            }
        }

        for (const assignment of model.scoreTags) {
            if (!model.scores.has(assignment.scoreId)) {
                blocker(sink, "unresolved-reference", "The assignment names an unknown score.",
                    ArchiveSection.ScoreTags, assignment.scoreId);
            }

            if (!model.tags.has(assignment.tagId)) {
                blocker(sink, "unresolved-reference", "The assignment names an unknown tag.",
                    ArchiveSection.ScoreTags, assignment.scoreId);
            }
        }

        for (const list of model.setLists.values()) {
            if (!model.tags.has(list.tagId)) {
                blocker(sink, "unresolved-reference", "The set list names an unknown defining tag.",
                    ArchiveSection.SetLists, list.id);
            }
        }

        for (const entry of model.setListEntries.values()) {
            if (!model.setLists.has(entry.setListId)) {
                blocker(sink, "unresolved-reference", "The entry names an unknown set list.",
                    ArchiveSection.SetListEntries, entry.id);
            }

            if (entry.scoreId !== undefined && !model.scores.has(entry.scoreId)) {
                blocker(sink, "unresolved-reference", "The entry names an unknown score.",
                    ArchiveSection.SetListEntries, entry.id);
            }
        }

        for (const grant of model.grants) {
            if (!hasEntity(grant.entityType, grant.entityId, model)) {
                blocker(sink, "unresolved-reference", "The grant names an unknown entity.",
                    ArchiveSection.Grants, grant.entityId);
            }

            if (!isKnownGroup(grant.groupId, model)) {
                blocker(sink, "unresolved-reference", "The grant names an unknown group.",
                    ArchiveSection.Grants, grant.entityId);
            }
        }

        ArchiveValidation.checkEntryKeys(model, sink);
    }

    private static checkEntryKeys(model: IArchiveModel, sink: IIssueSink): void {
        const byList = new Map<PortableId, IArchiveSetListEntry[]>();
        for (const entry of model.setListEntries.values()) {
            const entries = byList.get(entry.setListId) ?? [];
            entries.push(entry);
            byList.set(entry.setListId, entries);
        }

        for (const entries of byList.values()) {
            const positions = new Set<number>();
            const scores = new Set<string>();
            for (const entry of entries) {
                if (positions.has(entry.position)) {
                    blocker(sink, "duplicate-key", "Two entries of a set list share a position.",
                        ArchiveSection.SetListEntries, entry.id);
                }

                positions.add(entry.position);

                if (entry.scoreId !== undefined) {
                    if (scores.has(entry.scoreId)) {
                        blocker(sink, "duplicate-key", "A set list holds the same score more than once.",
                            ArchiveSection.SetListEntries, entry.id);
                    }

                    scores.add(entry.scoreId);
                }
            }
        }
    }

    private static checkUniqueNames(model: IArchiveModel, sink: IIssueSink): void {
        const groupNames = new Set<string>();
        for (const group of model.groups.values()) {
            const key = NameText.fold(group.name);
            if (groupNames.has(key)) {
                blocker(sink, "duplicate-key", "Two groups share a name.", ArchiveSection.Groups, group.id);
            }

            groupNames.add(key);
        }

        const tagScopes = new Set<string>();
        for (const tag of model.tags.values()) {
            const key = tagScopeKey(tag);
            if (tagScopes.has(key)) {
                blocker(sink, "duplicate-key",
                    "Two tags share a name in the same scope; user-owned tags all belong to the importing account.",
                    ArchiveSection.Tags, tag.id);
            }

            tagScopes.add(key);
        }
    }
}

const emptyModel = (): IArchiveModel => {
    return {
        groups: new Map(),
        scores: new Map(),
        instruments: new Map(),
        tags: new Map(),
        setLists: new Map(),
        setListEntries: new Map(),
        scoreTags: [],
        grants: [],
        scoreTagsOfScore: new Map(),
        scoreTagsOfTag: new Map(),
        entriesOfList: new Map(),
        listOfTag: new Map(),
        grantsOfEntity: new Map(),
        instrumentIdsOfScore: new Map(),
    };
};

/**
 * @param tag The archived tag whose target scope is keyed.
 *
 * @returns The scope and folded name that decide the unique name in the target.
 */
const tagScopeKey = (tag: IArchiveTag): string => {
    const scope = tag.userOwned === true
        ? "user"
        : tag.ownerGroupId === undefined ? "global" : `group:${tag.ownerGroupId}`;

    return `${scope}|${NameText.fold(tag.name)}`;
};

const isGrantEntityType = (value: string): boolean => {
    return value === "score" || value === "tag" || value === "setlist";
};

const isKnownGroup = (id: PortableId, model: IArchiveModel): boolean => {
    return reservedGroupIds.has(id) || model.groups.has(id);
};

const isKnownInstrument = (id: PortableId, model: IArchiveModel): boolean => {
    return deploymentInstrumentIds.has(id) || model.instruments.has(id);
};

const hasEntity = (entityType: string, entityId: PortableId, model: IArchiveModel): boolean => {
    switch (entityType) {
        case "score": {
            return model.scores.has(entityId);
        }

        case "tag": {
            return model.tags.has(entityId);
        }

        case "setlist": {
            return model.setLists.has(entityId);
        }

        default: {
            return false;
        }
    }
};

const blocker = (sink: IIssueSink, code: string, message: string, section?: ArchiveSection,
    objectId?: PortableId): void => {
    sink.blockers.push({ code, message, section, objectId });
};

const warning = (sink: IIssueSink, code: string, message: string, section?: ArchiveSection,
    objectId?: PortableId): void => {
    sink.warnings.push({ code, message, section, objectId });
};

const readId = (value: unknown, section: ArchiveSection, sink: IIssueSink,
    objectId?: PortableId): PortableId | undefined => {
    if (PortableIds.isPortableId(value)) {
        return value;
    }

    blocker(sink, "invalid-id", `A ${section} record holds an invalid portable ID.`, section, objectId);

    return undefined;
};

const readOptionalId = (value: unknown, section: ArchiveSection, objectId: PortableId | undefined,
    sink: IIssueSink): PortableId | undefined => {
    if (value === undefined) {
        return undefined;
    }

    return readId(value, section, sink, objectId);
};

const readName = (value: unknown, section: ArchiveSection, objectId: PortableId | undefined,
    maxLength: number, sink: IIssueSink): string | undefined => {
    if (typeof value !== "string") {
        blocker(sink, "invalid-field", `A ${section} record holds no readable name.`, section, objectId);

        return undefined;
    }

    const name = NameText.normalize(value);
    if (name.length === 0 || !NameText.isWellFormed(name) || NameText.codePointCount(name) > maxLength) {
        blocker(sink, "invalid-field", `A name is empty, malformed or longer than ${maxLength} characters.`,
            section, objectId);

        return undefined;
    }

    return name;
};

const readOptionalText = (value: unknown, section: ArchiveSection, objectId: PortableId | undefined,
    sink: IIssueSink, maxLength?: number): string | undefined => {
    if (value === undefined) {
        return undefined;
    }

    if (typeof value !== "string" || (maxLength !== undefined && NameText.codePointCount(value) > maxLength)) {
        blocker(sink, "invalid-field", "A text field is not a string or exceeds its length limit.", section, objectId);

        return undefined;
    }

    return value;
};

const readOptionalBoolean = (value: unknown, section: ArchiveSection, objectId: PortableId | undefined,
    sink: IIssueSink): boolean | undefined => {
    if (value === undefined) {
        return undefined;
    }

    if (typeof value !== "boolean") {
        blocker(sink, "invalid-field", "A flag is not a boolean.", section, objectId);

        return undefined;
    }

    return value;
};

const readColorIndex = (value: unknown, section: ArchiveSection, objectId: PortableId | undefined,
    sink: IIssueSink): number | undefined => {
    if (typeof value !== "number" || !TagPalette.isValidIndex(value)) {
        blocker(sink, "invalid-field", "A colour index is outside the tag palette.", section, objectId);

        return undefined;
    }

    return value;
};

const readInteger = (value: unknown, minimum: number, section: ArchiveSection, objectId: PortableId | undefined,
    sink: IIssueSink): number | undefined => {
    if (typeof value !== "number" || !Number.isInteger(value) || value < minimum) {
        blocker(sink, "invalid-field", `A number is not an integer of at least ${minimum}.`, section, objectId);

        return undefined;
    }

    return value;
};

const readOptionalInteger = (value: unknown, minimum: number, section: ArchiveSection,
    objectId: PortableId | undefined, sink: IIssueSink): number | undefined => {
    if (value === undefined) {
        return undefined;
    }

    return readInteger(value, minimum, section, objectId, sink);
};

const readOptionalIcon = (value: unknown, section: ArchiveSection, objectId: PortableId | undefined,
    sink: IIssueSink): string | undefined => {
    if (value === undefined) {
        return undefined;
    }

    if (!isSetListIconKey(value)) {
        blocker(sink, "invalid-field", "An entry names an unknown icon.", section, objectId);

        return undefined;
    }

    return value;
};

const asRecord = (value: unknown): Record<string, unknown> | undefined => {
    return typeof value === "object" && value !== null && !Array.isArray(value)
        ? value as Record<string, unknown>
        : undefined;
};
