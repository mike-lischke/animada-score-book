/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import type { IScoreListEntry, ISetListInfo, ISetListOrder } from "../../src/core/DatabaseTypes.js";
import { ScoreLineupStatus, SetListEntryKind } from "../../src/core/DatabaseTypes.js";
import {
    ScoreBookChangeReason, ScoreBookDataModel, ScoreQueryResult, SbDmEntityType, type ISbDmInstrument, type ISbDmScore,
    type IScoreQueryOutcome,
} from "../../src/core/ScoreBookDataModel.js";
import type { ITagCombination, ITagInfo, ITagOwnerScope } from "../../src/core/types/tags.js";
import { ScoreLibrary } from "../../src/ui/ScoreLibrary.js";
import { requisitions } from "../../src/supplement/Requisitions.js";
import { instrumentIdOf } from "../instrument-ids.js";
import { testPortableId } from "../portable-id.js";

const portableId = testPortableId;

/** What a successful score-list query answers, so a test can override it per case. */
const appliedOutcome: IScoreQueryOutcome = { result: ScoreQueryResult.Applied, ignoredTagIds: [] };

interface IMockDataModel {
    scores: ISbDmScore[];
    tags: ITagInfo[];
    instruments: ISbDmInstrument[];
    setLists: ISetListInfo[];
    readableScoreCount: number;
    tagOwnerScopes: ITagOwnerScope[];
    canCreateSetLists: boolean;
    user?: { isAdmin: boolean };
    queryScores: Mock<(combination: ITagCombination,
        setListId?: ReturnType<typeof portableId>) => Promise<IScoreQueryOutcome>>;
    assignTag: ReturnType<typeof vi.fn>;
    unassignTag: ReturnType<typeof vi.fn>;
    loadSetListScores: ReturnType<typeof vi.fn>;
    reloadSetLists: ReturnType<typeof vi.fn>;
    reorderSetList: ReturnType<typeof vi.fn>;
    saveSetListEntry: ReturnType<typeof vi.fn>;
    createSetList: ReturnType<typeof vi.fn>;
    listShareGroups: ReturnType<typeof vi.fn>;
}

const caixaTag: ITagInfo = {
    id: portableId(7), name: "Caixa", colorIndex: 2, editable: true, assignable: true, usageCount: 0,
};

const instrumentTag: ITagInfo = {
    id: portableId(9), name: "Surdo", colorIndex: 2, instrumentId: instrumentIdOf("7"), editable: true,
    assignable: true, usageCount: 0,
};

const competitionTag: ITagInfo = {
    id: portableId(10), name: "Wettkampf", colorIndex: 4, groupId: portableId(10), groupName: "Bateria", editable: true,
    assignable: true, usageCount: 0,
};

const demoTag: ITagInfo = {
    id: portableId(8), name: "Demo Score", colorIndex: 1, editable: false,
    assignable: false, usageCount: 0,
};

const createMockDataModel = (tags: ITagInfo[] = [], scores: ISbDmScore[] = []): IMockDataModel => {
    return {
        scores,
        tags,
        instruments: [],
        setLists: [],
        readableScoreCount: scores.length,
        tagOwnerScopes: [{ name: "Bateria", groupId: portableId(10) }],
        canCreateSetLists: true,
        queryScores: vi.fn<(combination: ITagCombination,
            setListId?: ReturnType<typeof portableId>) => Promise<IScoreQueryOutcome>>()
            .mockResolvedValue(appliedOutcome),
        assignTag: vi.fn().mockResolvedValue(true),
        unassignTag: vi.fn().mockResolvedValue(true),
        loadSetListScores: vi.fn().mockResolvedValue(createListOrder([])),
        reloadSetLists: vi.fn().mockResolvedValue(undefined),
        reorderSetList: vi.fn().mockResolvedValue({ success: true, revision: 2 }),
        saveSetListEntry: vi.fn().mockResolvedValue(true),
        createSetList: vi.fn().mockResolvedValue({ success: true, id: portableId(4), revision: 1 }),
        listShareGroups: vi.fn().mockResolvedValue([{ id: portableId(10), name: "Bateria" }]),
    };
};

/**
 * @param id The score id.
 * @param name The score name.
 * @param tagIds The tags of the score.
 *
 * @returns A score entry as the model hands it to the overview.
 */
const createScore = (id: number, name: string,
    tagIds: Array<ReturnType<typeof portableId>> = []): ISbDmScore => {
    return {
        type: SbDmEntityType.Score,
        id: portableId(id),
        name,
        content: "",
        tagIds,
        state: { initialized: true, expanded: true, expandedOnce: true, isLeaf: true },
    };
};

/**
 * @param id The list id.
 * @param name The list name.
 * @param memberCount How many members the caller may read.
 * @param editable Whether the caller may change the list, which also lets them manage its access.
 *
 * @returns A set list as the selector receives it.
 */
const createSetList = (id: number, name: string, memberCount: number, editable = true): ISetListInfo => {
    const listId = portableId(id);

    return {
        id: listId, name, tagId: portableId(40 + id), revision: 1, memberCount, groups: [], editable,
        managesAccess: editable,
    };
};

/**
 * @param id The score id.
 * @param name The score name.
 *
 * @returns A score entry as the set-list membership loader returns it.
 */
const createMember = (id: number, name: string): IScoreListEntry => {
    return {
        id: portableId(id),
        name,
        tagIds: [portableId(44)],
        lineup: { status: ScoreLineupStatus.Unreadable, tracks: [] },
        meta: {},
        perm: { isOwner: false, canRead: true, canWrite: false, isWorld: false, groupIds: [] },
    };
};

/**
 * @param members The score rows the list holds.
 *
 * @returns What the set-list membership loader answers: the rows, no elements between them and their order.
 */
const createListOrder = (members: IScoreListEntry[]): ISetListOrder => {
    return {
        scores: members,
        elements: [],
        order: members.map((member) => {
            return { kind: SetListEntryKind.Score, id: member.id };
        }),
    };
};

/**
 * @param model The mocked model the library works with.
 *
 * @returns The model as the property type the library expects.
 */
const asDataModel = (model: IMockDataModel): ScoreBookDataModel => {
    return model as unknown as ScoreBookDataModel;
};

/**
 * @returns The dialog the library renders into, which the portal keeps beside the app content.
 */
const libraryDialog = (): HTMLElement => {
    const dialog = document.body.querySelector<HTMLElement>("#scoreLibraryDialog");
    expect(dialog).toBeTruthy();

    return dialog!;
};

/**
 * @param index The AND group of the filter to look at; 0 is the first row.
 *
 * @returns The tag input of that group.
 */
const filterGroup = (index = 0): HTMLElement => {
    const id = index === 0 ? "#scoreFilterGroup" : `#scoreFilterGroup-${index}`;
    const group = document.body.querySelector<HTMLElement>(id);
    expect(group).toBeTruthy();

    return group!;
};

/**
 * @param index The AND group of the filter to look at.
 *
 * @returns The text field of that group, looked up afresh: adding a chip re-creates the field.
 */
const filterField = (index = 0): HTMLInputElement => {
    const field = filterGroup(index).querySelector<HTMLInputElement>("input");
    expect(field).toBeTruthy();

    return field!;
};

/**
 * Picks a tag from the picker a filter row offers and waits until the row shows it.
 *
 * @param name The name of the tag to pick.
 * @param index The AND group of the filter to pick it in; the first row by default.
 */
const commitTag = async (name: string, index = 0): Promise<void> => {
    // A picker that a previous pick left open is closed first, so the pills that follow belong to this row alone.
    document.querySelectorAll<HTMLInputElement>(".tag-input-inline input").forEach((input) => {
        fireEvent.focusOut(input);
    });

    filterGroup(index).querySelector<HTMLButtonElement>(".tag-input-add-button")!.click();

    const pill = await waitFor(() => {
        const found = Array.from(document.querySelectorAll<HTMLElement>(".tag-input-picker-pill"))
            .find((candidate) => {
                return candidate.textContent.startsWith(name);
            });
        expect(found).toBeTruthy();

        return found!;
    });

    pill.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));

    await waitFor(() => {
        expect(filterGroup(index).textContent).toContain(name);
    });
};

/**
 * Types a text into a row of the filter, which searches the score titles.
 *
 * @param text The text to type.
 * @param index The AND group of the filter to type into; the first row by default.
 */
const typeFilterText = (text: string, index = 0): void => {
    fireEvent.input(filterField(index), { target: { value: text } });
};

/**
 * Switches a card's tag editing on, which is what makes its tag chips editable.
 *
 * @param index The position of the card in the list; the first card by default.
 */
const enterCardEdit = async (index = 0): Promise<void> => {
    const edit = await waitFor(() => {
        const button = document.body.querySelectorAll<HTMLElement>(".edit-switch")[index];
        expect(button).toBeTruthy();

        return button;
    });

    fireEvent.click(edit);

    await waitFor(() => {
        expect(edit.classList.contains("is-active")).toBe(true);
    });
};

describe("ScoreLibrary", { concurrent: false }, () => {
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
     * @param model The mocked model the library works with.
     * @param open Whether the library shows as an open dialog.
     * @param onAction The action handler the library reports its score actions to.
     *
     * @returns The rendered library, whose dialog is open by default.
     */
    const renderLibrary = (model: IMockDataModel, open = true,
        onAction?: (
            action: string,
            score?: ISbDmScore,
            tagIds?: Array<ReturnType<typeof portableId>>,
        ) => Promise<boolean>,
    ): RenderResult => {
        renderResult = render(
            <ScoreLibrary dataModel={asDataModel(model)} open={open} onAction={onAction} />,
        );

        return renderResult;
    };

    it("says the library is empty when there are no scores yet", async () => {
        const model = createMockDataModel();

        renderLibrary(model);

        await waitFor(() => {
            expect(libraryDialog().textContent).toContain("The library holds no scores yet.");
        });
    });

    it("filters the cached scores with a completion tag and names the filtered empty state", async () => {
        const model = createMockDataModel([caixaTag]);

        renderLibrary(model);

        await waitFor(() => {
            filterGroup();
        });
        await commitTag("Caixa");

        // The collection is read once when the dialog opens; the filter works on that answer.
        expect(model.queryScores).toHaveBeenCalledTimes(1);
        expect(model.queryScores).toHaveBeenCalledWith({ groups: [] });
        await waitFor(() => {
            expect(libraryDialog().textContent).toContain("No score matches the selected tags.");
        });
    });

    it("takes a tag off the filter again", async () => {
        const model = createMockDataModel([caixaTag]);

        renderLibrary(model);

        await waitFor(() => {
            filterGroup();
        });
        await commitTag("Caixa");

        const closeButton = document.body.querySelector<HTMLButtonElement>(".tag-input-close-button");
        expect(closeButton).toBeTruthy();

        closeButton!.click();

        await waitFor(() => {
            expect(model.queryScores).toHaveBeenLastCalledWith({ groups: [] });
        });
    });

    it("starts a new score with the assignable tags of the active filter", async () => {
        const model = createMockDataModel([caixaTag, instrumentTag, demoTag]);
        const onAction = vi.fn().mockResolvedValue(true);

        renderLibrary(model, true, onAction);

        await waitFor(() => {
            filterGroup();
        });
        await commitTag("Caixa");
        await commitTag("Surdo");
        await commitTag("Demo Score");

        const newScoreButton = document.body.querySelector<HTMLButtonElement>("#scoreListNewScore");
        expect(newScoreButton).toBeTruthy();

        newScoreButton!.click();

        await waitFor(() => {
            // The instrument tag follows the tracks the new score starts with, so it is never passed by hand.
            expect(onAction).toHaveBeenCalledWith("new", undefined, [portableId(7)]);
        });
    });

    it("offers no bulk permission selection to non-administrators", async () => {
        const model = createMockDataModel([], [createScore(1, "Surdo")]);

        renderLibrary(model);

        await waitFor(() => {
            filterGroup();
        });

        expect(document.body.querySelector("#scoreListPermissions")).toBeNull();
    });

    it("lets an administrator select several scores for a bulk permission change", async () => {
        const model = createMockDataModel([], [createScore(1, "Surdo"), createScore(2, "Caixa")]);
        model.user = { isAdmin: true };

        renderLibrary(model);

        const toggle = await waitFor(() => {
            const button = document.body.querySelector<HTMLButtonElement>("#scoreListPermissions");
            expect(button).toBeTruthy();

            return button!;
        });

        fireEvent.click(toggle);

        let checkboxes: HTMLInputElement[] = [];
        await waitFor(() => {
            checkboxes = Array.from(document.body.querySelectorAll<HTMLInputElement>(".score-card-select"));
            expect(checkboxes.length).toBe(2);
        });

        expect(document.body.querySelector("#bulkPermissionBar")).toBeTruthy();
        expect(document.body.querySelector<HTMLButtonElement>("#bulkPermissionEdit")!.disabled).toBe(true);

        fireEvent.click(checkboxes[0]);

        await waitFor(() => {
            expect(document.body.querySelector(".bulk-permission-count")?.textContent).toBe("1 score selected");
            expect(document.body.querySelector<HTMLButtonElement>("#bulkPermissionEdit")!.disabled).toBe(false);
        });

        fireEvent.click(checkboxes[1]);

        await waitFor(() => {
            expect(document.body.querySelector(".bulk-permission-count")?.textContent).toBe("2 scores selected");
            expect(document.body.querySelector<HTMLButtonElement>("#bulkPermissionSelectAll")!.disabled).toBe(true);
        });

        fireEvent.click(document.body.querySelector("#bulkPermissionClear")!);

        await waitFor(() => {
            expect(document.body.querySelector(".bulk-permission-count")?.textContent).toBe("0 scores selected");
            expect(document.body.querySelector<HTMLButtonElement>("#bulkPermissionEdit")!.disabled).toBe(true);
        });
    });

    it("never turns the free text of a row into a tag", async () => {
        const model = createMockDataModel([caixaTag]);

        renderLibrary(model);

        await waitFor(() => {
            filterGroup();
        });

        const input = filterField();
        fireEvent.input(input, { target: { value: "Tamborim" } });
        fireEvent.keyDown(input, { key: "Enter" });

        expect(document.body.querySelector("#scoreFilterGroup .tag-input-tag")).toBeNull();
        await waitFor(() => {
            expect(libraryDialog().textContent).toContain("No score matches the selected tags.");
        });
        expect(model.queryScores).toHaveBeenCalledTimes(1);
    });

    it("shows the library only while it is open", async () => {
        const model = createMockDataModel();

        renderLibrary(model);

        await waitFor(() => {
            expect(document.body.querySelector("#scoreLibraryDialog")).toBeTruthy();
        });

        renderResult!.rerender(
            <ScoreLibrary dataModel={asDataModel(model)} open={false} />,
        );

        await waitFor(() => {
            expect(document.body.querySelector("#scoreLibraryDialog")).toBeNull();
        });
    });

    it("keeps the tag filter while the library is closed and reads the collection again on reopening", async () => {
        const model = createMockDataModel([caixaTag]);

        renderLibrary(model);

        await waitFor(() => {
            filterGroup();
        });
        await commitTag("Caixa");
        expect(model.queryScores).toHaveBeenCalledTimes(1);

        renderResult!.rerender(
            <ScoreLibrary dataModel={asDataModel(model)} open={false} />,
        );
        await waitFor(() => {
            expect(document.body.querySelector("#scoreLibraryDialog")).toBeNull();
        });

        renderResult!.rerender(
            <ScoreLibrary dataModel={asDataModel(model)} open={true} />,
        );

        await waitFor(() => {
            expect(libraryDialog().textContent).toContain("Caixa");
        });

        // The reopened dialog reads the collection once, and the filter runs on that answer again.
        await waitFor(() => {
            expect(model.queryScores).toHaveBeenCalledTimes(2);
        });
        expect(model.queryScores).toHaveBeenLastCalledWith({ groups: [] });
    });

    it("keeps an open lineup open when the list changes", async () => {
        const surdo = createScore(1, "Surdo");
        const model = createMockDataModel([], [surdo, createScore(2, "Caixa")]);

        renderLibrary(model);

        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(2);
        });

        document.body.querySelector<HTMLButtonElement>(".score-card .score-card-lineup-toggle")!.click();
        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card-lineup")).toHaveLength(1);
        });

        await requisitions.execute("scoreEntryUpdated", surdo);

        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card-lineup")).toHaveLength(1);
        });
    });

    it("shows a score that a refresh brought in while it is open", async () => {
        const model = createMockDataModel([], [createScore(1, "Surdo")]);

        renderLibrary(model);

        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(1);
        });

        // An import stores the score and has the list queried again, so the collection hears about a new answer.
        model.scores = [createScore(1, "Surdo"), createScore(2, "Samba")];
        await requisitions.execute("scoreBookLoaded", ScoreBookChangeReason.LibraryRefreshed);

        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(2);
        });
        expect(document.body.querySelector("#scoreCardsHost")?.textContent).toContain("Samba");
    });

    it("keeps instrument tags out of the card chips", async () => {
        const model = createMockDataModel([instrumentTag, competitionTag],
            [createScore(1, "Surdo", [instrumentTag.id, competitionTag.id])]);

        renderLibrary(model);

        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(1);
        });

        const chips = document.body.querySelector(".score-card-tags");
        expect(chips?.textContent).toContain("Wettkampf");
        expect(chips?.textContent).not.toContain("Surdo");
    });

    it("keeps the card tags read-only until the card's edit mode is switched on", async () => {
        const model = createMockDataModel([competitionTag], [createScore(1, "Samba", [competitionTag.id])]);

        renderLibrary(model);

        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(1);
        });

        expect(document.body.querySelector(".score-card-tags .tag-input-field")).toBeNull();
        expect(document.body.querySelector(".score-card-tags .tag-input-close-button")).toBeNull();
        expect(document.body.querySelector(".edit-switch")?.classList.contains("is-active")).toBe(false);

        await enterCardEdit();

        expect(document.body.querySelector(".score-card-tags .tag-input-field")).toBeTruthy();
    });

    it("moves the edit mode to another card", async () => {
        const model = createMockDataModel([competitionTag],
            [createScore(1, "Samba"), createScore(2, "Bateria")]);

        renderLibrary(model);

        await waitFor(() => {
            expect(document.body.querySelectorAll(".edit-switch")).toHaveLength(2);
        });

        await enterCardEdit(0);
        await enterCardEdit(1);

        const buttons = Array.from(document.body.querySelectorAll<HTMLElement>(".edit-switch"));

        expect(buttons[0].classList.contains("is-active")).toBe(false);
        expect(buttons[1].classList.contains("is-active")).toBe(true);
    });

    it("adds a tag to a card through the model", async () => {
        const model = createMockDataModel([competitionTag], [createScore(1, "Surdo")]);

        renderLibrary(model);

        await enterCardEdit();

        await waitFor(() => {
            expect(document.body.querySelector(".score-card-tags .tag-input-field")).toBeTruthy();
        });

        const input = document.body.querySelector<HTMLInputElement>(".score-card-tags .tag-input-field")!;
        fireEvent.input(input, { target: { value: "Wett" } });
        expect(document.body.querySelectorAll(".score-card-tags .tag-input-completion")).toHaveLength(1);

        fireEvent.input(input, { target: { value: "Wettkampf" } });
        fireEvent.keyDown(input, { key: "Enter" });

        expect(model.assignTag).toHaveBeenCalledWith(portableId(1), competitionTag.id);
    });

    it("takes a tag off a card through the model", async () => {
        const model = createMockDataModel([competitionTag], [createScore(1, "Surdo", [competitionTag.id])]);

        renderLibrary(model);

        await enterCardEdit();

        await waitFor(() => {
            expect(document.body.querySelector(".score-card-tags .tag-input-close-button")).toBeTruthy();
        });

        document.body.querySelector<HTMLButtonElement>(".score-card-tags .tag-input-close-button")!.click();

        expect(model.unassignTag).toHaveBeenCalledWith(portableId(1), competitionTag.id);
    });

    it("offers no instrument tag for assignment", async () => {
        const model = createMockDataModel([instrumentTag, competitionTag], [createScore(1, "Caixa")]);

        renderLibrary(model);

        await enterCardEdit();

        await waitFor(() => {
            expect(document.body.querySelector(".score-card-tags .tag-input-field")).toBeTruthy();
        });

        const input = document.body.querySelector<HTMLInputElement>(".score-card-tags .tag-input-field")!;
        fireEvent.input(input, { target: { value: "Surdo" } });

        expect(document.body.querySelectorAll(".score-card-tags .tag-input-completion")).toHaveLength(0);
    });

    it("keeps a tag of a scope the account does not manage locked", async () => {
        const model = createMockDataModel([demoTag, competitionTag], [createScore(1, "Samba", [demoTag.id])]);

        renderLibrary(model);

        await enterCardEdit();

        await waitFor(() => {
            expect(document.body.querySelector(".score-card-tags .tag-input-field")).toBeTruthy();
        });

        expect(document.body.querySelector(".score-card-tags")?.textContent).toContain("Demo Score");
        expect(document.body.querySelector(".score-card-tags .tag-input-close-button")).toBeNull();
    });

    it("keeps the card read-only when the account manages no tag", async () => {
        const model = createMockDataModel([demoTag], [createScore(1, "Samba", [demoTag.id])]);

        renderLibrary(model);

        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(1);
        });

        expect(document.body.querySelector(".score-card-tags .tag-input-field")).toBeNull();
        expect(document.body.querySelector(".score-card-tags .tag-input-close-button")).toBeNull();
    });

    it("keeps the cached list when a tag change arrives", async () => {
        const model = createMockDataModel([caixaTag], [createScore(1, "Surdo")]);

        renderLibrary(model);

        await waitFor(() => {
            filterGroup();
        });
        await commitTag("Caixa");
        expect(model.queryScores).toHaveBeenCalledTimes(1);

        await requisitions.execute("scoreTagsChanged", portableId(1));
        await new Promise<void>((resolve) => {
            setTimeout(resolve, 0);
        });

        // The model changed the score itself, so rebuilding the view needs no request.
        expect(model.queryScores).toHaveBeenCalledTimes(1);
    });

    it("queries the list again when another account takes over", async () => {
        const model = createMockDataModel([caixaTag], [createScore(1, "Surdo")]);

        renderLibrary(model);

        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(1);
        });

        await requisitions.execute("authChanged", undefined);

        await waitFor(() => {
            expect(model.queryScores).toHaveBeenCalledTimes(2);
        });
        expect(model.queryScores).toHaveBeenLastCalledWith({ groups: [] });
    });

    it("closes on Escape and reports the close", async () => {
        const model = createMockDataModel();
        const onClose = vi.fn();

        renderResult = render(<ScoreLibrary dataModel={asDataModel(model)} open={true} onClose={onClose} />);

        await waitFor(() => {
            expect(document.body.querySelector("#scoreLibraryDialog")).toBeTruthy();
        });

        fireEvent.keyDown(window, { key: "Escape" });

        await waitFor(() => {
            expect(onClose).toHaveBeenCalledTimes(1);
        });
        expect(document.body.querySelector("#scoreLibraryDialog")).toBeNull();
    });

    it("moves the focus into the dialog and gives it back to the trigger", async () => {
        const model = createMockDataModel();
        const trigger = document.createElement("button");
        document.body.appendChild(trigger);
        trigger.focus();

        renderResult = render(<ScoreLibrary dataModel={asDataModel(model)} open={true} />);

        await waitFor(() => {
            expect(libraryDialog().contains(document.activeElement)).toBe(true);
        });

        renderResult.rerender(<ScoreLibrary dataModel={asDataModel(model)} open={false} />);

        await waitFor(() => {
            expect(document.activeElement).toBe(trigger);
        });

        trigger.remove();
    });

    it("puts the cursor into the filter when it opens", async () => {
        const model = createMockDataModel();

        renderLibrary(model);

        await waitFor(() => {
            expect(document.activeElement?.classList.contains("tag-input-field-inline")).toBe(true);
        });
    });

    it("keeps a second AND group as an alternative instead of merging the conditions", async () => {
        const model = createMockDataModel([caixaTag, competitionTag], [
            createScore(1, "Caixa Solo", [caixaTag.id]),
            createScore(2, "Wettkampf", [competitionTag.id]),
            createScore(3, "Other"),
        ]);

        renderLibrary(model);

        await waitFor(() => {
            filterGroup();
        });
        await commitTag("Caixa");

        // Every row offers the button that appends a row below it.
        document.body.querySelector<HTMLButtonElement>(".score-filter-group-add")!.click();

        await waitFor(() => {
            filterGroup(1);
        });

        await commitTag("Wettkampf", 1);

        // The rows are alternatives, so a score that matches either one is part of the list.
        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(2);
        });
        expect(model.queryScores).toHaveBeenCalledTimes(1);
    });

    it("drops a condition together with its group", async () => {
        const model = createMockDataModel([caixaTag, competitionTag], [
            createScore(1, "Caixa Solo", [caixaTag.id]),
            createScore(2, "Wettkampf", [competitionTag.id]),
        ]);

        renderLibrary(model);

        await waitFor(() => {
            filterGroup();
        });
        await commitTag("Caixa");
        document.body.querySelector<HTMLButtonElement>(".score-filter-group-add")!.click();
        await waitFor(() => {
            filterGroup(1);
        });
        await commitTag("Wettkampf", 1);
        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-filter-group-remove")).toHaveLength(2);
        });

        // The second row is the alternative that was just added, so it is the one to take away.
        document.body.querySelectorAll<HTMLButtonElement>(".score-filter-group-remove")[1].click();

        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(1);
        });
        expect(document.body.querySelector("#scoreFilterGroup-1")).toBeNull();
        expect(model.queryScores).toHaveBeenCalledTimes(1);
    });

    it("searches the score titles with the free text of a row", async () => {
        const model = createMockDataModel([caixaTag], [
            createScore(1, "Samba", [caixaTag.id]),
            createScore(2, "Other", [caixaTag.id]),
        ]);

        renderLibrary(model);

        await waitFor(() => {
            filterGroup();
        });
        await commitTag("Caixa");
        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(2);
        });
        typeFilterText("samba");

        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(1);
        });
        expect(document.body.querySelector("#scoreCardsHost")?.textContent).toContain("Samba");
        expect(model.queryScores).toHaveBeenCalledTimes(1);
    });

    it("keeps the last row instead of removing it", async () => {
        const model = createMockDataModel([caixaTag]);

        renderLibrary(model);

        await waitFor(() => {
            filterGroup();
        });
        await commitTag("Caixa");

        const remove = document.body.querySelector<HTMLButtonElement>(".score-filter-group-remove");
        expect(remove?.hasAttribute("disabled")).toBe(true);
    });

    it("resets the whole filter", async () => {
        const model = createMockDataModel([caixaTag]);

        renderLibrary(model);

        await waitFor(() => {
            filterGroup();
        });
        await commitTag("Caixa");

        const reset = document.body.querySelector<HTMLButtonElement>("#scoreFilterReset");
        expect(reset).toBeTruthy();
        reset!.click();

        await waitFor(() => {
            expect(model.queryScores).toHaveBeenLastCalledWith({ groups: [] });
        });
        expect(document.body.querySelector(".score-filter-tags .tag-input-tag")).toBeNull();
        expect(document.body.querySelector("#scoreFilterReset")).toBeNull();
    });

    it("counts the scores the caller can see and shows the active filter as a chip", async () => {
        const model = createMockDataModel([caixaTag], [
            createScore(1, "Surdo", [caixaTag.id]),
            createScore(2, "Caixa"),
        ]);

        renderLibrary(model);

        await waitFor(() => {
            expect(document.body.querySelector(".score-filter-count")?.textContent).toBe("2 scores");
        });

        await commitTag("Caixa");

        await waitFor(() => {
            expect(document.body.querySelector("#scoreFilterGroup .tag-input-tag")?.textContent).toContain("Caixa");
        });
        await waitFor(() => {
            expect(document.body.querySelector(".score-filter-count")?.textContent).toBe("1 score");
        });
    });

    it("names a single score in the singular", async () => {
        const model = createMockDataModel([], [createScore(1, "Surdo")]);

        renderLibrary(model);

        await waitFor(() => {
            expect(document.body.querySelector(".score-filter-count")?.textContent).toBe("1 score");
        });
    });

    it("shows that the scores are loading only while the initial read takes noticeably long", async () => {
        const model = createMockDataModel([caixaTag], [createScore(1, "Surdo")]);
        const pending: Array<(outcome: IScoreQueryOutcome) => void> = [];

        // The read that opening starts stays pending, so the list has to name the wait once it becomes noticeable.
        model.queryScores.mockImplementation(() => {
            return new Promise((resolve) => {
                pending.push(resolve);
            });
        });

        renderLibrary(model);

        // A quick answer must not flash the spinner, so the list keeps what it has.
        expect(document.body.querySelector("#scoreListLoading")).toBeNull();

        await waitFor(() => {
            expect(document.body.querySelector("#scoreListLoading")).toBeTruthy();
        });
        expect(document.body.querySelector(".score-filter-count")?.textContent).toBe("Loading…");

        pending[0](appliedOutcome);

        await waitFor(() => {
            expect(document.body.querySelector("#scoreListLoading")).toBeNull();
        });
        expect(document.body.querySelectorAll(".score-card")).toHaveLength(1);
    });

    it("reports a failed request and offers to try again", async () => {
        const model = createMockDataModel();
        model.queryScores.mockResolvedValue({ result: ScoreQueryResult.Failed, ignoredTagIds: [] });

        renderLibrary(model);

        // The library follows the session, which is when it asks the backend for the list.
        await requisitions.execute("authChanged", undefined);

        await waitFor(() => {
            expect(document.body.querySelector("#scoreListFailed")).toBeTruthy();
        });
        // A failed request has no count to name, and the list explains what happened instead.
        expect(document.body.querySelector(".score-filter-count")).toBeNull();

        model.queryScores.mockResolvedValue(appliedOutcome);
        document.body.querySelector<HTMLButtonElement>("#scoreListRetry")!.click();

        await waitFor(() => {
            expect(document.body.querySelector("#scoreListFailed")).toBeNull();
        });
    });

    it("reports a tag the catalogue no longer holds instead of querying a wider list", async () => {
        const model = createMockDataModel([caixaTag]);

        renderLibrary(model);

        await waitFor(() => {
            filterGroup();
        });
        await commitTag("Caixa");
        expect(model.queryScores).toHaveBeenCalledTimes(1);

        // The tag is deleted: it leaves the catalogue while the filter still names it.
        model.tags = [];
        await requisitions.execute("tagsChanged", undefined);

        await waitFor(() => {
            expect(document.body.querySelector("#scoreListInvalidFilter")).toBeTruthy();
        });
        expect(document.body.querySelector("#scoreListInvalidFilter")?.textContent)
            .toContain(`#${portableId(7)}`);
        expect(model.queryScores).toHaveBeenCalledTimes(1);
        expect(document.body.querySelectorAll(".score-card")).toHaveLength(0);
    });

    it("clears an unavailable-tag report while the corrected filter is queried", async () => {
        const model = createMockDataModel([caixaTag]);

        renderLibrary(model);

        await waitFor(() => {
            filterGroup();
        });
        await commitTag("Caixa");

        // The tag disappears and comes back: the filter is reported, then queried again.
        model.tags = [];
        await requisitions.execute("tagsChanged", undefined);
        await waitFor(() => {
            expect(document.body.querySelector("#scoreListInvalidFilter")).toBeTruthy();
        });

        const pending: Array<(outcome: IScoreQueryOutcome) => void> = [];
        model.queryScores.mockImplementation(() => {
            return new Promise((resolve) => {
                pending.push(resolve);
            });
        });
        model.tags = [caixaTag];
        model.scores = [createScore(1, "Surdo", [caixaTag.id])];
        await requisitions.execute("tagsChanged", undefined);

        // The stale report is gone right away; the list keeps what it had while the answer is on its way.
        expect(document.body.querySelector("#scoreListInvalidFilter")).toBeNull();
        expect(document.body.querySelector(".score-filter-count")?.textContent).toBe("0 scores");

        pending[0](appliedOutcome);
        await waitFor(() => {
            expect(document.body.querySelector(".score-filter-count")?.textContent).toBe("1 score");
        });
        expect(document.body.querySelector("#scoreListInvalidFilter")).toBeNull();
    });

    it("applies the newest filter when the collection read is still on its way", async () => {
        const model = createMockDataModel([caixaTag, competitionTag], [
            createScore(1, "Caixa Solo", [caixaTag.id]),
            createScore(2, "Wettkampf", [competitionTag.id]),
        ]);
        const pending: Array<(outcome: IScoreQueryOutcome) => void> = [];

        model.queryScores.mockImplementation(() => {
            return new Promise((resolve) => {
                pending.push(resolve);
            });
        });

        renderLibrary(model);

        await waitFor(() => {
            filterGroup();
        });

        // Both filters are built while the collection is still on its way; the newer one is the one that counts.
        await commitTag("Caixa");
        document.body.querySelector<HTMLButtonElement>(".score-filter-group-add")!.click();
        await waitFor(() => {
            filterGroup(1);
        });
        await commitTag("Wettkampf", 1);

        pending[0](appliedOutcome);

        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(2);
        });
    });

    it("shows All Scores first and one pill per set list with its readable count", async () => {
        const model = createMockDataModel([], [createScore(1, "Samba")]);
        model.readableScoreCount = 12;
        model.setLists = [
            createSetList(4, "Auftritt", 3),
            createSetList(5, "Probe", 1, false),
        ];

        renderLibrary(model);

        await waitFor(() => {
            expect(document.body.querySelectorAll(".set-list-pill")).toHaveLength(3);
        });

        const pills = Array.from(document.body.querySelectorAll<HTMLElement>(".set-list-pill"));
        expect(pills.map((pill) => {
            return pill.textContent;
        })).toEqual(["All Scores12", "Auftritt3", "Probe1"]);

        const tabs = pills.map((pill) => {
            return pill.querySelector<HTMLElement>('[role="tab"]');
        });
        expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
        expect(tabs[1]?.getAttribute("aria-selected")).toBe("false");
    });

    it("shows the selected set list narrowed by the manual filter", async () => {
        const model = createMockDataModel([caixaTag], [
            createScore(1, "Samba", [caixaTag.id, portableId(44)]),
            createScore(2, "Other", [caixaTag.id]),
        ]);
        model.setLists = [
            createSetList(4, "Auftritt", 1),
        ];
        model.loadSetListScores.mockResolvedValue(createListOrder([createMember(1, "Samba")]));

        renderLibrary(model);
        await commitTag("Caixa");
        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(2);
        });

        const pill = document.body.querySelector<HTMLElement>(`#set-list-tab-${portableId(4)}`);
        expect(pill).toBeTruthy();
        fireEvent.click(pill!);

        // The list contributes its tag to the filter, so only its member of the Caixa scores remains.
        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(1);
        });
        expect(document.body.querySelector("#scoreCardsHost")?.textContent).toContain("Samba");

        fireEvent.click(document.body.querySelector<HTMLElement>("#set-list-tab-all")!);

        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(2);
        });
        expect(model.queryScores).toHaveBeenCalledTimes(1);
    });

    it("switches pills with the arrow keys like a tab view", async () => {
        const model = createMockDataModel();
        model.setLists = [
            createSetList(4, "Auftritt", 0),
            createSetList(5, "Probe", 0),
        ];

        renderLibrary(model);
        const row = await waitFor(() => {
            const tabs = document.body.querySelector<HTMLElement>(".set-list-tabs");
            expect(tabs).toBeTruthy();

            return tabs!;
        });

        fireEvent.keyDown(row, { key: "End" });

        await waitFor(() => {
            expect(document.body.querySelector(`#set-list-tab-${portableId(5)}`)?.getAttribute("aria-selected"))
                .toBe("true");
        });
        expect(model.queryScores).toHaveBeenCalledTimes(1);

        fireEvent.keyDown(row, { key: "ArrowLeft" });

        await waitFor(() => {
            expect(document.body.querySelector(`#set-list-tab-${portableId(4)}`)?.getAttribute("aria-selected"))
                .toBe("true");
        });
        expect(model.queryScores).toHaveBeenCalledTimes(1);
    });

    it("falls back to All Scores and says so when the selected list disappears", async () => {
        const model = createMockDataModel();
        model.setLists = [
            createSetList(4, "Auftritt", 0),
        ];

        renderLibrary(model);
        fireEvent.click(await waitFor(() => {
            const pill = document.body.querySelector<HTMLElement>(`#set-list-tab-${portableId(4)}`);
            expect(pill).toBeTruthy();

            return pill!;
        }));

        // The list is deleted while it is selected, which the catalogue reports.
        model.setLists = [];
        await requisitions.execute("setListsChanged", undefined);

        await waitFor(() => {
            expect(document.body.querySelector("#setListNotice")?.textContent)
                .toContain("no longer available");
        });
        expect(document.body.querySelector("#set-list-tab-all")?.getAttribute("aria-selected")).toBe("true");
        expect(model.queryScores).toHaveBeenCalledTimes(1);
    });

    it("offers the running-order editor only for a set list the caller may change", async () => {
        const model = createMockDataModel();
        model.setLists = [
            createSetList(4, "Auftritt", 0),
            createSetList(5, "Probe", 0, false),
        ];

        renderLibrary(model);

        fireEvent.click(await waitFor(() => {
            const pill = document.body.querySelector<HTMLElement>(`#set-list-tab-${portableId(4)}`);
            expect(pill).toBeTruthy();

            return pill!;
        }));

        await waitFor(() => {
            expect(document.body.querySelector("#setListsEdit")).toBeTruthy();
        });

        fireEvent.click(document.body.querySelector<HTMLElement>(`#set-list-tab-${portableId(5)}`)!);

        await waitFor(() => {
            expect(document.body.querySelector(`#set-list-tab-${portableId(5)}`)?.getAttribute("aria-selected"))
                .toBe("true");
        });
        expect(document.body.querySelector("#setListsEdit")).toBeNull();
    });

    it("shows every readable score while the editor is open, with a tick for each member", async () => {
        const model = createMockDataModel([], [
            createScore(1, "Samba", [portableId(44)]),
            createScore(2, "Bateria"),
        ]);
        model.setLists = [
            createSetList(4, "Auftritt", 1),
        ];
        model.loadSetListScores.mockResolvedValue(createListOrder([createMember(1, "Samba")]));

        renderLibrary(model);

        fireEvent.click(await waitFor(() => {
            const pill = document.body.querySelector<HTMLElement>(`#set-list-tab-${portableId(4)}`);
            expect(pill).toBeTruthy();

            return pill!;
        }));
        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(1);
        });

        fireEvent.click(document.body.querySelector<HTMLElement>("#setListsEdit")!);

        // The editor needs the whole repertoire, so both scores are shown again while it is open.
        await waitFor(() => {
            expect(document.body.querySelectorAll(".score-card")).toHaveLength(2);
        });
        await waitFor(() => {
            expect(document.body.querySelector<HTMLInputElement>(`#score-card-member-${portableId(1)}`)?.checked)
                .toBe(true);
        });
        expect(document.body.querySelector<HTMLInputElement>(`#score-card-member-${portableId(2)}`)?.checked)
            .toBe(false);
    });

    it("takes a ticked score into the edited set list and writes it only on the save", async () => {
        const model = createMockDataModel([], [createScore(1, "Samba"), createScore(2, "Bateria")]);
        model.setLists = [
            createSetList(4, "Auftritt", 1),
        ];
        model.loadSetListScores.mockResolvedValue(createListOrder([createMember(1, "Samba")]));

        renderLibrary(model);

        fireEvent.click(await waitFor(() => {
            const pill = document.body.querySelector<HTMLElement>(`#set-list-tab-${portableId(4)}`);
            expect(pill).toBeTruthy();

            return pill!;
        }));
        fireEvent.click(await waitFor(() => {
            const edit = document.body.querySelector<HTMLElement>("#setListsEdit");
            expect(edit).toBeTruthy();

            return edit!;
        }));

        fireEvent.click(await waitFor(() => {
            const box = document.body.querySelector<HTMLInputElement>(`#score-card-member-${portableId(2)}`);
            expect(box).toBeTruthy();

            return box!;
        }));
        await waitFor(() => {
            expect(document.body.querySelector<HTMLInputElement>(`#score-card-member-${portableId(2)}`)?.checked)
                .toBe(true);
        });

        fireEvent.click(document.body.querySelector<HTMLInputElement>(`#score-card-member-${portableId(1)}`)!);
        await waitFor(() => {
            expect(document.body.querySelector<HTMLInputElement>(`#score-card-member-${portableId(1)}`)?.checked)
                .toBe(false);
        });

        // The ticks are drafts: nothing has been written while the editor is open.
        expect(model.assignTag).not.toHaveBeenCalled();
        expect(model.unassignTag).not.toHaveBeenCalled();

        fireEvent.click(document.body.querySelector<HTMLElement>("#setListsEdit")!);
        fireEvent.click(await waitFor(() => {
            const accept = document.body.querySelector<HTMLElement>("#accept");
            expect(accept).toBeTruthy();

            return accept!;
        }));

        await waitFor(() => {
            expect(model.unassignTag).toHaveBeenCalledWith(portableId(1), portableId(44));
            expect(model.assignTag).toHaveBeenCalledWith(portableId(2), portableId(44));
        });
        await waitFor(() => {
            expect(model.reorderSetList).toHaveBeenCalledWith(
                portableId(4), 1, [{ kind: SetListEntryKind.Score, id: portableId(2) }],
            );
        });
    });

    it("shows the elements of the active set list between its cards", async () => {
        const model = createMockDataModel([], [
            createScore(1, "Samba", [portableId(44)]),
            createScore(2, "Bateria", [portableId(44)]),
        ]);
        model.setLists = [
            createSetList(4, "Auftritt", 2),
        ];

        // The prefetched running order carries the elements and the sequence the cards have to follow.
        model.loadSetListScores.mockResolvedValue({
            scores: [],
            elements: [{ id: portableId(21), note: "Ansage", durationSeconds: 90 }],
            order: [
                { kind: SetListEntryKind.Score, id: portableId(1) },
                { kind: SetListEntryKind.Element, id: portableId(21) },
                { kind: SetListEntryKind.Score, id: portableId(2) },
            ],
        });

        renderLibrary(model);

        fireEvent.click(await waitFor(() => {
            const pill = document.body.querySelector<HTMLElement>(`#set-list-tab-${portableId(4)}`);
            expect(pill).toBeTruthy();

            return pill!;
        }));

        const elementCard = await waitFor(() => {
            const card = document.body.querySelector<HTMLElement>(".set-list-element-card");
            expect(card).toBeTruthy();

            return card!;
        });

        expect(elementCard.textContent).toContain("Ansage");
        expect(elementCard.textContent).toContain("≈ 2 min");

        // The numbers count what the list shows, so the element takes a place of its own between the two cards, and
        // every place carries the same `#` marker.
        const positions = Array.from(document.body.querySelectorAll<HTMLElement>(
            "#scoreCardsHost .score-card-position, #scoreCardsHost .set-list-element-card-position",
        )).map((badge) => {
            return badge.textContent;
        });
        expect(positions).toEqual(["#1", "#2", "#3"]);
    });

    it("slides the cards across the full distance and fades the elements in", async () => {
        const model = createMockDataModel([], [
            createScore(1, "Beija Flor", [portableId(44)]),
            createScore(2, "Calls"),
            createScore(3, "Ijexá", [portableId(44)]),
        ]);
        model.setLists = [
            createSetList(4, "Auftritt", 2),
        ];

        // The overview sorts by name, so it shows Beija Flor, Calls and Ijexá. The list plays Ijexá first, holds a
        // pause before and after Beija Flor, and has no place for Calls.
        model.loadSetListScores.mockResolvedValue({
            scores: [],
            elements: [
                { id: portableId(21), note: "Pause", durationSeconds: 90 },
                { id: portableId(22), note: "Pause", durationSeconds: 60 },
            ],
            order: [
                { kind: SetListEntryKind.Score, id: portableId(3) },
                { kind: SetListEntryKind.Element, id: portableId(21) },
                { kind: SetListEntryKind.Score, id: portableId(1) },
                { kind: SetListEntryKind.Element, id: portableId(22) },
            ],
        });

        // Every card stands a row lower than the one before it, so a card that changes its place has moved. The card
        // area itself is tall enough to show them all, so the fade of a dropped card is worth keeping.
        const places = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
            this: HTMLElement) {
            if (this.id === "scoreCardsHost") {
                return {
                    top: 0, left: 0, width: 320, height: 1000, bottom: 1000, right: 320, x: 0, y: 0,
                    toJSON: () => {
                        return {};
                    },
                };
            }

            const parent = this.parentElement;
            const index = parent === null ? 0 : Array.prototype.indexOf.call(parent.children, this);
            const top = index * 100;

            return {
                top, left: 0, width: 320, height: 96, bottom: top + 96, right: 320, x: 0, y: top,
                toJSON: () => {
                    return {};
                },
            };
        });
        const animate = vi.fn().mockReturnValue({ addEventListener: vi.fn() });
        Object.defineProperty(Element.prototype, "animate", { value: animate, configurable: true });

        try {
            renderLibrary(model);

            fireEvent.click(await waitFor(() => {
                const pill = document.body.querySelector<HTMLElement>(`#set-list-tab-${portableId(4)}`);
                expect(pill).toBeTruthy();

                return pill!;
            }));

            await waitFor(() => {
                expect(document.body.querySelectorAll(".set-list-element-card")).toHaveLength(2);
            });
        } finally {
            places.mockRestore();
            Reflect.deleteProperty(Element.prototype, "animate");
        }

        // Ijexá stood third in the overview and leads the list, so it slides up over the full two rows.
        expect(animate).toHaveBeenCalledWith(
            [{ transform: "translate(0px, 200px)" }, { transform: "none" }], expect.anything(),
        );

        // Beija Flor stood first and follows the first pause, so it slides down over the full two rows.
        expect(animate).toHaveBeenCalledWith(
            [{ transform: "translate(0px, -200px)" }, { transform: "none" }], expect.anything(),
        );

        // Both pauses are new to the view, so they fade in where they stand.
        expect(animate.mock.calls.filter((call: unknown[]) => {
            return JSON.stringify(call[0]) === JSON.stringify([{ opacity: 0 }, { opacity: 1 }]);
        })).toHaveLength(2);

        // The card of Calls leaves the list, but it is still rendered at the place it held, so it fades out there.
        const leaving = document.body.querySelector<HTMLElement>("#scoreCardsHost .score-card-leaving");
        expect(leaving).toBeTruthy();
        expect(leaving!.textContent).toContain("Calls");
        expect(leaving!.style.position).toBe("absolute");
        expect(animate).toHaveBeenCalledWith([{ opacity: 1 }, { opacity: 0 }], expect.anything());

        // The card keeps the layout its `Container` sets inline; only its place is written.
        expect(leaving!.style.flexDirection).toBe("column");

        // The card is dropped once its fade is over.
        await waitFor(() => {
            expect(document.body.querySelector("#scoreCardsHost .score-card-leaving")).toBeNull();
        });
    });

    it("hides the tags of the set lists while one is shown and offers them in the overall view", async () => {
        const listTag: ITagInfo = {
            id: portableId(44), name: "Auftritt", colorIndex: 3, editable: true, assignable: true, usageCount: 0,
        };
        const model = createMockDataModel([listTag, caixaTag],
            [createScore(1, "Samba", [portableId(44), caixaTag.id])]);
        model.setLists = [
            createSetList(4, "Auftritt", 1),
        ];

        renderLibrary(model);

        await waitFor(() => {
            expect(document.body.textContent).toContain("Auftritt");
        });

        fireEvent.click(await waitFor(() => {
            const pill = document.body.querySelector<HTMLElement>(`#set-list-tab-${portableId(4)}`);
            expect(pill).toBeTruthy();

            return pill!;
        }));

        await waitFor(() => {
            const chips = Array.from(document.body.querySelectorAll<HTMLElement>(".score-card-tags .tag-input-tag"));
            expect(chips.map((chip) => {
                return chip.textContent;
            })).toEqual(["Caixa"]);
        });

        fireEvent.click(document.body.querySelector<HTMLElement>("#set-list-tab-all")!);

        await waitFor(() => {
            const chips = Array.from(document.body.querySelectorAll<HTMLElement>(".score-card-tags .tag-input-tag"));
            expect(chips.map((chip) => {
                return chip.textContent;
            })).toEqual(["Auftritt", "Caixa"]);
        });
    });

    it("refuses to switch the list while the editor holds changes", async () => {
        const model = createMockDataModel([], [createScore(1, "Samba"), createScore(2, "Bateria")]);
        model.setLists = [
            createSetList(4, "Auftritt", 1),
        ];
        model.loadSetListScores.mockResolvedValue(createListOrder([createMember(1, "Samba")]));

        renderLibrary(model);

        fireEvent.click(await waitFor(() => {
            const pill = document.body.querySelector<HTMLElement>(`#set-list-tab-${portableId(4)}`);
            expect(pill).toBeTruthy();

            return pill!;
        }));
        fireEvent.click(await waitFor(() => {
            const edit = document.body.querySelector<HTMLElement>("#setListsEdit");
            expect(edit).toBeTruthy();

            return edit!;
        }));

        // A tick is enough to have something the switch would throw away.
        fireEvent.click(await waitFor(() => {
            const box = document.body.querySelector<HTMLInputElement>(`#score-card-member-${portableId(2)}`);
            expect(box).toBeTruthy();

            return box!;
        }));

        fireEvent.click(document.body.querySelector<HTMLElement>("#set-list-tab-all")!);

        await waitFor(() => {
            expect(document.body.querySelector("#setListCloseBlocked")).toBeTruthy();
        });
        expect(document.body.querySelector(`#set-list-tab-${portableId(4)}`)?.getAttribute("aria-selected"))
            .toBe("true");
    });
});
