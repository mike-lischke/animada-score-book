/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { describe, expect, it } from "vitest";

import { ApiErrorCode } from "../../src/core/types/api.js";
import { apiErrorKeyOf, apiErrorKeys } from "../../src/i18n/apiErrorKeys.js";
import { Language } from "../../src/i18n/Language.js";
import { Messages } from "../../src/i18n/Messages.js";
import { englishMessages } from "../../src/i18n/catalogs/en.js";

describe("API error codes", () => {
    it("names a text for every code the backend can state", () => {
        for (const code of Object.values(ApiErrorCode)) {
            expect(apiErrorKeys[code], `no key for ${code}`).toBeDefined();
        }
    });

    it("has every key it names in the English catalog", () => {
        for (const key of Object.values(apiErrorKeys)) {
            expect(englishMessages[key], `no English text for ${key}`).toBeDefined();
        }
    });

    it("states a non-empty text for every code", () => {
        Messages.setLanguage(Language.English);

        for (const code of Object.values(ApiErrorCode)) {
            expect(Messages.apiError(code).length, `empty text for ${code}`).toBeGreaterThan(0);
        }
    });

    it("finds a code by its wire value and ignores one this build does not know", () => {
        expect(apiErrorKeyOf(ApiErrorCode.ScoreNotFound)).toBe("error.scoreNotFound");
        expect(apiErrorKeyOf("aCodeFromANewerServer")).toBeUndefined();
    });

    it("fills the parameters of a message", () => {
        Messages.setLanguage(Language.English);

        expect(Messages.apiError(ApiErrorCode.NameTooLong, { max: 40 })).toContain("40");
    });
});
