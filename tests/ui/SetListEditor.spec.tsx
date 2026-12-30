/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { act, cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/preact";
import { createRef } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { IScoreListEntry, ISetListElement, ISetListInfo, ISetListOrder, ISetListOrderEntry } from
    "../../src/core/DatabaseTypes.js";
import { ScoreLineupStatus, SetListEntryKind } from "../../src/core/DatabaseTypes.js";
import type { ISbDmPermissionInfo, ISbDmScore, ScoreBookDataModel } from "../../src/core/ScoreBookDataModel.js";
import { SbDmEntityType } from "../../src/core/ScoreBookDataModel.js";
import { SetListEditor } from "../../src/ui/SetListEditor.js";
import { requisitions } from "../../src/supplement/Requisitions.js";
import { testPortableId } from "../portable-id.js";

const portableId = testPortableId;

const perm: ISbDmPermissionInfo = { isOwner: false, canRead: true, canWrite: false, isWorld: false, groupIds: [] };

const auftritt: ISetListInfo = {
    id: portableId(4), name: "Auftritt", tagId: portableId(40), revision: 1, memberCount: 2, groups: [],
    ownerId: portableId(3), ownerName: "Owner",
    editable: true, managesAccess: true,
};

/**
 * @param id The score id.
 * @param name The score name.
 *
 * @returns A score entry as the membership loader returns it.
 */
const entry = (id: number, name: string): IScoreListEntry => {
    return {
        id: portableId(id),
        name,
        tagIds: [portableId(40)],
        lineup: { status: ScoreLineupStatus.Unreadable, tracks: [] },
        meta: { bpm: 120 },
        perm,
    };
};

/**
 * @param id The score id.
 *
 * @returns That score's place in a running order.
 */
const scorePlace = (id: number): ISetListOrderEntry => {
    return { kind: SetListEntryKind.Score, id: portableId(id) };
};

/**
 * @param id The element id.
 *
 * @returns That element's place in a running order.
 */
const elementPlace = (id: number): ISetListOrderEntry => {
    return { kind: SetListEntryKind.Element, id: portableId(id) };
};

/**
 * @param order The places the list holds.
 * @param elements The elements between them.
 * @param scores The score rows the membership loader returns.
 *
 * @returns What the membership loader answers.
 */
const listOrder = (order: ISetListOrderEntry[], elements: ISetListElement[] = [],
    scores: IScoreListEntry[] = [entry(7, "Samba"), entry(9, "Bateria")]): ISetListOrder => {
    return { scores, elements, order };
};

/**
 * @param id The element id.
 * @param note The text it carries.
 * @param durationSeconds How long it takes.
 *
 * @returns One element, as the membership loader reports it.
 */
const element = (id: number, note: string, durationSeconds?: number): ISetListElement => {
    return { id: portableId(id), note, durationSeconds };
};

interface IMockDataModel {
    loadSetListScores: ReturnType<typeof vi.fn>;
    reloadSetLists: ReturnType<typeof vi.fn>;
    reorderSetList: ReturnType<typeof vi.fn>;
    addSetListElement: ReturnType<typeof vi.fn>;
    deleteSetListElement: ReturnType<typeof vi.fn>;
    assignTag: ReturnType<typeof vi.fn>;
    unassignTag: ReturnType<typeof vi.fn>;
    saveSetListEntry: ReturnType<typeof vi.fn>;
    listGroups: ReturnType<typeof vi.fn>;
    listShareGroups: ReturnType<typeof vi.fn>;
    changeSetListAccess: ReturnType<typeof vi.fn>;
    setLists: ISetListInfo[];
}

const createMockDataModel = (): IMockDataModel => {
    return {
        loadSetListScores: vi.fn().mockResolvedValue(listOrder([scorePlace(7), scorePlace(9)])),
        reloadSetLists: vi.fn().mockResolvedValue(undefined),
        reorderSetList: vi.fn().mockResolvedValue({ success: true, revision: 2 }),
        addSetListElement: vi.fn().mockResolvedValue({ success: true, revision: 2, entryId: portableId(21) }),
        deleteSetListElement: vi.fn().mockResolvedValue({ success: true, revision: 2 }),
        assignTag: vi.fn().mockResolvedValue(true),
        unassignTag: vi.fn().mockResolvedValue(true),
        saveSetListEntry: vi.fn().mockResolvedValue(true),
        listGroups: vi.fn().mockResolvedValue([
            { id: portableId(5), name: "Bateria", colorIndex: 0 },
            { id: portableId(6), name: "Gäste", colorIndex: 1 },
        ]),
        listShareGroups: vi.fn().mockResolvedValue([
            { id: portableId(5), name: "Bateria" },
            { id: portableId(6), name: "Gäste" },
        ]),
        changeSetListAccess: vi.fn().mockResolvedValue({ success: true, revision: 2 }),
        setLists: [auftritt],
    };
};

const asDataModel = (model: IMockDataModel): ScoreBookDataModel => {
    return model as unknown as ScoreBookDataModel;
};

/**
 * @returns The rows of the editor in display order, with the name and the position each one shows. The shape the
 * pointer carries while the element card is dragged is a row as well, so it is left out here.
 */
const rows = (): Array<{ name: string; position: string; }> => {
    return Array.from(document.body.querySelectorAll<HTMLElement>(".set-list-editor-row")).filter((row) => {
        return !row.classList.contains("set-list-editor-row-preview");
    }).map((row) => {
        return {
            name: row.querySelector<HTMLElement>(".set-list-editor-name")?.textContent ?? "",
            position: row.querySelector<HTMLElement>(".set-list-editor-position")?.textContent ?? "",
        };
    });
};

/**
 * @param title The accessible title of the button.
 *
 * @returns That button, looked up in the document.
 */
const buttonByTitle = (title: string): HTMLElement => {
    const button = document.body.querySelector<HTMLElement>(`button[title="${title}"]`);
    expect(button).toBeTruthy();

    return button!;
};

/** A handler for the callbacks the tests do not exercise. */
const noop = (): void => {
    // The editor is only read in these cases.
};

/**
 * @param id The id of the confirm dialog's button to press.
 *
 * @returns That button, once the question about the unsaved changes is on screen.
 */
const answerButton = async (id: "accept" | "refuse" | "alternative"): Promise<HTMLElement> => {
    return waitFor(() => {
        const button = document.body.querySelector<HTMLElement>(`#${id}`);
        expect(button).toBeTruthy();

        return button!;
    });
};

/**
 * @returns Whether the question about the unsaved changes is on screen.
 */
const isAsking = (): boolean => {
    return document.body.querySelector("#accept") !== null;
};

describe("SetListEditor", { concurrent: false }, () => {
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
     * @param model The mocked model the editor works with.
     * @param onClose What the editor reports when it is done.
     * @param closeRequest How many times the collection asked to leave the edit mode.
     *
     * @returns The rendered editor.
     */
    const renderEditor = (model: IMockDataModel, onClose: () => void = noop, closeRequest = 0): RenderResult => {
        renderResult = render(
            <SetListEditor dataModel={asDataModel(model)} list={auftritt} repertoire={[]} closeRequest={closeRequest}
                onMembershipChanged={noop} onDraftChanged={noop} onRename={noop}
                onClose={onClose} />,
        );

        return renderResult;
    };

    /**
     * Asks the editor to leave the edit mode, the way the edit switch of the toolbar does.
     *
     * @param model The mocked model the editor works with.
     * @param onClose What the editor reports when it is done.
     */
    const requestClose = (model: IMockDataModel, onClose: () => void): void => {
        renderResult!.rerender(
            <SetListEditor dataModel={asDataModel(model)} list={auftritt} repertoire={[]} closeRequest={1}
                onMembershipChanged={noop} onDraftChanged={noop} onRename={noop}
                onClose={onClose} />,
        );
    };

    it("shows the members of the list in its saved order", async () => {
        renderEditor(createMockDataModel());

        await waitFor(() => {
            expect(rows()).toEqual([
                { name: "Samba", position: "1" },
                { name: "Bateria", position: "2" },
            ]);
        });
    });

    it("offers the access editor only to a caller who may manage the list's access", async () => {
        const model = createMockDataModel();
        renderEditor(model);

        const button = await waitFor(() => {
            const found = document.body.querySelector<HTMLButtonElement>("#setListPermissionsButton");
            expect(found).toBeTruthy();

            return found!;
        });

        fireEvent.click(button);

        await waitFor(() => {
            expect(document.querySelector("#setListPermissionEditorHeader")?.textContent).toContain("Owner");
        });

        renderResult!.rerender(
            <SetListEditor dataModel={asDataModel(model)} list={{ ...auftritt, managesAccess: false }} repertoire={[]}
                closeRequest={0} onMembershipChanged={noop} onDraftChanged={noop} onRename={noop} onClose={noop} />,
        );

        expect(document.body.querySelector("#setListPermissionsButton")).toBeNull();
    });

    it("reports the read members, which the cards' checkboxes follow", async () => {
        const model = createMockDataModel();
        const onMembershipChanged = vi.fn();

        renderResult = render(
            <SetListEditor dataModel={asDataModel(model)} list={auftritt} repertoire={[]} closeRequest={0}
                onMembershipChanged={onMembershipChanged} onDraftChanged={noop} onRename={noop}
                onClose={noop} />,
        );

        await waitFor(() => {
            expect(onMembershipChanged).toHaveBeenCalledWith(new Set([portableId(7), portableId(9)]));
        });
    });

    it("leaves the edit mode straight away when the order was not touched", async () => {
        const model = createMockDataModel();
        const onClose = vi.fn();

        renderEditor(model, onClose);

        await waitFor(() => {
            expect(rows()).toHaveLength(2);
        });

        requestClose(model, onClose);

        await waitFor(() => {
            expect(onClose).toHaveBeenCalled();
        });
        expect(model.reorderSetList).not.toHaveBeenCalled();
        expect(isAsking()).toBe(false);
    });

    it("asks about a composed order and saves it when the edit mode is left", async () => {
        const model = createMockDataModel();
        const onClose = vi.fn();

        renderEditor(model, onClose);

        await waitFor(() => {
            expect(rows()).toHaveLength(2);
        });

        fireEvent.click(buttonByTitle("Move Samba down"));
        await waitFor(() => {
            expect(rows()).toEqual([
                { name: "Bateria", position: "1" },
                { name: "Samba", position: "2" },
            ]);
        });

        requestClose(model, onClose);

        const save = await answerButton("accept");
        expect(onClose).not.toHaveBeenCalled();

        fireEvent.click(save);

        await waitFor(() => {
            expect(model.reorderSetList).toHaveBeenCalledWith(
                portableId(4), 1, [scorePlace(9), scorePlace(7)],
            );
        });
        await waitFor(() => {
            expect(onClose).toHaveBeenCalled();
        });
    });

    it("stays in the edit mode when the question is answered that way", async () => {
        const model = createMockDataModel();
        const onClose = vi.fn();

        renderEditor(model, onClose);

        await waitFor(() => {
            expect(rows()).toHaveLength(2);
        });

        fireEvent.click(buttonByTitle("Move Samba down"));
        await waitFor(() => {
            expect(rows()[0].name).toBe("Bateria");
        });

        requestClose(model, onClose);
        fireEvent.click(await answerButton("refuse"));

        await waitFor(() => {
            expect(isAsking()).toBe(false);
        });
        expect(onClose).not.toHaveBeenCalled();
        expect(model.reorderSetList).not.toHaveBeenCalled();

        // The composed order survived the question, so nothing was thrown away by asking it.
        expect(rows().map((row) => {
            return row.name;
        })).toEqual(["Bateria", "Samba"]);
    });

    it("leaves the edit mode without the composed order when the question is answered that way", async () => {
        const model = createMockDataModel();
        const onClose = vi.fn();

        renderEditor(model, onClose);

        await waitFor(() => {
            expect(rows()).toHaveLength(2);
        });

        fireEvent.click(buttonByTitle("Move Samba down"));
        await waitFor(() => {
            expect(rows()[0].name).toBe("Bateria");
        });

        requestClose(model, onClose);
        fireEvent.click(await answerButton("alternative"));

        await waitFor(() => {
            expect(onClose).toHaveBeenCalled();
        });
        expect(model.reorderSetList).not.toHaveBeenCalled();
    });

    it("writes what the mini editor holds only when the changes are saved", async () => {
        const model = createMockDataModel();
        const onClose = vi.fn();

        renderEditor(model, onClose);

        await waitFor(() => {
            expect(rows()).toHaveLength(2);
        });

        fireEvent.click(document.body.querySelector<HTMLElement>(`#setListEntryEdit-${portableId(7)}`)!);
        const note = await waitFor(() => {
            const field = document.body.querySelector<HTMLTextAreaElement>("#setListEntryNote");
            expect(field).toBeTruthy();

            return field!;
        });

        fireEvent.input(note, { target: { value: "Auftritt beginnt" } });
        fireEvent.click(buttonByTitle("Metronome"));

        // Closing the mini editor keeps the draft; nothing reaches the backend yet.
        fireEvent.click(document.body.querySelector<HTMLElement>(`#setListEntryEdit-${portableId(7)}`)!);
        await waitFor(() => {
            expect(document.body.querySelector("#setListEntryNote")).toBeNull();
        });
        expect(model.saveSetListEntry).not.toHaveBeenCalled();

        // The row shows the draft in the meantime.
        expect(document.body.querySelector("#setListEditor")?.textContent).toContain("Auftritt beginnt");

        requestClose(model, onClose);
        fireEvent.click(await answerButton("accept"));

        await waitFor(() => {
            expect(model.saveSetListEntry).toHaveBeenCalledWith(
                portableId(4), portableId(7), "Auftritt beginnt", "Metronome",
            );
        });
        await waitFor(() => {
            expect(onClose).toHaveBeenCalled();
        });
    });

    it("drops the open description when Escape closes the mini editor", async () => {
        const model = createMockDataModel();

        renderEditor(model);

        await waitFor(() => {
            expect(rows()).toHaveLength(2);
        });

        fireEvent.click(document.body.querySelector<HTMLElement>(`#setListEntryEdit-${portableId(7)}`)!);
        const note = await waitFor(() => {
            const field = document.body.querySelector<HTMLTextAreaElement>("#setListEntryNote");
            expect(field).toBeTruthy();

            return field!;
        });

        fireEvent.input(note, { target: { value: "Verworfen" } });
        fireEvent.keyDown(document.body, { key: "Escape" });

        await waitFor(() => {
            expect(document.body.querySelector("#setListEntryNote")).toBeNull();
        });
        expect(model.saveSetListEntry).not.toHaveBeenCalled();

        // Reopening shows the stored description, which is empty, not the dropped text.
        fireEvent.click(document.body.querySelector<HTMLElement>(`#setListEntryEdit-${portableId(7)}`)!);
        const reopened = await waitFor(() => {
            const field = document.body.querySelector<HTMLTextAreaElement>("#setListEntryNote");
            expect(field).toBeTruthy();

            return field!;
        });
        expect(reopened.value).toBe("");
    });

    it("asks about the open description when the edit mode is left", async () => {
        const model = createMockDataModel();
        const onClose = vi.fn();

        renderEditor(model, onClose);

        await waitFor(() => {
            expect(rows()).toHaveLength(2);
        });

        fireEvent.click(document.body.querySelector<HTMLElement>(`#setListEntryEdit-${portableId(7)}`)!);
        const note = await waitFor(() => {
            const field = document.body.querySelector<HTMLTextAreaElement>("#setListEntryNote");
            expect(field).toBeTruthy();

            return field!;
        });
        fireEvent.input(note, { target: { value: "Zugabe" } });

        requestClose(model, onClose);

        fireEvent.click(await answerButton("accept"));

        await waitFor(() => {
            expect(model.saveSetListEntry).toHaveBeenCalledWith(
                portableId(4), portableId(7), "Zugabe", undefined,
            );
        });
        await waitFor(() => {
            expect(onClose).toHaveBeenCalled();
        });
    });

    it("leaves without the open description when the question is answered that way", async () => {
        const model = createMockDataModel();
        const onClose = vi.fn();

        renderEditor(model, onClose);

        await waitFor(() => {
            expect(rows()).toHaveLength(2);
        });

        fireEvent.click(document.body.querySelector<HTMLElement>(`#setListEntryEdit-${portableId(7)}`)!);
        const note = await waitFor(() => {
            const field = document.body.querySelector<HTMLTextAreaElement>("#setListEntryNote");
            expect(field).toBeTruthy();

            return field!;
        });
        fireEvent.input(note, { target: { value: "Zugabe" } });

        requestClose(model, onClose);
        fireEvent.click(await answerButton("alternative"));

        await waitFor(() => {
            expect(onClose).toHaveBeenCalled();
        });
        expect(model.saveSetListEntry).not.toHaveBeenCalled();
    });

    it("keeps the editor open and names a conflict instead of overwriting a changed list", async () => {
        const model = createMockDataModel();
        model.reorderSetList.mockResolvedValue({ success: false, conflict: true });
        const onClose = vi.fn();

        renderEditor(model, onClose);

        await waitFor(() => {
            expect(rows()).toHaveLength(2);
        });

        fireEvent.click(buttonByTitle("Move Samba down"));
        requestClose(model, onClose);

        fireEvent.click(await answerButton("accept"));

        await waitFor(() => {
            expect(document.body.querySelector(".set-list-editor-conflict")).toBeTruthy();
        });
        expect(onClose).not.toHaveBeenCalled();
    });

    it("takes a score out of the composed list and removes its tag only on the save", async () => {
        const model = createMockDataModel();
        const onClose = vi.fn();

        renderEditor(model, onClose);

        await waitFor(() => {
            expect(rows()).toHaveLength(2);
        });

        fireEvent.click(buttonByTitle("Remove Samba from the list"));

        await waitFor(() => {
            expect(rows()).toEqual([{ name: "Bateria", position: "1" }]);
        });
        expect(model.unassignTag).not.toHaveBeenCalled();

        requestClose(model, onClose);
        fireEvent.click(await answerButton("accept"));

        await waitFor(() => {
            expect(model.unassignTag).toHaveBeenCalledWith(portableId(7), portableId(40));
        });
        await waitFor(() => {
            expect(onClose).toHaveBeenCalled();
        });
    });

    it("takes a card's tick into the composed list without writing the tag", async () => {
        const model = createMockDataModel();
        const onMembershipChanged = vi.fn();
        const editorRef = createRef<SetListEditor>();

        renderResult = render(
            <SetListEditor ref={editorRef} dataModel={asDataModel(model)} list={auftritt} repertoire={[]}
                closeRequest={0} onMembershipChanged={onMembershipChanged} onDraftChanged={noop} onRename={noop}
                onClose={noop} />,
        );

        await waitFor(() => {
            expect(rows()).toHaveLength(2);
        });

        void act(() => {
            editorRef.current?.toggleMember(portableId(9));
        });

        await waitFor(() => {
            expect(rows()).toEqual([{ name: "Samba", position: "1" }]);
        });
        expect(onMembershipChanged).toHaveBeenLastCalledWith(new Set([portableId(7)]));
        expect(model.unassignTag).not.toHaveBeenCalled();
    });

    it("names a row of a newly ticked score from the repertoire", async () => {
        const model = createMockDataModel();
        const editorRef = createRef<SetListEditor>();
        const newcomer: ISbDmScore = {
            type: SbDmEntityType.Score,
            id: portableId(11),
            name: "Neuer Score",
            content: "",
            tagIds: [],
            state: { initialized: false, expanded: true, expandedOnce: true, isLeaf: true },
        };

        renderResult = render(
            <SetListEditor ref={editorRef} dataModel={asDataModel(model)} list={auftritt} repertoire={[newcomer]}
                closeRequest={0} onMembershipChanged={noop} onDraftChanged={noop} onRename={noop}
                onClose={noop} />,
        );

        await waitFor(() => {
            expect(rows()).toHaveLength(2);
        });

        void act(() => {
            editorRef.current?.toggleMember(portableId(11));
        });

        await waitFor(() => {
            expect(rows()[2]).toEqual({ name: "Neuer Score", position: "3" });
        });
    });

    it("drops the row of a member that left the list and keeps the composed order of the rest", async () => {
        const model = createMockDataModel();

        renderEditor(model);

        await waitFor(() => {
            expect(rows()).toHaveLength(2);
        });

        fireEvent.click(buttonByTitle("Move Bateria up"));
        await waitFor(() => {
            expect(rows()[0].name).toBe("Bateria");
        });

        model.loadSetListScores.mockResolvedValue(listOrder([scorePlace(7)], [], [entry(7, "Samba")]));
        await requisitions.execute("setListsChanged", undefined);

        await waitFor(() => {
            expect(rows()).toEqual([{ name: "Samba", position: "1" }]);
        });
    });

    it("shows an element between the scores with its text and its length", async () => {
        const model = createMockDataModel();
        model.loadSetListScores.mockResolvedValue(
            listOrder([scorePlace(7), elementPlace(21), scorePlace(9)], [element(21, "Ansage", 90)]),
        );

        renderEditor(model);

        await waitFor(() => {
            expect(rows()).toEqual([
                { name: "Samba", position: "1" },
                { name: "Ansage", position: "2" },
                { name: "Bateria", position: "3" },
            ]);
        });

        const elementRow = document.body.querySelector(".set-list-editor-row-element");
        expect(elementRow?.querySelector(".set-list-editor-element-length")?.textContent).toBe("≈ 2 min");
        expect(document.body.querySelector("#setListEditor")?.textContent).toContain("≈ 2 min");
    });

    it("keeps an element in the drafts and stores it above that row when the changes are saved", async () => {
        const model = createMockDataModel();
        const onClose = vi.fn();

        renderEditor(model, onClose);

        await waitFor(() => {
            expect(rows()).toHaveLength(2);
        });

        fireEvent.dragStart(document.body.querySelector<HTMLElement>(".set-list-editor-card-insert")!);
        fireEvent.drop(document.body.querySelector<HTMLElement>(`[data-entry-key="score:${portableId(7)}"]`)!);

        const note = await waitFor(() => {
            const field = document.body.querySelector<HTMLInputElement>("#setListElementNote");
            expect(field).toBeTruthy();

            return field!;
        });

        fireEvent.input(note, { target: { value: "Ansage" } });
        fireEvent.input(document.body.querySelector<HTMLInputElement>("#setListElementMinutes")!,
            { target: { value: "2" } });
        fireEvent.click(document.body.querySelector<HTMLElement>("#setListElementConfirm")!);

        // The element is part of the drafts: it shows at its place, and nothing has been written yet.
        await waitFor(() => {
            expect(rows()).toEqual([
                { name: "Ansage", position: "1" },
                { name: "Samba", position: "2" },
                { name: "Bateria", position: "3" },
            ]);
        });
        expect(model.addSetListElement).not.toHaveBeenCalled();

        requestClose(model, onClose);
        fireEvent.click(await answerButton("accept"));

        await waitFor(() => {
            expect(model.addSetListElement).toHaveBeenCalledWith(
                portableId(4), scorePlace(7), "Ansage", undefined, 120,
            );
        });

        // The order names the row the list gave the element, not the placeholder the draft carried.
        await waitFor(() => {
            expect(model.reorderSetList).toHaveBeenCalledWith(portableId(4), 1,
                [elementPlace(21), scorePlace(7), scorePlace(9)]);
        });
        await waitFor(() => {
            expect(onClose).toHaveBeenCalled();
        });
    });

    it("sends the icon the insert form offers with the element", async () => {
        const model = createMockDataModel();
        const onClose = vi.fn();

        renderEditor(model, onClose);

        await waitFor(() => {
            expect(rows()).toHaveLength(2);
        });

        fireEvent.dragStart(document.body.querySelector<HTMLElement>(".set-list-editor-card-insert")!);
        fireEvent.drop(document.body.querySelector<HTMLElement>(`[data-entry-key="score:${portableId(7)}"]`)!);

        await waitFor(() => {
            expect(document.body.querySelector("#setListElementNote")).toBeTruthy();
        });

        // The same catalogue the descriptions of the scores use is offered here.
        fireEvent.click(buttonByTitle("Microphone"));
        fireEvent.click(document.body.querySelector<HTMLElement>("#setListElementConfirm")!);

        requestClose(model, onClose);
        fireEvent.click(await answerButton("accept"));

        await waitFor(() => {
            expect(model.addSetListElement).toHaveBeenCalledWith(
                portableId(4), scorePlace(7), "", "Microphone", 60,
            );
        });
    });

    it("does not open the form when the card is dropped on an element", async () => {
        const model = createMockDataModel();
        model.loadSetListScores.mockResolvedValue(
            listOrder([scorePlace(7), elementPlace(21), scorePlace(9)], [element(21, "Ansage", 90)]),
        );

        renderEditor(model);

        await waitFor(() => {
            expect(rows()).toHaveLength(3);
        });

        fireEvent.dragStart(document.body.querySelector<HTMLElement>(".set-list-editor-card-insert")!);
        fireEvent.drop(document.body.querySelector<HTMLElement>(
            `[data-entry-key="element:${portableId(21)}"]`,
        )!);

        await waitFor(() => {
            expect(document.body.querySelector("#setListElementNote")).toBeNull();
        });
        expect(model.addSetListElement).not.toHaveBeenCalled();
    });

    it("removes an element from the drafts and deletes the stored one when the changes are saved", async () => {
        const model = createMockDataModel();
        model.loadSetListScores.mockResolvedValue(
            listOrder([scorePlace(7), elementPlace(21), scorePlace(9)], [element(21, "Ansage", 90)]),
        );
        const onClose = vi.fn();

        renderEditor(model, onClose);

        await waitFor(() => {
            expect(rows()).toHaveLength(3);
        });

        fireEvent.click(buttonByTitle("Remove Ansage from the list"));

        // The row goes right away, the write waits for the save.
        await waitFor(() => {
            expect(rows()).toEqual([
                { name: "Samba", position: "1" },
                { name: "Bateria", position: "2" },
            ]);
        });
        expect(model.deleteSetListElement).not.toHaveBeenCalled();

        requestClose(model, onClose);
        fireEvent.click(await answerButton("accept"));

        await waitFor(() => {
            expect(model.deleteSetListElement).toHaveBeenCalledWith(portableId(4), portableId(21));
        });
        await waitFor(() => {
            expect(model.reorderSetList).toHaveBeenCalledWith(
                portableId(4), 1, [scorePlace(7), scorePlace(9)],
            );
        });
    });
});
