/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

/**
 * The machine-readable reasons an archive cannot be read or written. Appended to as needed; the numbers are part of
 * the API, so existing members keep their order.
 */
export enum ArchiveErrorCode {
    /** The text is not JSON. */
    InvalidJson,

    /** The document is not an Animada Score Book archive. */
    UnsupportedFormat,

    /** The archive uses a format version this build does not read. */
    UnsupportedVersion,

    /** The manifest or a section is missing or malformed. */
    InvalidManifest,

    /** A declared checksum does not match the content it describes. */
    ChecksumMismatch,

    /** The archive or one of its parts exceeds a defined size limit. */
    TooLarge,

    /** The request does not carry an archive. */
    MissingArchive,

    /** The requested selection is not a well-formed selection. */
    InvalidSelection,

    /** The requested destination mapping is malformed or not allowed. */
    InvalidMapping,

    /** The request carries no plan digest to confirm. */
    MissingPlan,

    /** The plan has blocking conflicts and cannot be applied. */
    PlanBlocked,

    /** The destination changed since the preview, so the confirmed plan is stale. */
    StalePlan,

    /** Another restore of the same installation is running. */
    RestoreBusy,
}

/** A problem with an archive document that a caller can report to the user instead of failing obscurely. */
export class ArchiveFormatError extends Error {
    public constructor(public readonly code: ArchiveErrorCode, message: string) {
        super(message);
        this.name = "ArchiveFormatError";
    }
}
