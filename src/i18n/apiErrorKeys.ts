/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { ApiErrorCode } from "../core/types/api.js";
import type { MessageKey } from "./catalogs/en.js";

/**
 * The message of every error code the backend can state. The record is complete by type, so a code without a text
 * does not compile, and the English catalog holds every key it names (ADR-0025).
 */
export const apiErrorKeys: Record<ApiErrorCode, MessageKey> = {
    [ApiErrorCode.Forbidden]: "error.forbidden",
    [ApiErrorCode.AuthenticationRequired]: "error.authenticationRequired",
    [ApiErrorCode.Internal]: "error.internal",
    [ApiErrorCode.MissingAction]: "error.missingAction",
    [ApiErrorCode.UnknownAction]: "error.unknownAction",
    [ApiErrorCode.MissingParameter]: "error.missingParameter",
    [ApiErrorCode.InvalidParameter]: "error.invalidParameter",
    [ApiErrorCode.InvalidId]: "error.invalidId",
    [ApiErrorCode.NoFieldsToUpdate]: "error.noFieldsToUpdate",
    [ApiErrorCode.NameRequired]: "error.nameRequired",
    [ApiErrorCode.NameInvalid]: "error.nameInvalid",
    [ApiErrorCode.NameTooLong]: "error.nameTooLong",
    [ApiErrorCode.MissingCredentials]: "error.missingCredentials",
    [ApiErrorCode.InvalidCredentials]: "error.invalidCredentials",
    [ApiErrorCode.NoPassword]: "error.noPassword",
    [ApiErrorCode.Unverified]: "error.unverified",
    [ApiErrorCode.TooManyAttempts]: "error.tooManyAttempts",
    [ApiErrorCode.InvalidEmail]: "error.invalidEmail",
    [ApiErrorCode.PasswordTooShort]: "error.passwordTooShort",
    [ApiErrorCode.EmailAlreadyRegistered]: "error.emailAlreadyRegistered",
    [ApiErrorCode.EmailAlreadyConfirmed]: "error.emailAlreadyConfirmed",
    [ApiErrorCode.ConfirmationMailFailed]: "error.confirmationMailFailed",
    [ApiErrorCode.RegistrationDisabled]: "error.registrationDisabled",
    [ApiErrorCode.MailMissing]: "error.mailMissing",
    [ApiErrorCode.AdminAlreadyExists]: "error.adminAlreadyExists",
    [ApiErrorCode.MissingGroupCredentials]: "error.missingGroupCredentials",
    [ApiErrorCode.InvalidGroupCredentials]: "error.invalidGroupCredentials",
    [ApiErrorCode.SessionEnded]: "error.sessionEnded",
    [ApiErrorCode.AccountMissing]: "error.accountMissing",
    [ApiErrorCode.ScoreNotFound]: "error.scoreNotFound",
    [ApiErrorCode.ScoreLocked]: "error.scoreLocked",
    [ApiErrorCode.ScoreNotInSetList]: "error.scoreNotInSetList",
    [ApiErrorCode.InvalidToken]: "error.invalidToken",
    [ApiErrorCode.TagNotFound]: "error.tagNotFound",
    [ApiErrorCode.TagNameTaken]: "error.tagNameTaken",
    [ApiErrorCode.InstrumentTagNotDeletable]: "error.instrumentTagNotDeletable",
    [ApiErrorCode.InstrumentTagNotAssignable]: "error.instrumentTagNotAssignable",
    [ApiErrorCode.TagInUse]: "error.tagInUse",
    [ApiErrorCode.InvalidTagCombination]: "error.invalidTagCombination",
    [ApiErrorCode.InvalidColour]: "error.invalidColour",
    [ApiErrorCode.UnknownGroup]: "error.unknownGroup",
    [ApiErrorCode.TagOwnerRequired]: "error.tagOwnerRequired",
    [ApiErrorCode.TagSingleOwner]: "error.tagSingleOwner",
    [ApiErrorCode.TagOwnerImmutable]: "error.tagOwnerImmutable",
    [ApiErrorCode.DemoTagRestricted]: "error.demoTagRestricted",
    [ApiErrorCode.DemoScoreStaysReadable]: "error.demoScoreStaysReadable",
    [ApiErrorCode.TagFilterMalformed]: "error.tagFilterMalformed",
    [ApiErrorCode.TagFilterUnavailable]: "error.tagFilterUnavailable",
    [ApiErrorCode.TagFilterNotUsable]: "error.tagFilterNotUsable",
    [ApiErrorCode.SetListNotFound]: "error.setListNotFound",
    [ApiErrorCode.SetListNameTaken]: "error.setListNameTaken",
    [ApiErrorCode.GroupSetListNameTaken]: "error.groupSetListNameTaken",
    [ApiErrorCode.WorldGroupSetList]: "error.worldGroupSetList",
    [ApiErrorCode.SetListChanged]: "error.setListChanged",
    [ApiErrorCode.SetListOrderMismatch]: "error.setListOrderMismatch",
    [ApiErrorCode.SetListElementMissing]: "error.setListElementMissing",
    [ApiErrorCode.EntryNotInSetList]: "error.entryNotInSetList",
    [ApiErrorCode.NoteTooLong]: "error.noteTooLong",
    [ApiErrorCode.UnknownIcon]: "error.unknownIcon",
    [ApiErrorCode.GroupNotFound]: "error.groupNotFound",
    [ApiErrorCode.GroupNameTaken]: "error.groupNameTaken",
    [ApiErrorCode.WorldGroupImmutable]: "error.worldGroupImmutable",
    [ApiErrorCode.AdminsGroupNotDeletable]: "error.adminsGroupNotDeletable",
    [ApiErrorCode.AdminsGroupPassword]: "error.adminsGroupPassword",
    [ApiErrorCode.GroupOwnerChangeRequiresAdmin]: "error.groupOwnerChangeRequiresAdmin",
    [ApiErrorCode.LastAdminUser]: "error.lastAdminUser",
    [ApiErrorCode.ExpectedMultipart]: "error.expectedMultipart",
    [ApiErrorCode.MissingMultipartBoundary]: "error.missingMultipartBoundary",
    [ApiErrorCode.NoFileUploaded]: "error.noFileUploaded",
    [ApiErrorCode.UnsupportedImageType]: "error.unsupportedImageType",
    [ApiErrorCode.ImageContentMismatch]: "error.imageContentMismatch",
    [ApiErrorCode.DatabaseNotInitialised]: "error.databaseNotInitialised",
    [ApiErrorCode.DatabaseInitialisationFailed]: "error.databaseInitialisationFailed",
    [ApiErrorCode.DatabaseOverwriteFailed]: "error.databaseOverwriteFailed",
    [ApiErrorCode.ConnectionTestFailed]: "error.connectionTestFailed",
    [ApiErrorCode.ConfigNotRead]: "error.configNotRead",
    [ApiErrorCode.ConfigMissing]: "error.configMissing",
    [ApiErrorCode.ConfigInvalidJson]: "error.configInvalidJson",
    [ApiErrorCode.ConfigMissingDatabase]: "error.configMissingDatabase",
    [ApiErrorCode.ConfigUnsupportedEngine]: "error.configUnsupportedEngine",
    [ApiErrorCode.DatabaseUnreachable]: "error.databaseUnreachable",
    [ApiErrorCode.DatabaseSchemaIncomplete]: "error.databaseSchemaIncomplete",
    [ApiErrorCode.ArchiveInvalidJson]: "error.archiveInvalidJson",
    [ApiErrorCode.ArchiveUnsupportedFormat]: "error.archiveUnsupportedFormat",
    [ApiErrorCode.ArchiveUnsupportedVersion]: "error.archiveUnsupportedVersion",
    [ApiErrorCode.ArchiveInvalidManifest]: "error.archiveInvalidManifest",
    [ApiErrorCode.ArchiveChecksumMismatch]: "error.archiveChecksumMismatch",
    [ApiErrorCode.ArchiveTooLarge]: "error.archiveTooLarge",
    [ApiErrorCode.ArchiveMissing]: "error.archiveMissing",
    [ApiErrorCode.ArchiveInvalidSelection]: "error.archiveInvalidSelection",
    [ApiErrorCode.ArchiveInvalidMapping]: "error.archiveInvalidMapping",
    [ApiErrorCode.ArchiveMissingPlan]: "error.archiveMissingPlan",
    [ApiErrorCode.ArchivePlanBlocked]: "error.archivePlanBlocked",
    [ApiErrorCode.ArchiveStalePlan]: "error.archiveStalePlan",
    [ApiErrorCode.ArchiveRestoreBusy]: "error.archiveRestoreBusy",
};

/**
 * @param code The reason a refused request stated.
 *
 * @returns Its message key, or undefined for a code this build does not know.
 */
export const apiErrorKeyOf = (code: string): MessageKey | undefined => {
    return apiErrorKeysByCode.get(code);
};

/** The codes by their wire value, which is what a server answer carries. */
const apiErrorKeysByCode = new Map<string, MessageKey>(Object.entries(apiErrorKeys));
