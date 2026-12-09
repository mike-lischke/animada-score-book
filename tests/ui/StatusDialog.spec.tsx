/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/preact";
import { createRef, type FunctionComponent } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StatusDialog, type IStatusContent } from "../../src/components/ui/composites/StatusDialog.js";
import { UIIcon } from "../../src/components/ui/framework/UIIcon.js";
import { requireCurrent } from "../unit-test-helpers.js";

interface IRenderDialogOptions {
    onClose?: () => void;
    closeOnEscape?: boolean;
}

describe("StatusDialog", { concurrent: false }, () => {
    let renderResult: RenderResult | null;

    const disconnected: IStatusContent = {
        icon: UIIcon.Error,
        title: "Backend Connection Lost",
        message: "The application cannot function without the backend.",
        detail: "connect ECONNREFUSED",
        showSpinner: true,
    };

    beforeEach(() => {
        renderResult = null;
    });

    afterEach(() => {
        renderResult?.unmount();
        cleanup();
        renderResult = null;
        vi.restoreAllMocks();
    });

    const renderDialog = (options?: IRenderDialogOptions): StatusDialog => {
        const { onClose, closeOnEscape } = options ?? {};
        const ref = createRef<StatusDialog>();
        const Wrapper: FunctionComponent = () => {
            return <StatusDialog ref={ref} dialogId="backendDisconnectedDialog" onClose={onClose}
                closeOnEscape={closeOnEscape} />;
        };

        renderResult = render(<Wrapper />);

        return requireCurrent(ref);
    };

    const waitForDialog = async (): Promise<HTMLElement> => {
        await waitFor(() => {
            expect(document.body.querySelector("#backendDisconnectedDialog")).toBeTruthy();
        });

        return document.body.querySelector<HTMLElement>("#backendDisconnectedDialog")!;
    };

    it("shows the title, message, detail and spinner", async () => {
        const dialog = renderDialog();
        dialog.show(disconnected);

        const host = await waitForDialog();

        expect(host.textContent).toContain("Backend Connection Lost");
        expect(host.textContent).toContain("The application cannot function without the backend.");
        expect(host.textContent).toContain("connect ECONNREFUSED");
        expect(host.querySelector(".progressIndicatorHost")).toBeTruthy();
    });

    it("keeps the fields an update does not mention", async () => {
        const dialog = renderDialog();
        dialog.show(disconnected);

        const host = await waitForDialog();
        dialog.update({ title: "Backend Connection Restored!", showSpinner: false });

        await waitFor(() => {
            expect(host.textContent).toContain("Backend Connection Restored!");
        });

        expect(host.textContent).toContain("The application cannot function without the backend.");
        expect(host.textContent).toContain("connect ECONNREFUSED");
        expect(host.querySelector(".progressIndicatorHost")).toBeNull();
    });

    it("closes and reports the close when it dismisses itself", async () => {
        const onClose = vi.fn();
        const dialog = renderDialog({ onClose });
        dialog.show(disconnected);

        await waitForDialog();
        dialog.dismiss();

        await waitFor(() => {
            expect(document.body.querySelector("#backendDisconnectedDialog")).toBeNull();
        });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("stays open on Escape unless closeOnEscape is set", async () => {
        const onClose = vi.fn();
        const dialog = renderDialog({ onClose });
        dialog.show(disconnected);

        await waitForDialog();
        fireEvent.keyDown(window, { key: "Escape" });

        expect(document.body.querySelector("#backendDisconnectedDialog")).toBeTruthy();
        expect(onClose).not.toHaveBeenCalled();
    });

    it("closes on Escape and reports the close when closeOnEscape is set", async () => {
        const onClose = vi.fn();
        const dialog = renderDialog({ onClose, closeOnEscape: true });
        dialog.show(disconnected);

        await waitForDialog();
        fireEvent.keyDown(window, { key: "Escape" });

        await waitFor(() => {
            expect(document.body.querySelector("#backendDisconnectedDialog")).toBeNull();
        });
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
