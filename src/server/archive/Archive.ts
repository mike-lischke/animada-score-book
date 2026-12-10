/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { createHash } from "node:crypto";

import { ApiErrorCode } from "../../core/types/api.js";
import { PortableIds, type PortableId } from "../../supplement/PortableIds.js";
import { ArchiveFormatError } from "./ArchiveFormatError.js";

/**
 * The domain areas an archive declares, one entry per area rather than one per SQL table.
 *
 * The format deliberately has no section for users, group memberships, group administration, account ownership,
 * instrument images or credentials. Those either cannot be restored safely (accounts) or belong to the deployment
 * (media files), so an archive cannot even express them.
 */
export enum ArchiveSection {
    Groups = "groups",
    Scores = "scores",
    Instruments = "instruments",
    Tags = "tags",
    ScoreTags = "scoreTags",
    SetLists = "setLists",
    SetListEntries = "setListEntries",
    Grants = "grants",
}

const archiveSectionValues: string[] = Object.values(ArchiveSection);

const documentKeys: ReadonlySet<string> = new Set([
    "format", "formatVersion", "createdAt", "generator", "manifest", "sections",
]);

const manifestKeys: ReadonlySet<string> = new Set(["sections", "externalDependencies", "problems"]);

/**
 * A group that carries an access scope. The built-in Admins and World groups are part of the target installation and
 * are not exported. The group's administrator and shared password are account credentials and stay out.
 */
export interface IArchiveGroup {
    id: PortableId;
    name: string;
    description?: string;
    colorIndex: number;
}

/** A score with its packed arrangement content, carried verbatim. */
export interface IArchiveScore {
    id: PortableId;
    name: string;
    content: string;
    notes?: string;
}

/** An instrument and its articulations. */
export interface IArchiveInstrument {
    id: PortableId;
    name: string;
    description?: string;
    imageUrl?: string;
    articulations: unknown;
}

/**
 * A tag with its scope. A tag that was owned by a user is marked `userOwned`, so a restore can hand it to the
 * importing administrator; the original account is never part of the archive.
 */
export interface IArchiveTag {
    id: PortableId;
    name: string;
    colorIndex: number;
    instrumentId?: PortableId;
    ownerGroupId?: PortableId;

    /** True when the tag belonged to a user account, which is not restorable. */
    userOwned?: boolean;
}

/** The assignment of a tag to a score. */
export interface IArchiveScoreTag {
    scoreId: PortableId;
    tagId: PortableId;
}

/** A set list. Its defining tag carries the name and the owner scope. */
export interface IArchiveSetList {
    id: PortableId;
    tagId: PortableId;
}

/** One place in a set list's running order, including an element between scores. */
export interface IArchiveSetListEntry {
    id: PortableId;
    setListId: PortableId;
    kind: string;
    scoreId?: PortableId;
    position: number;
    note?: string;
    icon?: string;
    durationSeconds?: number;
}

/** A group's read-only or writable grant on a polymorphic entity. Grants reference groups, never accounts. */
export interface IArchiveGrant {
    entityType: string;
    entityId: PortableId;
    groupId: PortableId;
    writable: boolean;
}

/** The domain records of an archive, grouped by area. */
export interface IArchiveSections {
    groups: IArchiveGroup[];
    scores: IArchiveScore[];
    instruments: IArchiveInstrument[];
    tags: IArchiveTag[];
    scoreTags: IArchiveScoreTag[];
    setLists: IArchiveSetList[];
    setListEntries: IArchiveSetListEntry[];
    grants: IArchiveGrant[];
}

/** What the manifest states about one section. */
export interface IArchiveSectionInfo {
    name: ArchiveSection;
    count: number;
    sha256: string;
}

/** An asset the archive needs but does not carry, such as the deployment's instrument samples. */
export interface IArchiveExternalDependency {
    kind: string;
    objectId?: PortableId;
    detail: string;
}

/** Something the writer could not fully represent, reported instead of silently dropped. */
export interface IArchiveProblem {
    kind: string;
    objectId?: PortableId;
    detail: string;
}

/** The manifest: declared sections, counts, checksums and everything a reader checks first. */
export interface IArchiveManifest {
    sections: IArchiveSectionInfo[];
    externalDependencies: IArchiveExternalDependency[];
    problems: IArchiveProblem[];
}

/** Everything a writer hands to the format to produce an archive document. */
export interface IArchiveInput {
    createdAt: string;
    generator: { name: string; version: string; };
    sections: IArchiveSections;
    externalDependencies: IArchiveExternalDependency[];
    problems: IArchiveProblem[];
}

/** A complete, versioned archive. */
export interface IArchiveDocument {
    format: string;
    formatVersion: number;
    createdAt: string;
    generator: { name: string; version: string; };
    manifest: IArchiveManifest;
    sections: IArchiveSections;
}

const generatorName = "Animada Score Book";

/**
 * Defines, writes and reads the application archive: a JSON document with the content of an installation and the
 * relationships between its objects, covered by a manifest with checksums. See docs/planning/archive-format.md.
 */
export class Archive {
    /** The name that marks an Animada Score Book archive. */
    public static readonly format = "animada-score-book-archive";

    /** The version of the format this build writes. */
    public static readonly formatVersion = 1;

    /** The format versions this build reads. */
    public static readonly readableFormatVersions: ReadonlySet<number> = new Set([1]);

    /** The name of the application that writes the generator field. */
    public static readonly generatorName = generatorName;

    /** The largest archive document, in bytes. */
    public static readonly maxArchiveBytes = 256 * 1024 * 1024;

    /** The most records one section may carry. */
    public static readonly maxSectionRecords = 500_000;

    /**
     * @param input The records and metadata to write.
     *
     * @returns The archive document.
     */
    public static build(input: IArchiveInput): IArchiveDocument {
        const sections = Archive.sortSections(input.sections);
        if (Number.isNaN(Date.parse(input.createdAt))) {
            throw new ArchiveFormatError(ApiErrorCode.ArchiveInvalidManifest, "The archive has no valid timestamp.");
        }

        const sectionInfos = Archive.readSectionNames().map((name) => {
            const records = sections[name] as unknown[];
            Archive.assertSectionSize(name, records.length);

            return { name, count: records.length, sha256: Archive.sha256(Archive.canonicalJson(records)) };
        });

        const document: IArchiveDocument = {
            format: Archive.format,
            formatVersion: Archive.formatVersion,
            createdAt: input.createdAt,
            generator: input.generator,
            manifest: {
                sections: sectionInfos,
                externalDependencies: [...input.externalDependencies].sort(compareDependency),
                problems: [...input.problems].sort(compareDependency),
            },
            sections,
        };

        Archive.assertDocumentSize(Archive.toWire(document));

        return document;
    }

    /**
     * @param document The archive to write as text.
     *
     * @returns The indented JSON representation, for files and fixtures.
     */
    public static serialize(document: IArchiveDocument): string {
        const text = `${JSON.stringify(document, undefined, 2)}\n`;
        Archive.assertDocumentSize(text);

        return text;
    }

    /**
     * @param document The archive to write for transport.
     *
     * @returns The compact JSON representation.
     */
    public static toWire(document: IArchiveDocument): string {
        const text = JSON.stringify(document);
        Archive.assertDocumentSize(text);

        return text;
    }

    /**
     * Reads an archive and verifies its envelope, manifest and checksums. An archive that mentions accounts,
     * memberships, media or credentials is rejected outright: the format cannot express them.
     *
     * @param text The archive text.
     *
     * @returns The verified archive.
     */
    public static parse(text: string): IArchiveDocument {
        Archive.assertDocumentSize(text);

        let value: unknown;
        try {
            value = JSON.parse(text);
        } catch {
            throw new ArchiveFormatError(ApiErrorCode.ArchiveInvalidJson, "The archive is not valid JSON.");
        }

        return Archive.read(value);
    }

    /**
     * Reads an already parsed archive and verifies its envelope, manifest and checksums. An archive that mentions
     * accounts, memberships, media or credentials is rejected outright: the format cannot express them.
     *
     * @param value The parsed archive document.
     *
     * @returns The verified archive.
     */
    public static read(value: unknown): IArchiveDocument {
        const document = asRecord(value);
        if (document === undefined) {
            throw new ArchiveFormatError(ApiErrorCode.ArchiveInvalidManifest, "The archive is not a JSON object.");
        }

        Archive.assertOnlyKeys(document, documentKeys, "archive");
        if (document.format !== Archive.format) {
            throw new ArchiveFormatError(
                ApiErrorCode.ArchiveUnsupportedFormat, "The document is not an Animada Score Book archive.",
            );
        }

        const version = document.formatVersion;
        if (typeof version !== "number" || !Archive.readableFormatVersions.has(version)) {
            throw new ArchiveFormatError(
                ApiErrorCode.ArchiveUnsupportedVersion,
                `This build does not read archive format version ${String(version)}.`,
            );
        }

        const generator = Archive.readGenerator(document.generator);
        const createdAt = Archive.readCreatedAt(document.createdAt);
        const manifest = Archive.readManifest(document.manifest);
        const sections = Archive.readSections(document.sections, manifest.sections);

        return {
            format: Archive.format,
            formatVersion: version,
            createdAt,
            generator,
            manifest,
            sections,
        };
    }

    /**
     * @param value Any value made of JSON-compatible data.
     *
     * @returns Its JSON text with every object's keys sorted, so equal content always hashes the same.
     */
    public static canonicalJson(value: unknown): string {
        return JSON.stringify(Archive.sortKeys(value));
    }

    /**
     * @param value The text or bytes to hash.
     *
     * @returns The SHA-256 checksum as lowercase hexadecimal.
     */
    public static sha256(value: string | Buffer): string {
        return createHash("sha256").update(value).digest("hex");
    }

    /**
     * @returns The section names, in the order the manifest declares them.
     */
    public static readSectionNames(): ArchiveSection[] {
        return Object.values(ArchiveSection);
    }

    private static sortSections(sections: IArchiveSections): IArchiveSections {
        return {
            groups: sortBy(sections.groups, (record) => {
                return record.id;
            }),
            scores: sortBy(sections.scores, (record) => {
                return record.id;
            }),
            instruments: sortBy(sections.instruments, (record) => {
                return record.id;
            }),
            tags: sortBy(sections.tags, (record) => {
                return record.id;
            }),
            scoreTags: sortBy(sections.scoreTags, (record) => {
                return `${record.scoreId}/${record.tagId}`;
            }),
            setLists: sortBy(sections.setLists, (record) => {
                return record.id;
            }),
            setListEntries: sortBy(sections.setListEntries, (record) => {
                return `${record.setListId}/${record.position.toString().padStart(10, "0")}/${record.id}`;
            }),
            grants: sortBy(sections.grants, (record) => {
                return `${record.entityType}/${record.entityId}/${record.groupId}`;
            }),
        };
    }

    private static sortKeys(value: unknown): unknown {
        if (Array.isArray(value)) {
            return value.map((entry) => {
                return Archive.sortKeys(entry);
            });
        }

        if (typeof value === "object" && value !== null) {
            const record = value as Record<string, unknown>;
            const sorted: Record<string, unknown> = {};

            for (const key of Object.keys(record).sort(compareStrings)) {
                if (record[key] !== undefined) {
                    sorted[key] = Archive.sortKeys(record[key]);
                }
            }

            return sorted;
        }

        return value;
    }

    private static assertDocumentSize(text: string): void {
        const bytes = Buffer.byteLength(text, "utf-8");
        if (bytes > Archive.maxArchiveBytes) {
            throw new ArchiveFormatError(
                ApiErrorCode.ArchiveTooLarge,
                `The archive exceeds the size limit of ${Archive.maxArchiveBytes} bytes.`,
            );
        }
    }

    private static assertSectionSize(name: ArchiveSection, count: number): void {
        if (count > Archive.maxSectionRecords) {
            throw new ArchiveFormatError(
                ApiErrorCode.ArchiveTooLarge,
                `The section "${name}" exceeds the limit of ${Archive.maxSectionRecords} records.`,
            );
        }
    }

    private static assertOnlyKeys(record: Record<string, unknown>, allowed: ReadonlySet<string>, what: string): void {
        for (const key of Object.keys(record)) {
            if (!allowed.has(key)) {
                throw new ArchiveFormatError(
                    ApiErrorCode.ArchiveInvalidManifest,
                    `The ${what} carries the unsupported field "${key}".`,
                );
            }
        }
    }

    private static readGenerator(value: unknown): { name: string; version: string; } {
        const generator = asRecord(value);
        if (generator === undefined || typeof generator.name !== "string" || typeof generator.version !== "string") {
            throw new ArchiveFormatError(
                ApiErrorCode.ArchiveInvalidManifest, "The archive does not name its generator.",
            );
        }

        return { name: generator.name, version: generator.version };
    }

    private static readCreatedAt(value: unknown): string {
        if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
            throw new ArchiveFormatError(
                ApiErrorCode.ArchiveInvalidManifest, "The archive has no valid timestamp.",
            );
        }

        return value;
    }

    private static readManifest(value: unknown): IArchiveManifest {
        const manifest = asRecord(value);
        if (manifest === undefined || !Array.isArray(manifest.sections)) {
            throw new ArchiveFormatError(ApiErrorCode.ArchiveInvalidManifest, "The archive has no valid manifest.");
        }

        Archive.assertOnlyKeys(manifest, manifestKeys, "manifest");

        const sections = manifest.sections.map((entry) => {
            return Archive.readSectionInfo(entry);
        });
        const declared = new Set<string>();
        for (const section of sections) {
            if (declared.has(section.name)) {
                throw new ArchiveFormatError(
                    ApiErrorCode.ArchiveInvalidManifest, `The manifest declares "${section.name}" twice.`,
                );
            }

            declared.add(section.name);
        }

        if (sections.length !== archiveSectionValues.length) {
            throw new ArchiveFormatError(
                ApiErrorCode.ArchiveInvalidManifest, "The manifest does not declare every archive section.",
            );
        }

        return {
            sections,
            externalDependencies: Archive.readDependencyList(manifest.externalDependencies, "external dependencies"),
            problems: Archive.readDependencyList(manifest.problems, "problems"),
        };
    }

    private static readSectionInfo(value: unknown): IArchiveSectionInfo {
        const info = asRecord(value);
        const name = info?.name;
        const count = info?.count;
        const checksum = info?.sha256;

        if (!isChecksum(checksum) || !isArchiveSection(name)
            || typeof count !== "number" || !Number.isInteger(count) || count < 0) {
            throw new ArchiveFormatError(
                ApiErrorCode.ArchiveInvalidManifest, "The manifest holds an invalid section declaration.",
            );
        }

        Archive.assertSectionSize(name, count);

        return { name, count, sha256: checksum };
    }

    private static readDependencyList(value: unknown, what: string): IArchiveExternalDependency[] {
        if (!Array.isArray(value)) {
            throw new ArchiveFormatError(
                ApiErrorCode.ArchiveInvalidManifest, `The manifest does not list its ${what}.`,
            );
        }

        return value.map((entry) => {
            const record = asRecord(entry);
            if (record === undefined || typeof record.kind !== "string" || typeof record.detail !== "string"
                || (record.objectId !== undefined && !PortableIds.isPortableId(record.objectId))) {
                throw new ArchiveFormatError(
                    ApiErrorCode.ArchiveInvalidManifest, `The manifest holds an invalid ${what} entry.`,
                );
            }

            const dependency: IArchiveExternalDependency = { kind: record.kind, detail: record.detail };
            if (record.objectId !== undefined) {
                dependency.objectId = record.objectId;
            }

            return dependency;
        });
    }

    private static readSections(value: unknown, declared: IArchiveSectionInfo[]): IArchiveSections {
        const sections = asRecord(value);
        if (sections === undefined) {
            throw new ArchiveFormatError(ApiErrorCode.ArchiveInvalidManifest, "The archive carries no sections.");
        }

        for (const key of Object.keys(sections)) {
            if (!isArchiveSection(key)) {
                throw new ArchiveFormatError(
                    ApiErrorCode.ArchiveInvalidManifest,
                    `The archive carries the unsupported section "${key}". Accounts, memberships and media cannot be `
                    + "restored from an archive.",
                );
            }
        }

        const result = {} as Record<ArchiveSection, unknown[]>;
        for (const info of declared) {
            const records = sections[info.name];
            if (!Array.isArray(records) || records.length !== info.count) {
                throw new ArchiveFormatError(
                    ApiErrorCode.ArchiveInvalidManifest,
                    `The section "${info.name}" does not match its manifest entry.`,
                );
            }

            if (Archive.sha256(Archive.canonicalJson(records)) !== info.sha256) {
                throw new ArchiveFormatError(
                    ApiErrorCode.ArchiveChecksumMismatch,
                    `The section "${info.name}" does not match its checksum.`,
                );
            }

            result[info.name] = records;
        }

        return result as unknown as IArchiveSections;
    }
}

/**
 * @param value A candidate section name.
 *
 * @returns Whether it names one of the archive's domain areas.
 */
const isArchiveSection = (value: unknown): value is ArchiveSection => {
    return typeof value === "string" && archiveSectionValues.includes(value);
};

/**
 * @param value A candidate checksum.
 *
 * @returns Whether it has the shape of a SHA-256 checksum in lowercase hexadecimal.
 */
const isChecksum = (value: unknown): value is string => {
    return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
};

const compareStrings = (left: string, right: string): number => {
    return left < right ? -1 : left > right ? 1 : 0;
};

const compareDependency = (left: IArchiveExternalDependency, right: IArchiveExternalDependency): number => {
    return compareStrings(
        `${left.kind}/${left.objectId ?? ""}/${left.detail}`,
        `${right.kind}/${right.objectId ?? ""}/${right.detail}`,
    );
};

const sortBy = <T>(records: T[], key: (record: T) => string): T[] => {
    return [...records].sort((left, right) => {
        return compareStrings(key(left), key(right));
    });
};

const asRecord = (value: unknown): Record<string, unknown> | undefined => {
    return typeof value === "object" && value !== null && !Array.isArray(value)
        ? value as Record<string, unknown>
        : undefined;
};
