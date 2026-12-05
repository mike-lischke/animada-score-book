/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import { ComboBox, type IComboBoxOption } from "../../src/components/ui/framework/ComboBox.js";
import { UIIcon } from "../../src/components/ui/framework/UIIcon.js";

const options: IComboBoxOption[] = [
    { id: "", caption: "None (no admin)", icon: UIIcon.AccountOff },
    { id: "1", caption: "Administrator", description: "admin@example.com" },
    { id: "2", caption: "Editor", description: "editor@example.com" },
];

interface IHandlers {
    onSelect: Mock<(option: IComboBoxOption) => void>;
    onClear?: Mock<() => void>;
    /** Counts the key presses that reached a container around the field. */
    onOuterKeyDown: Mock<() => void>;
}

const field = (): HTMLInputElement => {
    const input = document.body.querySelector<HTMLInputElement>(".combo-box-field");
    expect(input).toBeTruthy();

    return input!;
};

const list = (): HTMLElement | null => {
    return document.body.querySelector<HTMLElement>(".combo-box-list");
};

const captions = (): string[] => {
    return Array.from(document.body.querySelectorAll<HTMLElement>(".combo-box-option-caption"), (entry) => {
        return entry.textContent;
    });
};

/**
 * @param entries The options the field offers.
 * @param withClear Whether the field offers the button that empties it.
 *
 * @returns The handlers the rendered field reports to.
 */
const renderComboBox = (entries: IComboBoxOption[] = options, withClear = false): IHandlers => {
    const handlers: IHandlers = {
        onSelect: vi.fn<(option: IComboBoxOption) => void>(),
        onOuterKeyDown: vi.fn<() => void>(),
    };

    if (withClear) {
        handlers.onClear = vi.fn<() => void>();
    }

    render(
        <div onKeyDown={handlers.onOuterKeyDown}>
            <ComboBox label="Admin" placeholder="Search a user…" icon={UIIcon.Search} options={entries}
                optionIcon={UIIcon.Add} onSelect={handlers.onSelect} onClear={handlers.onClear} />
        </div>,
    );

    return handlers;
};

/** Focuses the field and waits until its list is there. */
const openList = async (): Promise<void> => {
    // The component listens to the bubbling focus event, as Preact delivers `onFocus`.
    fireEvent.focusIn(field());

    expect(field().getAttribute("aria-expanded")).toBe("true");

    await waitFor(() => {
        expect(list()).toBeTruthy();
    });
};

// ---------------------------------------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------------------------------------

describe("ComboBox", { concurrent: false }, () => {
    let rendered: RenderResult | null = null;

    beforeEach(() => {
        rendered = null;
    });

    afterEach(() => {
        rendered?.unmount();
        cleanup();
        rendered = null;
    });

    it("keeps its list closed until the field takes the focus", async () => {
        renderComboBox();

        expect(list()).toBeNull();
        expect(field().getAttribute("aria-expanded")).toBe("false");

        await openList();

        expect(captions()).toEqual(["None (no admin)", "Administrator", "Editor"]);
        expect(document.body.textContent).toContain("admin@example.com");
        expect(field().getAttribute("aria-expanded")).toBe("true");
    });

    it("narrows the list to the entries the text matches", async () => {
        renderComboBox();
        await openList();

        // The name and the address of an entry both count as a match.
        fireEvent.input(field(), { target: { value: "edit" } });
        expect(captions()).toEqual(["Editor"]);

        fireEvent.input(field(), { target: { value: "admin@example" } });
        expect(captions()).toEqual(["Administrator"]);

        // The search ignores the case of what was typed.
        fireEvent.input(field(), { target: { value: "NONE" } });
        expect(captions()).toEqual(["None (no admin)"]);
    });

    it("says so when the text matches nothing", async () => {
        renderComboBox();
        await openList();

        fireEvent.input(field(), { target: { value: "zzz" } });

        expect(captions()).toEqual([]);
        expect(document.body.querySelector(".combo-box-empty")?.textContent).toBe("No match.");
    });

    it("reports the entry that was pressed and empties the field again", async () => {
        const handlers = renderComboBox();
        await openList();

        fireEvent.input(field(), { target: { value: "edit" } });
        document.body.querySelector<HTMLElement>(".combo-box-option")!
            .dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));

        expect(handlers.onSelect).toHaveBeenCalledWith(options[2]);

        await waitFor(() => {
            expect(field().value).toBe("");
            expect(list()).toBeNull();
        });
    });

    it("walks the list with the arrow keys and takes the entry with Enter", async () => {
        const handlers = renderComboBox();
        await openList();

        fireEvent.keyDown(field(), { key: "ArrowDown" });
        fireEvent.keyDown(field(), { key: "ArrowDown" });

        expect(document.body.querySelector(".combo-box-option.is-active")?.textContent).toContain("Administrator");

        fireEvent.keyDown(field(), { key: "ArrowDown" });

        const active = document.body.querySelector(".combo-box-option.is-active");
        expect(active?.textContent).toContain("Editor");
        expect(field().getAttribute("aria-activedescendant")).toBeTruthy();

        fireEvent.keyDown(field(), { key: "Enter" });

        expect(handlers.onSelect).toHaveBeenCalledWith(options[2]);
    });

    it("takes the first match when Enter is pressed without walking", async () => {
        const handlers = renderComboBox();
        await openList();

        fireEvent.input(field(), { target: { value: "r" } });
        expect(captions()).toEqual(["Administrator", "Editor"]);

        fireEvent.keyDown(field(), { key: "Enter" });

        expect(handlers.onSelect).toHaveBeenCalledWith(options[1]);
    });

    it("keeps the Enter that takes an entry away from a container around it", async () => {
        const handlers = renderComboBox();
        await openList();

        fireEvent.keyDown(field(), { key: "Enter" });

        expect(handlers.onSelect).toHaveBeenCalledTimes(1);
        expect(handlers.onOuterKeyDown).not.toHaveBeenCalled();
    });

    it("closes the list on Escape without closing what is around it", async () => {
        const handlers = renderComboBox();
        await openList();

        fireEvent.keyDown(field(), { key: "Escape" });

        await waitFor(() => {
            expect(list()).toBeNull();
        });

        expect(handlers.onOuterKeyDown).not.toHaveBeenCalled();
        expect(field().getAttribute("aria-expanded")).toBe("false");
    });

    it("closes the list on Tab, so the focus can move on", async () => {
        renderComboBox();
        await openList();

        fireEvent.keyDown(field(), { key: "Tab" });

        await waitFor(() => {
            expect(list()).toBeNull();
        });
    });

    it("offers the button that empties the field only where there is something to clear", async () => {
        renderComboBox();
        await openList();

        expect(document.body.querySelector(".combo-box-clear")).toBeNull();

        cleanup();

        const handlers = renderComboBox(options, true);

        document.body.querySelector<HTMLElement>(".combo-box-clear")!.click();

        expect(handlers.onClear).toHaveBeenCalledTimes(1);
    });

    it("draws the leading and the trailing glyph of its entries", async () => {
        renderComboBox();
        await openList();

        const entries = document.body.querySelectorAll(".combo-box-option");

        expect(entries[0].querySelector(".combo-box-option-icon")).toBeTruthy();
        expect(entries[1].querySelector(".combo-box-option-icon")).toBeNull();
        expect(entries[1].querySelector(".combo-box-option-trail")).toBeTruthy();
    });
});
