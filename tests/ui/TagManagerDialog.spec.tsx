/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/preact";
import { createRef } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { IGroupRow, IUserInfo, ScoreBookDataModel } from "../../src/core/ScoreBookDataModel.js";
import type { ITagInfo, ITagOwnerScope } from "../../src/core/types/tags.js";
import { Language } from "../../src/i18n/Language.js";
import { Messages } from "../../src/i18n/Messages.js";
import { TagManagerDialog } from "../../src/ui/TagManagerDialog.js";
import { instrumentIdOf } from "../instrument-ids.js";
import { testPortableId } from "../portable-id.js";

const id = testPortableId;

const bateriaGroupId = id(10);
const worldGroupId = id(2);

const tagCatalogue: ITagInfo[] = [
    {
        id: id(1), name: "Caixa", colorIndex: 1, groupId: bateriaGroupId, groupName: "Bateria", editable: true,
        assignable: true, usageCount: 3, sharedGroupIds: [worldGroupId],
    },
    {
        id: id(2), name: "Surdo", colorIndex: 2, instrumentId: instrumentIdOf("7"), editable: true, assignable: true,
        usageCount: 0, sharedGroupIds: [],
    },
];

const createGroup = (groupId: ReturnType<typeof id>, name: string): IGroupRow => {
    return {
        id: groupId,
        name,
        description: "",
        colorIndex: 0,
        adminId: null,
        hasPassword: false,
        lastLogin: null,
        createdAt: "",
    };
};

const groupRows: IGroupRow[] = [
    createGroup(bateriaGroupId, "Bateria"),
    createGroup(worldGroupId, "World"),
];

const scopes: ITagOwnerScope[] = [
    { userId: id(50), name: "Private (you)" },
    { groupId: bateriaGroupId, name: "Bateria" },
    { groupId: worldGroupId, name: "World" },
];

const account: IUserInfo = {
    id: id(50),
    email: "ada@example.com",
    displayName: "Ada",
    isAdmin: true,
};

interface IMockDataModel {
    tags: ITagInfo[];
    tagOwnerScopes: ITagOwnerScope[];
    user: IUserInfo;
    reloadTags: ReturnType<typeof vi.fn>;
    listGroups: ReturnType<typeof vi.fn>;
    createTag: ReturnType<typeof vi.fn>;
    updateTag: ReturnType<typeof vi.fn>;
    deleteTag: ReturnType<typeof vi.fn>;
}

const createMockDataModel = (): IMockDataModel => {
    return {
        tags: tagCatalogue,
        tagOwnerScopes: scopes,
        user: account,
        reloadTags: vi.fn().mockResolvedValue(undefined),
        listGroups: vi.fn().mockResolvedValue(groupRows),
        createTag: vi.fn().mockResolvedValue(tagCatalogue[0]),
        updateTag: vi.fn().mockResolvedValue(tagCatalogue[0]),
        deleteTag: vi.fn().mockResolvedValue(undefined),
    };
};

const asDataModel = (model: IMockDataModel): ScoreBookDataModel => {
    return model as unknown as ScoreBookDataModel;
};

/**
 * @param selector The selector to look up.
 *
 * @returns That element, looked up in the document.
 */
const bySelector = (selector: string): HTMLElement => {
    const element = document.body.querySelector<HTMLElement>(selector);
    expect(element).toBeTruthy();

    return element!;
};

describe("TagManagerDialog", { concurrent: false }, () => {
    let renderResult: RenderResult | null;

    beforeEach(() => {
        renderResult = null;

        // jsdom does not implement the popover API, through which a menu entry closes the owner picker.
        Object.defineProperty(HTMLElement.prototype, "hidePopover", {
            value: (): void => {
                // Nothing to do.
            },
            configurable: true,
        });
    });

    afterEach(() => {
        renderResult?.unmount();
        cleanup();
        renderResult = null;
    });

    /**
     * Opens the dialog on a mocked model and waits until its list is loaded.
     *
     * @param model The mocked model the dialog works with.
     */
    const openDialog = async (model: IMockDataModel): Promise<void> => {
        const ref = createRef<TagManagerDialog>();

        renderResult = render(<TagManagerDialog ref={ref} dataModel={asDataModel(model)} />);
        ref.current!.open();

        await waitFor(() => {
            expect(document.body.querySelectorAll(".tag-manager-row").length).toBe(2);
        });
    };

    it("lists the tags with their owner, usage and audience", async () => {
        await openDialog(createMockDataModel());

        const row = bySelector(`.tag-manager-row[data-tag-id="${id(1)}"]`);

        expect(row.textContent).toContain("Caixa");
        expect(row.textContent).toContain("Bateria · 3 scores · shared with World");
    });

    it("does not offer to delete an instrument tag", async () => {
        await openDialog(createMockDataModel());

        const instrumentRow = bySelector(`.tag-manager-row[data-tag-id="${id(2)}"]`);

        expect(instrumentRow.querySelector("button[title='Delete tag']")).toBeNull();
        expect(instrumentRow.querySelector("button[title='Edit tag']")).not.toBeNull();
    });

    it("keeps the tags the installation maintains in their own section", async () => {
        await openDialog(createMockDataModel());

        const cards = Array.from(document.body.querySelectorAll(".tag-manager-card"));
        const titles = cards.map((card) => {
            return card.querySelector(".tag-manager-card-title")?.textContent;
        });

        expect(titles).toEqual(["Tag vocabulary", "System tags"]);
        expect(cards[1].querySelector(`.tag-manager-row[data-tag-id="${id(2)}"]`)).not.toBeNull();
        expect(cards[1].querySelector("#tagManagerAdd")).toBeNull();
    });

    it("does not offer to change the owner of an instrument tag", async () => {
        await openDialog(createMockDataModel());

        fireEvent.click(bySelector(`.tag-manager-row[data-tag-id="${id(2)}"] button[title='Edit tag']`));

        await waitFor(() => {
            expect(document.body.querySelector("#tagManagerOwner")).toBeNull();
            expect(document.body.querySelector("#tagManagerShares")).not.toBeNull();
        });
    });

    it("moves a tag to the owner the form picks", async () => {
        const model = createMockDataModel();

        await openDialog(model);
        fireEvent.click(bySelector(`.tag-manager-row[data-tag-id="${id(1)}"] button[title='Edit tag']`));
        fireEvent.click(bySelector("#tagManagerOwner button"));

        const accountEntry = Array.from(document.body.querySelectorAll<HTMLAnchorElement>("#tagManagerOwner a"))
            .find((entry) => {
                return entry.textContent === "Private (you)";
            });
        fireEvent.click(accountEntry!);
        fireEvent.click(bySelector("#tagManagerSubmit"));

        await waitFor(() => {
            expect(model.updateTag).toHaveBeenCalledWith(id(1), "Caixa", 1, [worldGroupId], { userId: account.id });
        });
    });

    it("starts a new tag in the account that creates it", async () => {
        await openDialog(createMockDataModel());

        fireEvent.click(bySelector("#tagManagerAdd"));

        await waitFor(() => {
            expect(bySelector("#tagManagerOwner button").textContent).toBe("Private (you)");
        });
    });

    it("names the private scope in the active language", async () => {
        Messages.setLanguage(Language.German);

        try {
            await openDialog(createMockDataModel());

            fireEvent.click(bySelector("#tagManagerAdd"));

            await waitFor(() => {
                expect(bySelector("#tagManagerOwner button").textContent).toBe("Privat (du)");
            });
        } finally {
            Messages.setLanguage(Language.English);
        }
    });

    it("hides the owner picker when the account may not choose an owner", async () => {
        const model = createMockDataModel();
        model.tagOwnerScopes = [];

        await openDialog(model);
        fireEvent.click(bySelector(`.tag-manager-row[data-tag-id="${id(1)}"] button[title='Edit tag']`));

        await waitFor(() => {
            expect(document.body.querySelector("#tagManagerOwner")).toBeNull();
            expect(document.body.querySelector("#tagManagerShares")).not.toBeNull();
        });
    });

    it("creates a tag with the name, colour and owner scope of the form", async () => {
        const model = createMockDataModel();

        await openDialog(model);
        fireEvent.click(bySelector("#tagManagerAdd"));
        fireEvent.input(bySelector("#tagManagerForm input"), { target: { value: "  Ensaio  " } });
        fireEvent.click(bySelector("button[aria-label='dark-teal']"));
        fireEvent.click(bySelector("#tagManagerSubmit"));

        await waitFor(() => {
            expect(model.createTag).toHaveBeenCalledWith("Ensaio", { userId: account.id }, 2, []);
        });
    });

    it("saves a tag with the audience the form holds", async () => {
        const model = createMockDataModel();

        await openDialog(model);
        fireEvent.click(bySelector(`.tag-manager-row[data-tag-id="${id(1)}"] button[title='Edit tag']`));
        fireEvent.input(bySelector("#tagManagerForm input"), { target: { value: "Caixa Grande" } });
        fireEvent.click(bySelector("#tagManagerSubmit"));

        await waitFor(() => {
            expect(model.updateTag).toHaveBeenCalledWith(id(1), "Caixa Grande", 1, [worldGroupId], undefined);
        });
    });

    it("deletes a tag once the confirmation accepted", async () => {
        const model = createMockDataModel();

        await openDialog(model);
        fireEvent.click(bySelector(`.tag-manager-row[data-tag-id="${id(1)}"] button[title='Delete tag']`));

        await waitFor(() => {
            expect(document.body.querySelector("#accept")).not.toBeNull();
        });

        fireEvent.click(bySelector("#accept"));

        await waitFor(() => {
            expect(model.deleteTag).toHaveBeenCalledWith(id(1));
        });
    });
});
