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

    /** The instrument tags the loaded arrangement needs, which follow the tracks. */
    arrangementInstrumentTagIds: Array<ReturnType<typeof id>>;
    assignTag: ReturnType<typeof vi.fn>;
    unassignTag: ReturnType<typeof vi.fn>;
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
        const instrumentTagIds = tagIds.filter((tagId) => {
            return tagCatalogue.some((tag) => {
                return tag.id === tagId && tag.instrumentId !== undefined;
            });
        });

        return {
            findScore: () => {
                return { tagIds };
            },
            tags: tagCatalogue,
            arrangementInstrumentTagIds: instrumentTagIds,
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
     * @returns The captions of the tag badges its line shows.
     */
    const tagCaptions = (container: Element): Array<string | null> => {
        const badges = container.querySelectorAll(".arrangementIdentityTags .tag-input-tag");

        return Array.from(badges, (badge) => {
            return badge.textContent;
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

    it("shows the tags of the loaded score below its name", () => {
        const container = renderWithTags([id(1), id(2)]);

        expect(tagCaptions(container)).toEqual(["Caixa", "Ensaio"]);
    });

    it("shows every tag of the score, however many it carries", () => {
        const container = renderWithTags([id(1), id(2), id(1), id(2), id(1), id(2), id(3)]);

        expect(tagCaptions(container).length).toBe(7);
        expect(tagCaptions(container).filter((caption) => {
            return caption?.startsWith("+");
        })).toEqual([]);
    });

    it("shows the instrument tags as well", () => {
        const container = renderWithTags([id(1), id(3), id(2)]);

        expect(tagCaptions(container)).toEqual(["Surdo", "Caixa", "Ensaio"]);
    });

    it("puts the instrument tags before the user tags, separated by a group gap", () => {
        const container = renderWithTags([id(1), id(3), id(2)]);

        const badges = container.querySelectorAll(".arrangementIdentityTags .tag-input-tag");

        expect(badges[0].classList.contains("tag-input-tag-group-start")).toBe(false);
        expect(badges[1].classList.contains("tag-input-tag-group-start")).toBe(true);
    });

    it("shows an instrument tag the current tracks need before it is stored", () => {
        const model = createTaggedModel([id(1)]);
        model.arrangementInstrumentTagIds = [id(3)];

        const container = renderWithTags([id(1)], false, model);

        expect(tagCaptions(container)).toEqual(["Surdo", "Caixa"]);
    });

    it("hides the instrument tag once its last track is gone", () => {
        const model = createTaggedModel([id(1), id(3)]);
        model.arrangementInstrumentTagIds = [];

        const container = renderWithTags([id(1), id(3)], false, model);

        expect(tagCaptions(container)).toEqual(["Caixa"]);
    });

    it("shows the tags below the title in compact mode", () => {
        const container = renderWithTags([id(1), id(3), id(2)], true);

        expect(tagCaptions(container)).toEqual(["Surdo", "Caixa", "Ensaio"]);
    });

    it("leaves the tag line out while the score carries none and the account cannot change any", () => {
        const model: ITaggedModel = {
            findScore: () => {
                return { tagIds: [] };
            },
            tags: [],
            arrangementInstrumentTagIds: [],
            assignTag: vi.fn(),
            unassignTag: vi.fn(),
        };

        const container = renderWithTags([], false, model);

        expect(container.querySelector(".arrangementIdentityTagRow")).toBeNull();
    });

    it("ends the tags of a score the account manages in the button that adds one", () => {
        const container = renderWithTags([id(1)]);

        const field = container.querySelector(".arrangementIdentityTagRow .tag-input")!;
        const badge = field.querySelector(".tag-input-tag")!;
        const button = field.querySelector(".tag-input-add-button")!;

        expect(field.querySelector("input")).toBeNull();
        expect(button).not.toBeNull();
        expect(badge.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("keeps the tag field out of the compact identity", () => {
        const container = renderWithTags([id(1)], true);

        expect(container.querySelector(".tag-input-close-button")).toBeNull();
        expect(tagCaptions(container)).toEqual(["Caixa"]);
    });

    it("takes a tag off the score through its close button", () => {
        const model = createTaggedModel([id(1), id(2)]);
        const container = renderWithTags([id(1), id(2)], false, model);

        fireEvent.click(container.querySelector(".arrangementIdentityTagRow .tag-input-close-button")!);

        expect(model.unassignTag).toHaveBeenCalledWith(id(1), id(1));
    });

    it("locks the tags the account cannot take off", () => {
        const container = renderWithTags([id(1), id(2), id(3)]);

        const closeButtons = container.querySelectorAll(".arrangementIdentityTagRow .tag-input-close-button");

        expect(closeButtons.length).toBe(1);
    });

    it("puts a tag on the score from the picker", () => {
        const model = createTaggedModel([id(1)]);
        const container = renderWithTags([id(1)], false, model);

        fireEvent.click(container.querySelector(".arrangementIdentityTagRow .tag-input-add-button")!);

        const pill = document.body.querySelector<HTMLElement>(".tag-input-picker-pill")!;
        pill.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));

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
