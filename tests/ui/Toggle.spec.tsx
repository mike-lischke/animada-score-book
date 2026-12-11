/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { cleanup, fireEvent, render, type RenderResult } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CheckState, Toggle } from "../../src/components/ui/framework/Toggle.js";

describe("Toggle", { concurrent: false }, () => {
    let renderResult: RenderResult | null;

    beforeEach(() => {
        renderResult = null;
    });

    afterEach(() => {
        renderResult?.unmount();
        cleanup();
        renderResult = null;
    });

    it("names the control with its aria label and shows the checked state", () => {
        renderResult = render(
            <Toggle id="copyBars" checkState={CheckState.Checked} ariaLabel="Copy the preceding bar" title="Copy" />,
        );

        const input = document.body.querySelector<HTMLInputElement>("#copyBars")!;

        expect(input.getAttribute("aria-label")).toBe("Copy the preceding bar");
        expect(input.title).toBe("Copy");
        expect(input.checked).toBe(true);
    });

    it("reports the new state when the user flips it", () => {
        const onChange = vi.fn();
        renderResult = render(<Toggle id="copyBars" onChange={onChange} />);

        fireEvent.click(document.body.querySelector("#copyBars")!);

        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange.mock.calls[0][1]).toBe(CheckState.Checked);
    });

    it("keeps the aria label on the input when it renders icons inside a label", () => {
        renderResult = render(
            <Toggle id="copyBars" ariaLabel="Copy the preceding bar" uncheckedIcon={<span class="icon" />} />,
        );

        const wrapper = document.body.querySelector("label.toggle")!;
        const input = wrapper.querySelector<HTMLInputElement>("#copyBars")!;

        expect(input.getAttribute("aria-label")).toBe("Copy the preceding bar");
    });
});
