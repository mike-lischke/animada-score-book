/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/preact";
import { createRef, type FunctionComponent } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    NewScoreDialog, type INewScoreResult, type INewScoreShowOptions
} from "../../src/components/ui/composites/NewScoreDialog.js";
import type { ISelectionDialogItem } from "../../src/components/ui/composites/SelectionDialog.js";
import { DialogResponseClosure } from "../../src/components/ui/framework/Dialog.js";
import { Device } from "../../src/core/Device.js";
import { requireCurrent } from "../unit-test-helpers.js";
import { instrumentIdOf } from "../instrument-ids.js";

describe("NewScoreDialog", { concurrent: false }, () => {
    let renderResult: RenderResult | null;

    const items: ISelectionDialogItem[] = [
        { id: "a", label: "Agogô" },
        { id: "b", label: "Caixa" },
        { id: "c", label: "Surdo" },
    ];

    beforeEach(() => {
        renderResult = null;
    });

    afterEach(() => {
        renderResult?.unmount();
        cleanup();
        renderResult = null;
        vi.restoreAllMocks();
    });

    const renderDialog = (): NewScoreDialog => {
        const ref = createRef<NewScoreDialog>();
        const Wrapper: FunctionComponent = () => {
            return <NewScoreDialog ref={ref} />;
        };

        renderResult = render(<Wrapper />);

        return requireCurrent(ref);
    };

    const show = (dialog: NewScoreDialog, options?: INewScoreShowOptions): Promise<INewScoreResult | undefined> => {
        return dialog.show(options ?? { items });
    };

    it("renders form fields, instruments and buttons", async () => {
        const dialog = renderDialog();
        const promise = show(dialog);

        await waitFor(() => {
            expect(document.body.querySelector("#newScoreTitle")).toBeTruthy();
        });

        expect(document.body.querySelector("#newScoreTimeSignature")).toBeTruthy();
        expect(document.body.querySelector("#newScoreBars")).toBeTruthy();
        expect(document.body.querySelector("#newScoreTempo")).toBeTruthy();
        expect(document.body.querySelector("[data-selection-id='a']")).toBeTruthy();
        expect(document.body.querySelector("[data-selection-id='b']")).toBeTruthy();
        expect(document.body.querySelector("[data-selection-id='c']")).toBeTruthy();
        expect(document.body.querySelector("#accept")).toBeTruthy();
        expect(document.body.querySelector("#cancel")).toBeTruthy();

        fireEvent.click(document.body.querySelector("#cancel")!);
        await expect(promise).resolves.toMatchObject({ closure: DialogResponseClosure.Cancel });
    });

    it("puts the cursor into the title field when it opens on a desktop", async () => {
        const dialog = renderDialog();
        const promise = show(dialog);

        await waitFor(() => {
            expect(document.activeElement?.id).toBe("newScoreTitle");
        });

        fireEvent.click(document.body.querySelector("#cancel")!);
        await promise;
    });

    it("keeps the focus off the title field when it opens on a phone", async () => {
        vi.spyOn(Device, "isMobile", "get").mockReturnValue(true);

        const dialog = renderDialog();
        const promise = show(dialog);

        const dialogElement = await waitFor(() => {
            const element = document.body.querySelector<HTMLElement>(".dialog");
            expect(element).toBeTruthy();

            return element!;
        });

        expect(document.activeElement).toBe(dialogElement);
        expect(document.body.querySelector("#newScoreTitle")).not.toBe(document.activeElement);

        fireEvent.click(document.body.querySelector("#cancel")!);
        await promise;
    });

    it("returns the entered values and remaining instruments on accept", async () => {
        const dialog = renderDialog();
        const promise = show(dialog);

        await waitFor(() => {
            expect(document.body.querySelector("#newScoreTitle")).toBeTruthy();
        });

        const titleInput = document.body.querySelector<HTMLInputElement>("#newScoreTitle")!;
        fireEvent.input(titleInput, { target: { value: "My Samba" } });

        const tempoInput = document.body.querySelector<HTMLInputElement>("#newScoreTempo")!;
        fireEvent.input(tempoInput, { target: { value: "132" } });

        const barsInput = document.body.querySelector<HTMLInputElement>("#newScoreBars")!;
        fireEvent.input(barsInput, { target: { value: "4" } });

        const signatureSelect = document.body.querySelector<HTMLSelectElement>("#newScoreTimeSignature")!;
        fireEvent.input(signatureSelect, { target: { value: "6/8" } });

        // All instruments are selected by default; deselect Caixa.
        fireEvent.click(document.body.querySelector("[data-selection-id='b']")!);

        fireEvent.click(document.body.querySelector("#accept")!);

        const result = await promise;

        expect(result?.closure).toBe(DialogResponseClosure.Accept);
        expect(result?.title).toBe("My Samba");
        expect(result?.timeSignature).toBe("6/8");
        expect(result?.pulse).toBe("3/8");
        expect(result?.barCount).toBe(4);
        expect(result?.tempo).toBe(132);
        expect(result?.selectedItems.map((item) => {
            return item.id;
        })).toEqual(["a", "c"]);
    });

    it("uses defaults for title and timing on accept without edits", async () => {
        const dialog = renderDialog();
        const promise = show(dialog);

        await waitFor(() => {
            expect(document.body.querySelector("#accept")).toBeTruthy();
        });

        fireEvent.click(document.body.querySelector("#accept")!);

        const result = await promise;

        expect(result?.closure).toBe(DialogResponseClosure.Accept);
        expect(result?.title).toBe("Untitled Arrangement");
        expect(result?.timeSignature).toBe("4/4");
        expect(result?.pulse).toBe("1/4");
        expect(result?.barCount).toBe(1);
        expect(result?.tempo).toBe(110);
        expect(result?.selectedItems).toHaveLength(3);
    });

    it("falls back to defaults for invalid bar count and tempo", async () => {
        const dialog = renderDialog();
        const promise = show(dialog);

        await waitFor(() => {
            expect(document.body.querySelector("#newScoreTempo")).toBeTruthy();
        });

        const tempoInput = document.body.querySelector<HTMLInputElement>("#newScoreTempo")!;
        fireEvent.input(tempoInput, { target: { value: "abc" } });

        const barsInput = document.body.querySelector<HTMLInputElement>("#newScoreBars")!;
        fireEvent.input(barsInput, { target: { value: "0" } });

        fireEvent.click(document.body.querySelector("#accept")!);

        const result = await promise;

        expect(result?.barCount).toBe(1);
        expect(result?.tempo).toBe(110);
    });

    it("pre-fills the dialog from the last-used creation settings", async () => {
        const dialog = renderDialog();

        const instrumentItems: ISelectionDialogItem[] = [
            { id: instrumentIdOf("a"), label: "Agogô" },
            { id: instrumentIdOf("1"), label: "Chocalho" },
            { id: instrumentIdOf("2"), label: "Tamborim" },
        ];

        const promise = dialog.show({
            items: instrumentItems,
            defaultSettings: {
                timeSignature: "6/8",
                tempo: "132",
                barCount: 4,
                instruments: [instrumentIdOf("1"), instrumentIdOf("2")],
            },
        });

        await waitFor(() => {
            expect(document.body.querySelector("#newScoreTempo")).toBeTruthy();
        });

        const tempoInput = document.body.querySelector<HTMLInputElement>("#newScoreTempo")!;
        expect(tempoInput.value).toBe("132");

        const barsInput = document.body.querySelector<HTMLInputElement>("#newScoreBars")!;
        expect(barsInput.value).toBe("4");

        const signatureSelect = document.body.querySelector<HTMLSelectElement>("#newScoreTimeSignature")!;
        expect(signatureSelect.value).toBe("6/8");

        const selectionOf = (typeId: string): Element => {
            return document.body.querySelector(`[data-selection-id='${instrumentIdOf(typeId)}']`)!;
        };

        expect(selectionOf("a").className).not.toContain("is-selected");
        expect(selectionOf("1").className).toContain("is-selected");
        expect(selectionOf("2").className).toContain("is-selected");

        fireEvent.click(document.body.querySelector("#cancel")!);
        await promise;
    });
});
