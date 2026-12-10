/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { Language, Languages } from "./Language.js";
import { apiErrorKeyOf } from "./apiErrorKeys.js";
import { brazilianPortugueseMessages } from "./catalogs/pt-BR.js";
import { englishMessages, type MessageKey } from "./catalogs/en.js";
import { germanMessages } from "./catalogs/de.js";
import { portugueseMessages } from "./catalogs/pt.js";
import { fillPlaceholders, selectPluralForm, type MessageParams, type MessageValue } from "./types.js";

export type { MessageKey } from "./catalogs/en.js";
export type { MessageParams } from "./types.js";

/**
 * A message to show in a notification. It carries the key and the values, not the finished sentence, so a message
 * that is still on screen follows a language switch.
 */
export interface INotice {
    /** The message to show. */
    key: MessageKey;

    /** The values its `{name}` placeholders take. */
    params?: MessageParams;
}

/** A catalog, typed against the English keys. A key it leaves out falls back to English. */
export type Catalog = Partial<Record<MessageKey, MessageValue>>;

/**
 * Resolves a message through one catalog. A key the catalog leaves out falls back to English, the contract of
 * ADR-0025, which also keeps a stale catalog usable after an update.
 *
 * @param catalog The catalog of the language to show.
 * @param language The language that catalog speaks, which decides the plural form.
 * @param key The message to show.
 * @param params The values its `{name}` placeholders take.
 *
 * @returns The message in the catalog's language, or in English when it leaves the key out.
 */
export const resolveMessage = (catalog: Catalog, language: Language, key: MessageKey,
    params?: MessageParams): string => {
    let value: MessageValue | undefined = catalog[key];
    let textLanguage = language;

    if (value === undefined) {
        value = englishMessages[key];
        textLanguage = Language.English;
    }

    if (typeof value === "string") {
        return value;
    }

    const count = params?.count;

    return typeof count === "number" ? selectPluralForm(value, count, textLanguage) : value.other;
};

/**
 * The one lookup every component uses for interface text. It holds the language the user picked, resolves it to a
 * catalog, and renders a message key through that catalog (ADR-0025). English is the fallback for a key a
 * translation does not hold.
 */
export class Messages {
    private static readonly catalogs: Record<Language, Catalog> = {
        [Language.English]: englishMessages,
        [Language.German]: germanMessages,
        [Language.Portuguese]: portugueseMessages,
        [Language.BrazilianPortuguese]: brazilianPortugueseMessages,
    };

    private static active = Language.English;

    private static catalog: Catalog = englishMessages;

    /**
     * Switches the language. The caller re-renders the interface when this reports a change.
     *
     * @param preference The language the user picked, or undefined for the browser's choice.
     *
     * @returns Whether the effective language differs from the one that was active before.
     */
    public static setLanguage(preference?: string): boolean {
        const language = Messages.resolve(preference);
        const changed = language !== Messages.active;

        if (changed) {
            Messages.active = language;
            Messages.catalog = Messages.catalogs[language];
        }

        // The document states its language for screen readers and spell checkers. Not every environment has one,
        // and the catalog itself is usable without a document.
        if (typeof document !== "undefined") {
            document.documentElement.lang = language;
        }

        return changed;
    }

    /**
     * @param key The message to show.
     *
     * @returns The message in the active language.
     */
    public static text(key: MessageKey): string {
        return resolveMessage(Messages.catalog, Messages.active, key);
    }

    /**
     * @param key The message to show.
     * @param params The values its `{name}` placeholders take. `count` also selects the plural form.
     *
     * @returns The message in the active language, with its placeholders filled.
     */
    public static format(key: MessageKey, params: MessageParams): string {
        return fillPlaceholders(resolveMessage(Messages.catalog, Messages.active, key, params), params);
    }

    /**
     * @param code The reason the backend stated for a refused request, if it stated one.
     * @param params The values the message of the code interpolates.
     *
     * @returns The text for that reason, or a generic message for a code this build does not know.
     */
    public static apiError(code?: string, params?: MessageParams): string {
        const key = Messages.apiErrorKey(code);

        return params === undefined ? Messages.text(key) : Messages.format(key, params);
    }

    /**
     * @param value The number to write.
     * @param options How to write it, for example as a percentage.
     *
     * @returns The number in the notation of the active language, which a language switch follows.
     */
    public static number(value: number, options?: Intl.NumberFormatOptions): string {
        return new Intl.NumberFormat(Messages.active, options).format(value);
    }

    /**
     * @param value The date and time to write.
     * @param options Which parts to write and how.
     *
     * @returns The date in the notation of the active language, which a language switch follows.
     */
    public static date(value: Date, options?: Intl.DateTimeFormatOptions): string {
        return new Intl.DateTimeFormat(Messages.active, options).format(value);
    }

    /**
     * @param preference The language the user picked, or undefined for the browser's choice.
     *
     * @returns The language to show, which is English when neither the preference nor the browser names a supported
     * one.
     */
    public static resolve(preference?: string): Language {
        if (preference !== undefined) {
            const chosen = Languages.match(preference);
            if (chosen !== undefined) {
                return chosen;
            }
        }

        for (const tag of Languages.browserLanguages()) {
            const language = Languages.match(tag);
            if (language !== undefined) {
                return language;
            }
        }

        return Language.English;
    }

    private static apiErrorKey(code?: string): MessageKey {
        return code === undefined ? "error.generic" : apiErrorKeyOf(code) ?? "error.generic";
    }
}
