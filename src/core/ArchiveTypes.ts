/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

/**
 * The wire contract of the archive endpoints. The values arrive from the backend, so the areas and operations stay
 * plain numbers and strings here; the dialogue maps them to labels.
 */

/** A reason an object cannot be restored, or something the caller should know before applying it. */
export interface IArchiveIssueData {
    code: string;
    message: string;

    /** One of the archive areas: `groups`, `scores`, `instruments`, `tags`, `setLists`, `setListEntries`, ... */
    section?: string;
    objectId?: string;
}

/** One resolved operation of a restore plan. */
export interface IArchivePlanObjectData {
    section: string;
    key: string;
    id?: string;
    operation: number;
    targetId?: string;
    requiredBy?: { section: string; key: string; };
}

/** A destination object the archive refers to instead of carrying it. */
export interface IArchiveReservedBindingData {
    kind: string;
    id: string;
    detail: string;
}

/** The plan a preview returns and an apply confirms. */
export interface IArchivePlanData {
    archiveDigest: string;
    planDigest: string;
    destinationDigest: string;
    ownerAccountId: string;
    objects: IArchivePlanObjectData[];
    reserved: IArchiveReservedBindingData[];
    blockers: IArchiveIssueData[];
    warnings: IArchiveIssueData[];
}

/** The number of plan objects of one area that an apply created, reused and mapped. */
export interface IArchiveApplySectionData {
    section: string;
    created: number;
    reused: number;
    mapped: number;
}

/** What an applied archive did. */
export interface IArchiveApplyReportData {
    planDigest: string;
    ownerAccountId: string;
    sections: IArchiveApplySectionData[];
    warnings: IArchiveIssueData[];
}

/** A destination object an explicit mapping may bind an archived group or tag to. */
export interface IArchiveTargetData {
    id: string;
    name: string;
    description?: string;
    ownerUserId?: string;
    ownerGroupId?: string;
    instrumentId?: string;
}

/** The destination objects of the two mapable areas. */
export interface IArchiveTargetsData {
    groups: IArchiveTargetData[];
    tags: IArchiveTargetData[];
}

/** An explicit binding of an archived group or tag to an object that exists in the destination. */
export interface IArchiveMappingData {
    section: string;
    archiveId: string;
    targetId: string;
}

/** The body of a preview or apply request. */
export interface IArchiveRequestData {
    archive: unknown;
    selection?: { sections?: string[]; objects?: Array<{ section: string; id: string; }>; };
    mappings?: IArchiveMappingData[];
    planDigest?: string;
}

/** The outcome of an archive request, with the status the dialogue branches on. */
export interface IArchiveResponseData<T> {
    ok: boolean;
    status: number;
    body?: T;
    message?: string;

    /** The reason the backend refused the request, when it stated one. */
    code?: string;
    blockers?: IArchiveIssueData[];
}
