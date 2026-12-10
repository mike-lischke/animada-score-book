/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { MessageValue } from "../types.js";

/**
 * The English catalog. It is the source of truth for the message keys: every other catalog is typed against it and
 * falls back to it for a key it does not translate (ADR-0025).
 */
export const englishMessages = {
    "action.cancel": "Cancel",
    "action.save": "Save",
    "action.reset": "Reset",

    "error.generic": "The request could not be completed. Please try again.",
    "error.invalidCredentials": "The email address or the password is not correct.",

    "login.title": "Sign In",
    "login.demo": "Demo",
    "login.submit": "Log In",
    "login.userTab": "User",
    "login.groupTab": "Group",
    "login.email": "Email",
    "login.password": "Password",
    "login.group": "Group",
    "login.emailPlaceholder": "Enter your email address",
    "login.passwordPlaceholder": "Enter your password",
    "login.groupPasswordPlaceholder": "Enter group password",
    "login.groupLoading": "Loading…",
    "login.groupNone": "No groups available",
    "login.groupSelect": "Select a group",
    "login.missingCredentials": "Email address and password are required.",
    "login.missingGroupCredentials": "Group and password are required.",
    "login.invalidGroupCredentials": "Invalid group or password.",
    "login.backendUnreachable": "The server is not reachable. Try again later.",

    "settings.title": "Settings",
    "settings.theme": "Color theme",
    "settings.language": "Language",
    "settings.languageAutomatic": "Automatic ({language})",
    "settings.musicFont": "Music font",
    "settings.fontVersion": "Version",
    "settings.fontCopyright": "Copyright",
    "settings.fontLicence": "Licence",
    "settings.fontSource": "Source",
    "settings.zoom": "Track viewer zoom",
    "settings.autoExtend": "Add a bar when notes run past the last one",
    "settings.permissionIndicator": "Show permission indicator",
} satisfies Record<string, MessageValue>;

/** Every message the interface can show. The English catalog decides which exist. */
export type MessageKey = keyof typeof englishMessages;
