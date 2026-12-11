/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { Language } from "./Language.js";

/** The plural forms a message can offer. A language whose rules need more forms extends this type when it needs it. */
export interface IPluralForms {
    /** The text for a count of one. */
    one: string;

    /** The text for every other count. */
    other: string;
}

/** What a catalog maps a key to: a single text, or the forms a count decides between. */
export type MessageValue = string | IPluralForms;

/** The values a message interpolates. `count` is special: it selects the plural form. */
export type MessageParams = Record<string, string | number>;

/** The plural rules per language, built once: a render reads its message many times. */
const pluralRules = new Map<Language, Intl.PluralRules>();

/**
 * Selects the text of a plural message. The count decides the form by the rules of the language the text is written
 * in, so a language that treats other counts as one gets its form.
 *
 * @param forms The forms the message offers.
 * @param count The number the message is about.
 * @param language The language the text is written in.
 *
 * @returns The matching form.
 */
export const selectPluralForm = (forms: IPluralForms, count: number, language: Language): string => {
    let rules = pluralRules.get(language);
    if (rules === undefined) {
        rules = new Intl.PluralRules(language);
        pluralRules.set(language, rules);
    }

    return rules.select(count) === "one" ? forms.one : forms.other;
};

/**
 * Replaces the `{name}` placeholders of a text with the given values. A placeholder without a value stays in the
 * text, where it is visible instead of silently disappearing.
 *
 * @param text The text with placeholders.
 * @param params The values to insert.
 *
 * @returns The text with its placeholders replaced.
 */
export const fillPlaceholders = (text: string, params?: MessageParams): string => {
    if (params === undefined) {
        return text;
    }

    return text.replace(/\{(\w+)\}/g, (placeholder: string, name: string) => {
        return Object.hasOwn(params, name) ? String(params[name]) : placeholder;
    });
};
