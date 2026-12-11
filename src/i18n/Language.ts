/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

/**
 * The interface languages. The value is what the document states in its `lang` attribute and what names the catalog,
 * so it has to be a valid language tag.
 */
export enum Language {
    English = "en",
    German = "de",
    Portuguese = "pt",
    BrazilianPortuguese = "pt-BR",
}

/** The supported languages and the rules for reading a language tag. */
export class Languages {
    /** The languages the user can pick from, in the order a list shows them. */
    public static readonly all: readonly Language[] = [
        Language.English,
        Language.German,
        Language.Portuguese,
        Language.BrazilianPortuguese,
    ];

    /**
     * Reads a language tag as one of the supported languages. A regional variant falls back to its base language, so
     * `de-AT` counts as German.
     *
     * @param tag The tag to read, for example a browser language or a stored preference.
     *
     * @returns The matching language, or undefined for a tag this build does not support.
     */
    public static match(tag: string): Language | undefined {
        const normalized = tag.trim().toLowerCase().replace(/_/g, "-");

        for (const language of Languages.all) {
            if (language.toLowerCase() === normalized) {
                return language;
            }
        }

        switch (normalized.split("-")[0]) {
            case "de": {
                return Language.German;
            }

            case "pt": {
                return Language.Portuguese;
            }

            case "en": {
                return Language.English;
            }

            default: {
                return undefined;
            }
        }
    }

    /**
     * @param language The language to name.
     *
     * @returns The name of the language in that language, which is what a language list shows.
     */
    public static nameOf(language: Language): string {
        switch (language) {
            case Language.English: {
                return "English";
            }

            case Language.German: {
                return "Deutsch";
            }

            case Language.Portuguese: {
                return "Português";
            }

            case Language.BrazilianPortuguese: {
                return "Português (Brasil)";
            }
        }
    }

    /**
     * @returns The languages the browser asks for, most preferred first. Empty where the environment offers none.
     */
    public static browserLanguages(): readonly string[] {
        if (typeof navigator === "undefined") {
            return [];
        }

        return navigator.languages.length > 0 ? navigator.languages : [navigator.language];
    }
}
