/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiErrorCode } from "../../src/core/types/api.js";
import { Language, Languages } from "../../src/i18n/Language.js";
import { Messages, resolveMessage, type Catalog } from "../../src/i18n/Messages.js";
import { brazilianPortugueseMessages } from "../../src/i18n/catalogs/pt-BR.js";
import { germanMessages } from "../../src/i18n/catalogs/de.js";
import { englishMessages } from "../../src/i18n/catalogs/en.js";
import { portugueseMessages } from "../../src/i18n/catalogs/pt.js";
import { fillPlaceholders, selectPluralForm } from "../../src/i18n/types.js";

/**
 * Sets the languages the browser asks for, so a test does not depend on the one it runs on.
 *
 * @param languages The language tags to answer with.
 */
const mockBrowserLanguages = (languages: readonly string[]): void => {
    vi.spyOn(Languages, "browserLanguages").mockReturnValue(languages);
};

describe("Messages", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        Messages.setLanguage(Language.English);
    });

    it("reads a language tag, falling back to the base language of a variant", () => {
        expect(Languages.match("de-AT")).toBe(Language.German);
        expect(Languages.match("pt_BR")).toBe(Language.BrazilianPortuguese);
        expect(Languages.match("pt-PT")).toBe(Language.Portuguese);
        expect(Languages.match("fr-FR")).toBeUndefined();
    });

    it("uses the stored preference before the browser's languages", () => {
        mockBrowserLanguages(["de-DE"]);

        expect(Messages.resolve("pt-BR")).toBe(Language.BrazilianPortuguese);
        expect(Messages.resolve()).toBe(Language.German);
    });

    it("falls back to English for an unsupported browser language", () => {
        mockBrowserLanguages(["fr-FR", "ja-JP"]);

        expect(Messages.resolve()).toBe(Language.English);
    });

    it("takes the first supported browser language", () => {
        mockBrowserLanguages(["fr-FR", "pt-BR", "de-DE"]);

        expect(Messages.resolve()).toBe(Language.BrazilianPortuguese);
    });

    it("reports a change only when the effective language differs", () => {
        mockBrowserLanguages(["en-US"]);

        expect(Messages.setLanguage(Language.German)).toBe(true);
        expect(Messages.setLanguage(Language.German)).toBe(false);
        expect(Messages.setLanguage(Language.English)).toBe(true);
    });

    it("renders a message in the active language", () => {
        Messages.setLanguage(Language.Portuguese);

        expect(Messages.text("settings.title")).toBe("Definições");
        expect(Messages.text("notice.scoreSaved")).toBe("Partitura guardada.");
    });

    it("translates every key in every catalog", () => {
        const catalogs = [
            { name: "de", messages: germanMessages },
            { name: "pt", messages: portugueseMessages },
            { name: "pt-BR", messages: brazilianPortugueseMessages },
        ];

        for (const { name, messages } of catalogs) {
            for (const key of Object.keys(englishMessages)) {
                expect(messages[key as keyof typeof messages], `${name} misses ${key}`).toBeDefined();
            }
        }
    });

    it("falls back to English for a key the active catalog does not hold", () => {
        const partial: Catalog = { "action.cancel": "Abbrechen" };

        expect(resolveMessage(partial, Language.German, "action.cancel")).toBe("Abbrechen");
        expect(resolveMessage(partial, Language.German, "action.save")).toBe("Save");

        // The plural form follows the language the text comes from, which is English after the fallback.
        expect(resolveMessage(partial, Language.German, "filter.scoreCount", { count: 5 })).toBe("{count} scores");
    });

    it("states the active language in the document", () => {
        Messages.setLanguage(Language.BrazilianPortuguese);

        expect(document.documentElement.lang).toBe("pt-BR");
    });

    it("fills named placeholders", () => {
        Messages.setLanguage(Language.English);

        expect(Messages.format("settings.languageAutomatic", { language: "Deutsch" }))
            .toBe("Automatic (Deutsch)");
        expect(Messages.format("settings.languageAutomatic", { language: "Deutsch" }))
            .not.toContain("{language}");
    });

    it("maps a known backend code to its message and an unknown one to the generic text", () => {
        Messages.setLanguage(Language.English);

        expect(Messages.apiError(ApiErrorCode.InvalidCredentials))
            .toBe("The email address or the password is not correct.");
        expect(Messages.apiError("somethingThisBuildDoesNotKnow")).toBe("The request could not be completed. "
            + "Please try again.");
        expect(Messages.apiError()).toBe("The request could not be completed. Please try again.");
    });

    it("writes numbers and dates in the active language", () => {
        const value = new Date(Date.UTC(2026, 7, 11, 12, 34));

        Messages.setLanguage(Language.English);
        expect(Messages.number(1234.5, { minimumFractionDigits: 1 })).toBe("1,234.5");
        expect(Messages.date(value, { dateStyle: "short", timeStyle: "short", timeZone: "UTC" }))
            .toBe("8/11/26, 12:34 PM");

        Messages.setLanguage(Language.German);
        expect(Messages.number(1234.5, { minimumFractionDigits: 1 })).toBe("1.234,5");
        expect(Messages.date(value, { dateStyle: "short", timeStyle: "short", timeZone: "UTC" }))
            .toBe("11.08.26, 12:34");
    });
});

describe("message formatting", () => {
    it("selects the plural form of the text's language", () => {
        const forms = { one: "one bar", other: "{count} bars" };

        expect(selectPluralForm(forms, 1, Language.English)).toBe("one bar");
        expect(selectPluralForm(forms, 2, Language.English)).toBe("{count} bars");
    });

    it("leaves a placeholder without a value in the text", () => {
        expect(fillPlaceholders("Hello {name}, {missing}", { name: "Ana" })).toBe("Hello Ana, {missing}");
        expect(fillPlaceholders("Hello {name}")).toBe("Hello {name}");
    });
});
