/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { Device } from "../../src/core/Device.js";

describe("Device", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const simulatePhone = (): void => {
        vi.spyOn(Device, "isMobile", "get").mockReturnValue(true);
    };

    it("lets every element take the focus on a desktop", () => {
        vi.spyOn(Device, "isMobile", "get").mockReturnValue(false);

        expect(Device.allowsAutomaticFocus(document.createElement("input"))).toBe(true);
        expect(Device.allowsAutomaticFocus(document.createElement("textarea"))).toBe(true);
        expect(Device.allowsAutomaticFocus(document.createElement("button"))).toBe(true);
    });

    it("keeps text entry from taking the focus on a phone", () => {
        simulatePhone();

        const password = document.createElement("input");
        password.type = "password";

        expect(Device.allowsAutomaticFocus(document.createElement("input"))).toBe(false);
        expect(Device.allowsAutomaticFocus(password)).toBe(false);
        expect(Device.allowsAutomaticFocus(document.createElement("textarea"))).toBe(false);
    });

    it("lets controls that take no text take the focus on a phone", () => {
        simulatePhone();

        const range = document.createElement("input");
        range.type = "range";

        expect(Device.allowsAutomaticFocus(document.createElement("button"))).toBe(true);
        expect(Device.allowsAutomaticFocus(range)).toBe(true);
    });
});
