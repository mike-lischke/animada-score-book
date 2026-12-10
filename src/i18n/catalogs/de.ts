/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { MessageValue } from "../types.js";
import type { MessageKey } from "./en.js";

/**
 * The German catalog. A key it does not hold is shown in English, so a translation may lag behind the interface
 * without breaking it.
 */
export const germanMessages: Partial<Record<MessageKey, MessageValue>> = {
    "action.cancel": "Abbrechen",
    "action.save": "Speichern",
    "action.reset": "Zurücksetzen",

    "error.generic": "Die Anfrage konnte nicht abgeschlossen werden. Bitte erneut versuchen.",
    "error.invalidCredentials": "Die E-Mail-Adresse oder das Passwort ist falsch.",

    "login.title": "Anmelden",
    "login.demo": "Demo",
    "login.submit": "Anmelden",
    "login.userTab": "Benutzer",
    "login.groupTab": "Gruppe",
    "login.email": "E-Mail",
    "login.password": "Passwort",
    "login.group": "Gruppe",
    "login.emailPlaceholder": "E-Mail-Adresse eingeben",
    "login.passwordPlaceholder": "Passwort eingeben",
    "login.groupPasswordPlaceholder": "Gruppenpasswort eingeben",
    "login.groupLoading": "Wird geladen …",
    "login.groupNone": "Keine Gruppen verfügbar",
    "login.groupSelect": "Gruppe wählen",
    "login.missingCredentials": "E-Mail-Adresse und Passwort sind erforderlich.",
    "login.missingGroupCredentials": "Gruppe und Passwort sind erforderlich.",
    "login.invalidGroupCredentials": "Gruppe oder Passwort ist falsch.",
    "login.backendUnreachable": "Der Server ist nicht erreichbar. Bitte später erneut versuchen.",

    "settings.title": "Einstellungen",
    "settings.theme": "Farbschema",
    "settings.language": "Sprache",
    "settings.languageAutomatic": "Automatisch ({language})",
    "settings.musicFont": "Notenschrift",
    "settings.fontVersion": "Version",
    "settings.fontLicence": "Lizenz",
    "settings.fontSource": "Quelle",
    "settings.zoom": "Zoom der Partituransicht",
    "settings.autoExtend": "Takt anfügen, wenn Noten über den letzten Takt hinausreichen",
    "settings.permissionIndicator": "Berechtigungsanzeige einblenden",
};
