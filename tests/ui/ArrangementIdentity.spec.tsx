/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { cleanup, fireEvent, render, type RenderResult } from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
    ArrangementIdentity, ArrangementSaveState, type IArrangementIdentityProps,
} from "../../src/components/ui/Header/ArrangementIdentity.js";
import { ScoreBookDataModel, type ISbDmArrangement } from "../../src/core/ScoreBookDataModel.js";
import type { ITagInfo } from "../../src/core/types/tags.js";
import { instrumentIdOf } from "../instrument-ids.js";
import { createInstrument } from "../unit-test-helpers.js";
import { testPortableId } from "../portable-id.js";

const id = testPortableId;

const statsCaption = "4/4 • 1 bar • 2 s";

const tagCatalogue: ITagInfo[] = [
    { id: id(1), name: "Caixa", colorIndex: 1, editable: true, assignable: true, usageCount: 0 },
    { id: id(2), name: "Ensaio", colorIndex: 2, editable: false, assignable: false, usageCount: 0 },
    {
        id: id(3), name: "Surdo", colorIndex: 3, instrumentId: instrumentIdOf("7"), editable: false,
        assignable: true, usageCount: 0,
    },
    { id: id(4), name: "Tamborim", colorIndex: 4, editable: true, assignable: true, usageCount: 0 },
];

/** The model stub a tagged identity reads from, with the two tag changes as spies. */
interface ITaggedModel {
    findScore: () => { tagIds: Array<ReturnType<typeof id>>; };
    tags: ITagInfo[];
    assignTag: ReturnType<typeof vi.fn>;
    unassignTag: ReturnType<typeof vi.fn>;
}

/** One interactive row of the tag menu. */
interface ITagMenuEntry {
    label: string;
    detail?: string;
    disabled: boolean;
    link: HTMLElement;
}

describe("ArrangementIdentity", { concurrent: false }, () => {
    let renderResult: RenderResult | null = null;

    /**
     * Renders the identity of a fresh arrangement.
     *
     * @param overrides The identity props that differ from the default header state.
     *
     * @returns The rendered container.
     */
    const renderIdentity = (overrides: Partial<IArrangementIdentityProps> = {}): Element => {
        const dataModel = new ScoreBookDataModel();
        const arrangement = dataModel.startNewArrangement([createInstrument("0", 0, 0)], { title: "Samba Test" });

        renderResult = render(
            <ArrangementIdentity
                arrangement={arrangement}
                dataModel={dataModel}
                editMode={false}
                stats={statsCaption}
                saveState={ArrangementSaveState.Unchanged}
                {...overrides}
            />,
        );

        return renderResult.container;
    };

    /**
     * Builds the model a tagged identity reads its score and catalogue from, with the two tag changes as spies.
     *
     * @param tagIds The tags of the score.
     *
     * @returns The model stub the identity receives.
     */
    const createTaggedModel = (tagIds: Array<ReturnType<typeof id>>): ITaggedModel => {
        return {
            findScore: () => {
                return { tagIds };
            },
            tags: tagCatalogue,
            assignTag: vi.fn().mockResolvedValue(true),
            unassignTag: vi.fn().mockResolvedValue(true),
        };
    };

    /**
     * Renders the identity of a score that carries tags, on a model that only answers the lookups it needs.
     *
     * @param tagIds The tags of the score.
     * @param compact Whether the identity renders in the compact (zen mode) shape.
     * @param dataModel The model to render with; a fresh one when omitted.
     *
     * @returns The rendered container.
     */
    const renderWithTags = (tagIds: Array<ReturnType<typeof id>>, compact = false,
        dataModel: ITaggedModel = createTaggedModel(tagIds)): Element => {
        renderResult = render(
            <ArrangementIdentity
                arrangement={{ id: 5, scoreId: id(1), title: "Samba Test" } as ISbDmArrangement}
                dataModel={dataModel as unknown as ScoreBookDataModel}
                editMode={false}
                stats={statsCaption}
                saveState={ArrangementSaveState.Unchanged}
                compact={compact}
            />,
        );

        return renderResult.container;
    };

    /**
     * @param container The rendered identity.
     *
     * @returns The interactive rows of its tag menu, without the section captions.
     */
    const tagMenuEntries = (container: Element): ITagMenuEntry[] => {
        const rows = container.querySelectorAll<HTMLLIElement>(
            ".arrangementTagMenu .du-dropdown li:not(.dropdown-caption)",
        );

        return Array.from(rows, (row) => {
            return {
                label: row.querySelector(".dropdown-item-label")?.textContent ?? "",
                detail: row.querySelector(".dropdown-item-detail")?.textContent ?? undefined,
                disabled: row.classList.contains("disabled"),
                link: row.querySelector("a")!,
            };
        });
    };

    /**
     * @param container The rendered identity.
     *
     * @returns The labels of every tag the menu lists.
     */
    const tagLabels = (container: Element): string[] => {
        return tagMenuEntries(container).map((entry) => {
            return entry.label;
        });
    };

    /**
     * @param container The rendered identity.
     *
     * @returns The labels of the tags the score carries.
     */
    const assignedTagLabels = (container: Element): string[] => {
        return tagMenuEntries(container).filter((entry) => {
            return entry.detail !== "Add";
        }).map((entry) => {
            return entry.label;
        });
    };

    /**
     * @param container The rendered identity.
     *
     * @returns The labels of the tags that can still be added.
     */
    const availableTagLabels = (container: Element): string[] => {
        return tagMenuEntries(container).filter((entry) => {
            return entry.detail === "Add";
        }).map((entry) => {
            return entry.label;
        });
    };

    /**
     * @param container The rendered identity.
     *
     * @returns The text of every section caption in its tag menu.
     */
    const tagMenuCaptions = (container: Element): string[] => {
        const rows = container.querySelectorAll(".arrangementTagMenu li.dropdown-caption");

        return Array.from(rows, (row) => {
            return row.textContent;
        });
    };

    afterEach(() => {
        renderResult?.unmount();
        cleanup();
        renderResult = null;
    });

    it("renders with the minimum props", () => {
        expect(renderIdentity()).toMatchSnapshot();
    });

    it("renders with all props set", () => {
        const container = renderIdentity({
            className: "zen-identity",
            editMode: true,
            stats: "6/8 • 4 bars • 12 s",
            saveState: ArrangementSaveState.Unsaved,
            compact: true,
        });

        expect(container).toMatchSnapshot();
    });

    it("puts the compact stats inside the read-only name label", () => {
        const container = renderIdentity({ compact: true, editMode: true });
        const title = container.querySelector("#arrangementIdentityTitle");

        expect(title?.tagName).not.toBe("INPUT");
        expect(title?.textContent).toBe(`Samba Test • ${statsCaption}`);
        expect(title?.querySelector(".arrangementIdentityStats")?.textContent).toBe(` • ${statsCaption}`);
        expect(container.querySelector("#scoreStats")).toBeNull();
        expect(container.querySelector(".arrangementIdentitySection")?.textContent).toBe("Score Library");
    });

    it.each([ArrangementSaveState.Unchanged, ArrangementSaveState.Saved, ArrangementSaveState.Unsaved])(
        "omits the save badge in compact mode for state %s", (saveState) => {
            const container = renderIdentity({ compact: true, saveState });

            expect(container.querySelector(".arrangement-save-chip")).toBeNull();
        },
    );

    it("shows the arrangement name and its stats in the title row", () => {
        const container = renderIdentity();

        expect(container.querySelector("#arrangementIdentityTitle")?.textContent).toBe("Samba Test");
        expect(container.querySelector("#scoreStats")?.textContent).toBe(statsCaption);
        expect(container.querySelector(".arrangementIdentityRow #scoreStats")).not.toBeNull();
    });

    it("shows the tags of the loaded score in its tag menu", () => {
        const container = renderWithTags([id(1), id(2)]);

        expect(assignedTagLabels(container)).toEqual(["Caixa", "Ensaio"]);
        expect(availableTagLabels(container)).toEqual(["Tamborim"]);
        expect(tagMenuCaptions(container)).toEqual(["On this score", "Available tags"]);
    });

    it("shows every user tag of the score, however many it carries", () => {
        const container = renderWithTags([id(1), id(2), id(1), id(2), id(1), id(2), id(3)]);

        const labels = assignedTagLabels(container);
        expect(labels.length).toBe(6);
        expect(labels.filter((label) => {
            return label.startsWith("+");
        })).toEqual([]);
    });

    it("leaves the instrument tags out of the menu", () => {
        const container = renderWithTags([id(1), id(3), id(2)]);

        expect(tagLabels(container)).toEqual(["Caixa", "Ensaio", "Tamborim"]);
    });

    it("does not show an instrument tag the current tracks need before it is stored", () => {
        const model = createTaggedModel([id(1)]);
        const container = renderWithTags([id(1)], false, model);

        expect(tagLabels(container)).toEqual(["Caixa", "Tamborim"]);
    });

    it("shows the count of the score's tags on the menu button", () => {
        const container = renderWithTags([id(1), id(3), id(2)]);

        const button = container.querySelector("#arrangementTagsMenu button");
        expect(button?.getAttribute("title")).toBe("Tags");
        expect(container.querySelector(".arrangementTagMenuCount")?.textContent).toBe("2");
    });

    it("omits the available section when every assignable tag is already on the score", () => {
        const container = renderWithTags([id(1), id(4)]);

        expect(availableTagLabels(container)).toEqual([]);
        expect(tagMenuCaptions(container)).toEqual(["On this score"]);
    });

    it("leaves the tags out in compact mode", () => {
        const container = renderWithTags([id(1), id(3), id(2)], true);

        expect(tagLabels(container)).toEqual([]);
        expect(container.querySelector(".arrangementTagMenu")).toBeNull();
    });

    it("leaves the tag menu out while the score carries none and the account cannot change any", () => {
        const model: ITaggedModel = {
            findScore: () => {
                return { tagIds: [] };
            },
            tags: [],
            assignTag: vi.fn(),
            unassignTag: vi.fn(),
        };

        const container = renderWithTags([], false, model);

        expect(container.querySelector(".arrangementTagMenu")).toBeNull();
    });

    it("shows the score's tags without actions when the account cannot change any", () => {
        const model: ITaggedModel = {
            findScore: () => {
                return { tagIds: [id(2)] };
            },
            tags: [tagCatalogue[1]],
            assignTag: vi.fn(),
            unassignTag: vi.fn(),
        };

        const container = renderWithTags([id(2)], false, model);
        const entries = tagMenuEntries(container);

        expect(entries).toHaveLength(1);
        expect(entries[0].label).toBe("Ensaio");
        expect(entries[0].disabled).toBe(true);
        expect(entries[0].detail).toBeUndefined();
        expect(tagMenuCaptions(container)).toEqual(["On this score"]);
    });

    it("takes a tag off the score through its menu entry", () => {
        const model = createTaggedModel([id(1), id(2)]);
        const container = renderWithTags([id(1), id(2)], false, model);

        const entry = tagMenuEntries(container).find((item) => {
            return item.label === "Caixa";
        })!;
        fireEvent.click(entry.link);

        expect(model.unassignTag).toHaveBeenCalledWith(id(1), id(1));
    });

    it("locks the tags the account cannot take off", () => {
        const model = createTaggedModel([id(1), id(2), id(3)]);
        const container = renderWithTags([id(1), id(2), id(3)], false, model);
        const entries = tagMenuEntries(container);

        const caixa = entries.find((entry) => {
            return entry.label === "Caixa";
        })!;
        const ensaio = entries.find((entry) => {
            return entry.label === "Ensaio";
        })!;

        expect(caixa.disabled).toBe(false);
        expect(ensaio.disabled).toBe(true);
        expect(tagLabels(container)).not.toContain("Surdo");

        fireEvent.click(ensaio.link);
        expect(model.unassignTag).not.toHaveBeenCalled();
    });

    it("adds a tag to the score through its menu entry", () => {
        const model = createTaggedModel([id(1)]);
        const container = renderWithTags([id(1)], false, model);

        const entry = tagMenuEntries(container).find((item) => {
            return item.label === "Tamborim";
        })!;
        fireEvent.click(entry.link);

        expect(model.assignTag).toHaveBeenCalledWith(id(1), id(4));
    });

    it("lets the title be edited in edit mode", () => {
        const container = renderIdentity({ editMode: true });

        expect(container.querySelector<HTMLInputElement>("#arrangementIdentityTitle")?.value).toBe("Samba Test");
    });

    it("names the chip after the save state", () => {
        const chipOf = (state: ArrangementSaveState): HTMLElement => {
            renderResult?.unmount();
            renderResult = null;

            return renderIdentity({ saveState: state }).querySelector<HTMLElement>(".arrangement-save-chip")!;
        };

        expect(chipOf(ArrangementSaveState.Unchanged).textContent).toBe("Unchanged");
        expect(chipOf(ArrangementSaveState.Saved).textContent).toBe("Saved");
        expect(chipOf(ArrangementSaveState.Unsaved).textContent).toBe("Unsaved changes");
    });

    it("marks the chip with its own class", () => {
        const chipOf = (state: ArrangementSaveState): HTMLElement => {
            renderResult?.unmount();
            renderResult = null;

            return renderIdentity({ saveState: state }).querySelector<HTMLElement>(".arrangement-save-chip")!;
        };

        expect(chipOf(ArrangementSaveState.Unchanged).classList.contains("uiBadge-neutral")).toBe(true);
        expect(chipOf(ArrangementSaveState.Saved).classList.contains("uiBadge-success")).toBe(true);
        expect(chipOf(ArrangementSaveState.Unsaved).classList.contains("uiBadge-warning")).toBe(true);
    });
});
