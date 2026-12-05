/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ISetListInfo } from "../../src/core/DatabaseTypes.js";
import type { ScoreBookDataModel } from "../../src/core/ScoreBookDataModel.js";
import { SetListNameDialog } from "../../src/ui/SetListNameDialog.js";
import { testPortableId } from "../portable-id.js";

const id = testPortableId;

const auftritt: ISetListInfo = {
    id: id(4), name: "Auftritt", tagId: id(40), revision: 3, memberCount: 2, groups: [],
    editable: true, managesAccess: true,
};

interface IMockDataModel {
    createSetList: ReturnType<typeof vi.fn>;
    renameSetList: ReturnType<typeof vi.fn>;
}

const createMockDataModel = (): IMockDataModel => {
    return {
        createSetList: vi.fn().mockResolvedValue({ success: true, id: id(77) }),
        renameSetList: vi.fn().mockResolvedValue({ success: true, revision: 4 }),
    };
};

const asDataModel = (model: IMockDataModel): ScoreBookDataModel => {
    return model as unknown as ScoreBookDataModel;
};

/** A handler for the callbacks the tests do not exercise. */
const noop = (): void => {
    // The dialog is only read in these cases.
};

/**
 * @param id The id of the element to look up.
 *
 * @returns That element, looked up in the document.
 */
const byId = (id: string): HTMLElement => {
    const element = document.body.querySelector<HTMLElement>(`#${id}`);
    expect(element).toBeTruthy();

    return element!;
};

/**
 * @param name The name to type into the form's name field.
 */
const typeName = (name: string): void => {
    fireEvent.input(byId("setListCreateName"), { target: { value: name } });
};

describe("SetListNameDialog", { concurrent: false }, () => {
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
     * @param model The mocked model the dialog works with.
     * @param onDone What the dialog reports after a successful creation or rename.
     * @param list The list the form renames, or undefined while it names a new one.
     *
     * @returns The rendered dialog.
     */
    const renderDialog = (model: IMockDataModel, onDone = noop, list?: ISetListInfo): RenderResult => {
        renderResult = render(
            <SetListNameDialog dataModel={asDataModel(model)} open={true} list={list} onClose={noop}
                onDone={onDone} />,
        );

        return renderResult;
    };

    it("creates the list the caller named, so it starts private", async () => {
        const model = createMockDataModel();
        const onDone = vi.fn();

        renderDialog(model, onDone);
        typeName("  Auftritt  ");
        fireEvent.click(byId("setListCreateConfirm"));

        await waitFor(() => {
            expect(model.createSetList).toHaveBeenCalledWith("Auftritt");
            expect(onDone).toHaveBeenCalledWith(id(77));
        });
    });

    it("is a small popup with one prompt and one button", () => {
        renderDialog(createMockDataModel());

        expect(document.body.textContent).toContain("Enter the name the set list is to be new:");
        expect(document.body.querySelectorAll(".dialog button")).toHaveLength(1);
        expect(byId("setListCreateConfirm").textContent).toBe("Create");
    });

    it("renames the list it was opened for and keeps its id", async () => {
        const model = createMockDataModel();
        const onDone = vi.fn();

        renderDialog(model, onDone, auftritt);
        expect((byId("setListCreateName") as HTMLInputElement).value).toBe("Auftritt");

        typeName("Zugabe");
        fireEvent.click(byId("setListCreateConfirm"));

        await waitFor(() => {
            expect(model.renameSetList).toHaveBeenCalledWith(id(4), 3, "Zugabe");
            expect(onDone).toHaveBeenCalledWith(id(4));
        });
        expect(model.createSetList).not.toHaveBeenCalled();
    });

    it("offers to rename instead of to create when a list is named", () => {
        renderDialog(createMockDataModel(), noop, auftritt);

        expect(document.body.textContent).toContain("Enter the name the set list is to be renamed:");
        expect(byId("setListCreateConfirm").textContent).toBe("Rename");
    });

    it("creates the list on Enter in the name field", async () => {
        const model = createMockDataModel();
        const onDone = vi.fn();

        renderDialog(model, onDone);
        typeName("Auftritt");
        fireEvent.keyDown(byId("setListCreateName"), { key: "Enter" });

        await waitFor(() => {
            expect(onDone).toHaveBeenCalledWith(id(77));
        });
    });

    it("keeps the button disabled while the name is empty", () => {
        const model = createMockDataModel();

        renderDialog(model);
        expect((byId("setListCreateConfirm") as HTMLButtonElement).disabled).toBe(true);

        typeName("   ");
        expect((byId("setListCreateConfirm") as HTMLButtonElement).disabled).toBe(true);

        typeName("Auftritt");
        expect((byId("setListCreateConfirm") as HTMLButtonElement).disabled).toBe(false);
        expect(model.createSetList).not.toHaveBeenCalled();
    });

    it("shows what the backend answered instead of closing", async () => {
        const model = createMockDataModel();
        const onDone = vi.fn();
        model.createSetList.mockResolvedValue({ success: false, error: "A list with that name already exists." });

        renderDialog(model, onDone);
        typeName("Auftritt");
        fireEvent.click(byId("setListCreateConfirm"));

        await waitFor(() => {
            expect(byId("setListCreateMessage").textContent).toBe("A list with that name already exists.");
        });
        expect(onDone).not.toHaveBeenCalled();
    });
});
