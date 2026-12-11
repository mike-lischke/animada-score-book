/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import type { ITag, ITagCompletion } from "../../src/components/ui/framework/TagInput.js";
import { TagPalette } from "../../src/core/TagPalette.js";
import { TagFilterBar, type IFilterGroup } from "../../src/ui/TagFilterBar.js";
import { testPortableId } from "../portable-id.js";

const id = testPortableId;

const caixa: ITag = { id: id(7), caption: "Caixa", colorIndex: 2 };
const surdo: ITag = { id: id(8), caption: "Surdo", colorIndex: 3 };

const completions: ITagCompletion[] = [
    { caption: "Caixa", tagId: id(7), owner: "Global", colorIndex: 2 },
    { caption: "Surdo", tagId: id(8), owner: "Bateria", colorIndex: 3 },
];

interface IHandlers {
    onAddTag: Mock<(groupIndex: number, tagId: ReturnType<typeof id>) => void>;
    onRemoveTag: Mock<(groupIndex: number, tagId: ReturnType<typeof id>) => void>;
    onTextChange: Mock<(groupIndex: number, text: string) => void>;
    onAddGroup: Mock<(groupIndex: number) => void>;
    onRemoveGroup: Mock<(groupIndex: number) => void>;
    onReset: Mock<() => void>;
}

interface IBarOptions {
    hasFilter?: boolean;

    /** How many scores the list holds; omit the property to model a list that is not known yet. */
    scoreCount?: number;

    /** Whether the list is still loading, which is the only case that names an unknown count. */
    countLoading?: boolean;
}

/**
 * @param tags The badges of the row.
 * @param options The properties of the row.
 * @param options.text The title text the row searches.
 * @param options.unavailableNames The tag names the catalogue no longer holds.
 *
 * @returns One row of the filter as the bar receives it.
 */
const group = (tags: ITag[], options: { text?: string; unavailableNames?: string[]; } = {}): IFilterGroup => {
    return { tags, text: options.text ?? "", unavailableNames: options.unavailableNames ?? [] };
};

/**
 * @param index The AND group of the filter to look at; the first row by default.
 *
 * @returns The field of that row.
 */
const rowField = (index = 0): HTMLElement => {
    const id = index === 0 ? "#scoreFilterGroup" : `scoreFilterGroup-${index}`;
    const field = document.body.querySelector<HTMLElement>(id);
    expect(field).toBeTruthy();

    return field!;
};

/**
 * @param index The AND group of the filter whose picker is opened; the first row by default.
 *
 * @returns The add button that leads the field.
 */
const addButton = (index = 0): HTMLButtonElement => {
    const button = rowField(index).querySelector<HTMLButtonElement>(".tag-input-add-button");
    expect(button).toBeTruthy();

    return button!;
};

/**
 * Opens the picker of a row through its add button and waits until its pills are there.
 *
 * @param index The AND group of the filter whose picker is opened; the first row by default.
 */
const openPicker = async (index = 0): Promise<void> => {
    addButton(index).click();

    await waitFor(() => {
        expect(document.querySelector(".tag-input-picker")).toBeTruthy();
    });
};

/** Lets a queued render of a state change happen, so a test can assert that nothing opens. */
const flushRender = async (): Promise<void> => {
    await new Promise((resolve) => {
        setTimeout(resolve, 20);
    });
};

describe("TagFilterBar", { concurrent: false }, () => {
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
     * @param groups The filter rows to show.
     * @param options The filter state and the score count.
     *
     * @returns The handlers the bar reports to.
     */
    const renderBar = (groups: IFilterGroup[], options: IBarOptions = {}): IHandlers => {
        const hasFilter = options.hasFilter ?? groups.length > 0;
        const scoreCount = "scoreCount" in options ? options.scoreCount : 0;
        const countLoading = options.countLoading ?? false;

        const handlers: IHandlers = {
            onAddTag: vi.fn<(groupIndex: number, tagId: ReturnType<typeof id>) => void>(),
            onRemoveTag: vi.fn<(groupIndex: number, tagId: ReturnType<typeof id>) => void>(),
            onTextChange: vi.fn<(groupIndex: number, text: string) => void>(),
            onAddGroup: vi.fn<(groupIndex: number) => void>(),
            onRemoveGroup: vi.fn<(groupIndex: number) => void>(),
            onReset: vi.fn<() => void>(),
        };

        renderResult = render(
            <TagFilterBar
                groups={groups}
                completions={completions}
                scoreCount={scoreCount}
                countLoading={countLoading}
                hasFilter={hasFilter}
                {...handlers}
            />,
        );

        return handlers;
    };

    it("offers a first row to type into even while the filter is empty", () => {
        renderBar([]);

        expect(renderResult!.container.querySelector("#scoreFilterGroup")).toBeTruthy();
    });

    it("says what the field of a row offers", () => {
        renderBar([]);

        const input = renderResult!.container.querySelector<HTMLInputElement>("#scoreFilterGroup input")!;
        expect(input.getAttribute("placeholder")).toBe("Type a filter string");
    });

    it("reports the title text typed into a row with the row it belongs to", () => {
        const handlers = renderBar([group([])]);

        const input = renderResult!.container.querySelector<HTMLInputElement>("#scoreFilterGroup input")!;
        fireEvent.input(input, { target: { value: "samba" } });

        expect(handlers.onTextChange).toHaveBeenCalledWith(0, "samba");
    });

    it("never turns the typed text into a tag", () => {
        const handlers = renderBar([group([])]);

        const input = renderResult!.container.querySelector<HTMLInputElement>("#scoreFilterGroup input")!;
        fireEvent.input(input, { target: { value: "Caixa" } });
        fireEvent.keyDown(input, { key: "Enter" });

        expect(handlers.onAddTag).not.toHaveBeenCalled();
    });

    it("leads the field with the button that opens the tag picker", () => {
        renderBar([group([])]);

        const field = rowField();
        const button = addButton();

        expect(field.firstElementChild).toBe(button);
        expect(button.getAttribute("title")).toBe("Add a tag");
    });

    it("opens the tag picker from the add button", async () => {
        renderBar([group([])]);

        await openPicker();

        expect(document.querySelectorAll(".tag-input-picker-pill")).toHaveLength(2);
    });

    it("keeps the picker one pill high while the text matches no tag", async () => {
        renderBar([group([], { text: "zzz" })]);

        await openPicker();

        expect(document.querySelectorAll(".tag-input-picker-pill")).toHaveLength(0);
        expect(document.querySelector(".tag-input-picker-empty")?.textContent).toBe("No tag matches");
    });

    it("keeps the picker closed when the field takes the focus", async () => {
        renderBar([group([])]);

        fireEvent.focusIn(rowField().querySelector<HTMLInputElement>("input")!);
        await flushRender();

        // The picker belongs to the button; a click into the text is a search.
        expect(document.querySelector(".tag-input-picker")).toBeNull();
    });

    it("closes the picker again from the same button", async () => {
        renderBar([group([])]);
        await openPicker();

        addButton().click();

        await waitFor(() => {
            expect(document.querySelector(".tag-input-picker")).toBeNull();
        });
    });

    it("says that nothing is left to pick once the row holds every tag", () => {
        renderBar([group([caixa, surdo])]);

        expect(addButton().hasAttribute("disabled")).toBe(true);
    });

    it("shows a pill in the colour of its tag", async () => {
        renderBar([group([])]);
        await openPicker();

        const pill = document.querySelector<HTMLElement>(".tag-input-picker-pill")!;
        expect(pill.classList.contains("tag-input-picker-pill-colored")).toBe(true);
        expect(pill.style.getPropertyValue("--tag-color")).toBe(TagPalette.colourAt(caixa.colorIndex!).color);
    });

    it("commits the tag a pill names", async () => {
        const handlers = renderBar([group([])]);
        await openPicker();

        const pills = document.querySelectorAll<HTMLElement>(".tag-input-picker-pill");
        pills[1].dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));

        expect(handlers.onAddTag).toHaveBeenCalledWith(0, surdo.id);
    });

    it("takes the last tag off when a delete key is pressed in the empty text", () => {
        const handlers = renderBar([group([caixa, surdo], { text: "" })]);

        const input = renderResult!.container.querySelector<HTMLInputElement>("#scoreFilterGroup input")!;
        fireEvent.keyDown(input, { key: "Backspace" });

        expect(handlers.onRemoveTag).toHaveBeenCalledWith(0, surdo.id);
    });

    it("leaves the tags alone while the row holds a text", () => {
        const handlers = renderBar([group([caixa], { text: "samba" })]);

        const input = renderResult!.container.querySelector<HTMLInputElement>("#scoreFilterGroup input")!;
        fireEvent.keyDown(input, { key: "Backspace" });

        expect(handlers.onRemoveTag).not.toHaveBeenCalled();
    });

    it("leaves a tag the row already holds out of the picker", async () => {
        renderBar([group([caixa])]);
        await openPicker();

        const pills = Array.from(document.querySelectorAll(".tag-input-picker-pill"), (pill) => {
            return pill.textContent;
        });

        expect(pills).toEqual(["Surdo"]);
    });

    it("closes the picker again when the field loses the focus", async () => {
        renderBar([group([])]);
        await openPicker();

        fireEvent.focusOut(rowField().querySelector<HTMLInputElement>("input")!);

        await waitFor(() => {
            expect(document.querySelector(".tag-input-picker")).toBeNull();
        });
    });

    it("reports the tag a chip's close button takes off", () => {
        const handlers = renderBar([group([caixa])]);

        renderResult!.container.querySelector<HTMLButtonElement>("#scoreFilterGroup .tag-input-close-button")!
            .click();

        expect(handlers.onRemoveTag).toHaveBeenCalledWith(0, caixa.id);
    });

    it("shows the rows as a plain list, without a caption between them", () => {
        renderBar([group([caixa]), group([surdo])]);

        expect(renderResult!.container.querySelectorAll(".score-filter-row")).toHaveLength(2);
        expect(renderResult!.container.querySelectorAll(".score-filter-or")).toHaveLength(0);
        expect(renderResult!.container.textContent).not.toContain("OR");
    });

    it("appends a row below the one whose button was pressed", () => {
        const handlers = renderBar([group([caixa]), group([surdo])]);

        const addButtons = renderResult!.container.querySelectorAll<HTMLButtonElement>(".score-filter-group-add");
        addButtons[0].click();

        expect(handlers.onAddGroup).toHaveBeenCalledWith(0);
    });

    it("offers a further row after a row that only searches a title", () => {
        renderBar([group([], { text: "samba" })]);

        const add = renderResult!.container.querySelector<HTMLButtonElement>(".score-filter-group-add");

        expect(add?.hasAttribute("disabled")).toBe(false);
    });

    it("removes the row whose button was pressed", () => {
        const handlers = renderBar([group([caixa]), group([surdo])]);

        const removeButtons =
            renderResult!.container.querySelectorAll<HTMLButtonElement>(".score-filter-group-remove");
        removeButtons[1].click();

        expect(handlers.onRemoveGroup).toHaveBeenCalledWith(1);
    });

    it("keeps the last row from being removed", () => {
        renderBar([group([caixa])]);

        const remove = renderResult!.container.querySelector<HTMLButtonElement>(".score-filter-group-remove");
        expect(remove?.hasAttribute("disabled")).toBe(true);
    });

    it("names the tags a row holds that the catalogue no longer offers", () => {
        renderBar([group([caixa], { unavailableNames: ["#12"] })]);

        expect(renderResult!.container.querySelector(".score-filter-missing")?.textContent)
            .toContain("Not available: #12");
    });

    it("counts the visible scores and pluralises them", () => {
        renderBar([], { scoreCount: 3 });
        expect(renderResult!.container.querySelector(".score-filter-count")?.textContent).toBe("3 scores");

        cleanup();
        renderBar([], { scoreCount: 1 });
        expect(renderResult!.container.querySelector(".score-filter-count")?.textContent).toBe("1 score");
    });

    it("says that the count is not known while the list loads", () => {
        renderBar([], { scoreCount: undefined, countLoading: true });

        expect(renderResult!.container.querySelector(".score-filter-count")?.textContent).toBe("Loading…");
    });

    it("shows no count while the list is neither loaded nor loading", () => {
        renderBar([], { scoreCount: undefined });

        expect(renderResult!.container.querySelector(".score-filter-count")).toBeNull();
    });

    it("resets the filter only while a condition is set", () => {
        const handlers = renderBar([group([caixa])]);

        renderResult!.container.querySelector<HTMLButtonElement>("#scoreFilterReset")!.click();
        expect(handlers.onReset).toHaveBeenCalledTimes(1);

        cleanup();
        renderBar([], { scoreCount: 2 });

        expect(renderResult!.container.querySelector("#scoreFilterReset")).toBeNull();
    });

    it("offers a reset while a row only searches a title", () => {
        renderBar([group([], { text: "samba" })], { hasFilter: false });

        expect(renderResult!.container.querySelector("#scoreFilterReset")).toBeTruthy();
    });

    it("offers a reset while a row holds an unavailable tag", () => {
        renderBar([group([], { unavailableNames: ["#12"] })], { hasFilter: false });

        expect(renderResult!.container.querySelector("#scoreFilterReset")).toBeTruthy();
    });
});
