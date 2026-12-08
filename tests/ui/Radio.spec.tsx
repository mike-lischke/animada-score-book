/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { cleanup, fireEvent, render, type RenderResult } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Radio } from "../../src/components/ui/framework/Radio.js";

describe("Radio", { concurrent: false }, () => {
    let renderResult: RenderResult | null;

    beforeEach(() => {
        renderResult = null;
    });

    afterEach(() => {
        renderResult?.unmount();
        cleanup();
        renderResult = null;
    });

    /**
     * @param onChange The handler the button reports to.
     *
     * @returns The rendered radio button.
     */
    const renderRadio = (onChange = vi.fn()): { input: HTMLInputElement; } => {
        renderResult = render(
            <Radio name="theme" checked={false} ariaLabel="Light" onChange={onChange} />,
        );

        return { input: renderResult.container.querySelector<HTMLInputElement>("input[type='radio']")! };
    };

    it("renders a radio button of the framework in its group", () => {
        const { input } = renderRadio();

        expect(input.type).toBe("radio");
        expect(input.name).toBe("theme");
        expect(input.classList.contains("radio")).toBe(true);
        expect(input.getAttribute("aria-label")).toBe("Light");
    });

    it("reports that the pick chose the button", () => {
        const onChange = vi.fn();
        const { input } = renderRadio(onChange);

        fireEvent.click(input);

        expect(onChange).toHaveBeenCalledWith(true);
    });
});
