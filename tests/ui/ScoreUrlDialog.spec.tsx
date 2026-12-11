/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/preact";
import { createRef, type FunctionComponent } from "preact";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    ScoreUrlDialog, type IScoreUrlDialogOptions, type IScoreUrlResult
} from "../../src/components/ui/composites/ScoreUrlDialog.js";
import { DialogResponseClosure } from "../../src/components/ui/framework/Dialog.js";
import { UIIcon } from "../../src/components/ui/framework/UIIcon.js";
import { requireCurrent } from "../unit-test-helpers.js";

describe("ScoreUrlDialog", { concurrent: false }, () => {
    let renderResult: RenderResult | null;

    const importOptions: IScoreUrlDialogOptions = {
        id: "importScoreDialog",
        caption: "Import Score",
        icon: UIIcon.CloudDownload,
        placeholder: "https://<host-name>/?t=...",
    };

    beforeEach(() => {
        renderResult = null;
    });

    afterEach(() => {
        renderResult?.unmount();
        cleanup();
        renderResult = null;
    });

    const renderDialog = (): ScoreUrlDialog => {
        const ref = createRef<ScoreUrlDialog>();
        const Wrapper: FunctionComponent = () => {
            return <ScoreUrlDialog ref={ref} />;
        };

        renderResult = render(<Wrapper />);

        return requireCurrent(ref);
    };

    const show = (dialog: ScoreUrlDialog, options?: Partial<IScoreUrlDialogOptions>): Promise<IScoreUrlResult> => {
        return dialog.show({ ...importOptions, ...options });
    };

    it("renders the caption, the field label, the placeholder and a pre-filled link", async () => {
        const dialog = renderDialog();
        const promise = show(dialog, { value: "https://example.com/?t=Bolero" });

        await waitFor(() => {
            expect(document.body.querySelector("#importScoreDialog")).toBeTruthy();
        });

        const host = document.body.querySelector("#importScoreDialog")!;
        const field = host.querySelector<HTMLInputElement>("#scoreUrl")!;

        expect(host.textContent).toContain("Import Score");
        expect(host.textContent).toContain("Score URL:");
        expect(field.value).toBe("https://example.com/?t=Bolero");
        expect(field.placeholder).toBe("https://<host-name>/?t=...");

        fireEvent.click(host.querySelector("#cancel")!);
        await expect(promise).resolves.toMatchObject({ closure: DialogResponseClosure.Cancel, url: "" });
    });

    it("hands back the trimmed link when the user accepts", async () => {
        const dialog = renderDialog();
        const promise = show(dialog);

        await waitFor(() => {
            expect(document.body.querySelector("#scoreUrl")).toBeTruthy();
        });

        const field = document.body.querySelector("#scoreUrl")!;
        fireEvent.input(field, { target: { value: "  https://example.com/?t=Bolero  " } });
        fireEvent.click(document.body.querySelector("#accept")!);

        await expect(promise).resolves.toMatchObject({
            closure: DialogResponseClosure.Accept,
            url: "https://example.com/?t=Bolero",
        });
    });

    it("accepts with Enter and reports an empty field as an empty link", async () => {
        const dialog = renderDialog();
        const promise = show(dialog);

        await waitFor(() => {
            expect(document.body.querySelector("#scoreUrl")).toBeTruthy();
        });

        fireEvent.keyDown(document.body.querySelector("#scoreUrl")!, { key: "Enter" });

        await expect(promise).resolves.toMatchObject({ closure: DialogResponseClosure.Accept, url: "" });
    });

    it("cancels on Escape", async () => {
        const dialog = renderDialog();
        const promise = show(dialog);

        await waitFor(() => {
            expect(document.body.querySelector("#importScoreDialog")).toBeTruthy();
        });

        fireEvent.keyDown(window, { key: "Escape" });

        await expect(promise).resolves.toMatchObject({ closure: DialogResponseClosure.Cancel, url: "" });
    });
});
