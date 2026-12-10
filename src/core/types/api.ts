/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

/**
 * The reasons the backend states for a refused request. A code is wording-free: the client renders it through its
 * message catalog in the language the user picked (see ADR-0025). The values are part of the wire format, so they
 * never change once released, and a removed value is not reused.
 */
export enum ApiErrorCode {
    // General and transport.

    /** The caller is not allowed to perform the action. */
    Forbidden = "forbidden",

    /** The request needs a session. */
    AuthenticationRequired = "authenticationRequired",

    /** An unexpected failure; the details stay in the server log. */
    Internal = "internal",

    /** The request names no action. */
    MissingAction = "missingAction",

    /** The server does not know the requested action. */
    UnknownAction = "unknownAction",

    /** A required parameter is missing. Param: `name`. */
    MissingParameter = "missingParameter",

    /** A parameter holds a value the action cannot use. Param: `name`. */
    InvalidParameter = "invalidParameter",

    /** A parameter holds no valid identifier. Param: `name`. */
    InvalidId = "invalidId",

    /** The request holds nothing to change. */
    NoFieldsToUpdate = "noFieldsToUpdate",

    /** A name is required. */
    NameRequired = "nameRequired",

    /** A name holds characters that are not allowed. */
    NameInvalid = "nameInvalid",

    /** A name exceeds its length limit. Param: `max`. */
    NameTooLong = "nameTooLong",

    // Sessions and accounts.

    /** The login carries no email address or password. */
    MissingCredentials = "missingCredentials",

    /** The email address or the password does not match an account. */
    InvalidCredentials = "invalidCredentials",

    /** The account has no password yet. */
    NoPassword = "noPassword",

    /** The email address is not confirmed yet. */
    Unverified = "unverified",

    /** Too many failed attempts from this address. */
    TooManyAttempts = "tooManyAttempts",

    /** The email address is not usable. */
    InvalidEmail = "invalidEmail",

    /** The password is shorter than allowed. Param: `min`. */
    PasswordTooShort = "passwordTooShort",

    /** The email address already belongs to an account. */
    EmailAlreadyRegistered = "emailAlreadyRegistered",

    /** The email address is already confirmed. */
    EmailAlreadyConfirmed = "emailAlreadyConfirmed",

    /** The confirmation mail could not be sent. */
    ConfirmationMailFailed = "confirmationMailFailed",

    /** Registration is disabled on this installation. */
    RegistrationDisabled = "registrationDisabled",

    /** The installation has no mail account. */
    MailMissing = "mailMissing",

    /** The installation already has an administrator. */
    AdminAlreadyExists = "adminAlreadyExists",

    /** The group login carries no name or password. */
    MissingGroupCredentials = "missingGroupCredentials",

    /** The group name or the password does not match a group. */
    InvalidGroupCredentials = "invalidGroupCredentials",

    /** The session, its refresh token or its user is gone. */
    SessionEnded = "sessionEnded",

    /** The account does not exist any more. */
    AccountMissing = "accountMissing",

    // Scores.

    /** The score does not exist any more. */
    ScoreNotFound = "scoreNotFound",

    /** Another user holds the edit lock. */
    ScoreLocked = "scoreLocked",

    /** The score is not part of the set list. */
    ScoreNotInSetList = "scoreNotInSetList",

    /** The link or its token is not valid any more. */
    InvalidToken = "invalidToken",

    // Tags.

    /** The tag does not exist any more. */
    TagNotFound = "tagNotFound",

    /** A tag with that name already exists. */
    TagNameTaken = "tagNameTaken",

    /** Instrument tags cannot be deleted. */
    InstrumentTagNotDeletable = "instrumentTagNotDeletable",

    /** Instrument tags cannot be assigned. */
    InstrumentTagNotAssignable = "instrumentTagNotAssignable",

    /** A score still uses the instrument of the tag. Param: `tag`. */
    TagInUse = "tagInUse",

    /** The combination of tags is not valid. */
    InvalidTagCombination = "invalidTagCombination",

    /** The colour index is out of range. */
    InvalidColour = "invalidColour",

    /** The group does not exist. */
    UnknownGroup = "unknownGroup",

    /** A tag needs an owner. */
    TagOwnerRequired = "tagOwnerRequired",

    /** A tag can have only one owner. */
    TagSingleOwner = "tagSingleOwner",

    /** The owner of a tag cannot be changed. */
    TagOwnerImmutable = "tagOwnerImmutable",

    /** Only the score owner or an administrator may change the Demo tag. */
    DemoTagRestricted = "demoTagRestricted",

    /** A score in the demo catalog stays readable. */
    DemoScoreStaysReadable = "demoScoreStaysReadable",

    /** The tag filter is not valid. */
    TagFilterMalformed = "tagFilterMalformed",

    /** The filter names a tag that no longer exists. */
    TagFilterUnavailable = "tagFilterUnavailable",

    /** The filter names a tag the caller cannot use. */
    TagFilterNotUsable = "tagFilterNotUsable",

    // Set lists.

    /** The set list does not exist any more. */
    SetListNotFound = "setListNotFound",

    /** The caller already owns a set list with that name. */
    SetListNameTaken = "setListNameTaken",

    /** A group already holds a set list with that name. Param: `group`. */
    GroupSetListNameTaken = "groupSetListNameTaken",

    /** A set list cannot be shared with the World group. */
    WorldGroupSetList = "worldGroupSetList",

    /** The set list changed since it was read. */
    SetListChanged = "setListChanged",

    /** The order does not name exactly the entries the list shows. */
    SetListOrderMismatch = "setListOrderMismatch",

    /** The list holds no such element. */
    SetListElementMissing = "setListElementMissing",

    /** The entry is not part of the set list. */
    EntryNotInSetList = "entryNotInSetList",

    /** The note exceeds its length limit. Param: `max`. */
    NoteTooLong = "noteTooLong",

    /** The icon is not known. */
    UnknownIcon = "unknownIcon",

    // Groups and administration.

    /** The group does not exist any more. */
    GroupNotFound = "groupNotFound",

    /** A group with that name already exists. */
    GroupNameTaken = "groupNameTaken",

    /** The World group cannot be edited. */
    WorldGroupImmutable = "worldGroupImmutable",

    /** The Admins group cannot be deleted. */
    AdminsGroupNotDeletable = "adminsGroupNotDeletable",

    /** The Admins group takes no shared password. */
    AdminsGroupPassword = "adminsGroupPassword",

    /** Only an administrator may change the group owner. */
    GroupOwnerChangeRequiresAdmin = "groupOwnerChangeRequiresAdmin",

    /** The last administrator cannot be removed. */
    LastAdminUser = "lastAdminUser",

    // Uploads.

    /** The upload is not a multipart request. */
    ExpectedMultipart = "expectedMultipart",

    /** The upload does not state its boundary. */
    MissingMultipartBoundary = "missingMultipartBoundary",

    /** The request carries no file. */
    NoFileUploaded = "noFileUploaded",

    /** The file type is not allowed. Param: `allowed`. */
    UnsupportedImageType = "unsupportedImageType",

    /** The file content does not match its extension. */
    ImageContentMismatch = "imageContentMismatch",

    // Setup, database and health. They mostly travel in the health answer's code fields, not through `sendError`.

    /** The database is not set up yet. */
    DatabaseNotInitialised = "databaseNotInitialised",

    /** The database could not be set up. */
    DatabaseInitialisationFailed = "databaseInitialisationFailed",

    /** The database could not be replaced. */
    DatabaseOverwriteFailed = "databaseOverwriteFailed",

    /** The connection test failed. */
    ConnectionTestFailed = "connectionTestFailed",

    /** The configuration has not been read yet. */
    ConfigNotRead = "configNotRead",

    /** No configuration file was found. */
    ConfigMissing = "configMissing",

    /** The configuration file is not valid JSON. */
    ConfigInvalidJson = "configInvalidJson",

    /** Database settings are missing. Param: `keys`. */
    ConfigMissingDatabase = "configMissingDatabase",

    /** The configured database engine is not supported. Param: `engine`. */
    ConfigUnsupportedEngine = "configUnsupportedEngine",

    /** The database is not reachable. */
    DatabaseUnreachable = "databaseUnreachable",

    /** The database schema is incomplete. */
    DatabaseSchemaIncomplete = "databaseSchemaIncomplete",

    // Archives.

    /** The archive text is not JSON. */
    ArchiveInvalidJson = "archiveInvalidJson",

    /** The document is not an Animada Score Book archive. */
    ArchiveUnsupportedFormat = "archiveUnsupportedFormat",

    /** The archive uses a format version this build does not read. */
    ArchiveUnsupportedVersion = "archiveUnsupportedVersion",

    /** The manifest or a section is missing or malformed. */
    ArchiveInvalidManifest = "archiveInvalidManifest",

    /** A declared checksum does not match the content it describes. */
    ArchiveChecksumMismatch = "archiveChecksumMismatch",

    /** The archive or one of its parts exceeds a size limit. */
    ArchiveTooLarge = "archiveTooLarge",

    /** The request does not carry an archive. */
    ArchiveMissing = "archiveMissing",

    /** The requested selection is not a well-formed selection. */
    ArchiveInvalidSelection = "archiveInvalidSelection",

    /** The requested destination mapping is malformed or not allowed. */
    ArchiveInvalidMapping = "archiveInvalidMapping",

    /** The request carries no plan digest to confirm. */
    ArchiveMissingPlan = "archiveMissingPlan",

    /** The plan has blocking conflicts and cannot be applied. */
    ArchivePlanBlocked = "archivePlanBlocked",

    /** The destination changed since the preview, so the confirmed plan is stale. */
    ArchiveStalePlan = "archiveStalePlan",

    /** Another restore of the same installation is running. */
    ArchiveRestoreBusy = "archiveRestoreBusy",
}
