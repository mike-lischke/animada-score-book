/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { act, cleanup, fireEvent, render } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    NotificationCenter, renderNotificationCenter,
} from "../../src/components/ui/NotificationCenter/NotificationCenter.js";
import type { INotice } from "../../src/i18n/Messages.js";
import { Language } from "../../src/i18n/Language.js";
import { Messages } from "../../src/i18n/Messages.js";
import { requisitions } from "../../src/supplement/Requisitions.js";

/**
 * Builds a notice whose rendered text names the toast, so a test can tell the toasts apart.
 *
 * @param name The name to show in the notice.
 *
 * @returns The notice.
 */
const namedNotice = (name: string): INotice => {
    return { key: "notice.signedInAs", params: { name } };
};

describe("NotificationCenter", { concurrent: false }, () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.restoreAllMocks();
        requisitions.unregister();
    });

    afterEach(() => {
        vi.useRealTimers();
        cleanup();
        requisitions.unregister();
    });

    it("renders the notification center DOM", () => {
        const { container } = render(renderNotificationCenter());

        expect(container.querySelector(".notification-center")).not.toBeNull();
    });

    it("has no toasts initially", () => {
        const { container } = render(renderNotificationCenter());

        expect(container.querySelectorAll(".toast")).toHaveLength(0);
    });

    it("shows an info notification with correct icon and text", async () => {
        const { container } = render(renderNotificationCenter());

        await act(() => {
            void NotificationCenter.showInfo({ key: "notice.archiveDownloaded" });
        });

        const toasts = container.querySelectorAll(".toast");
        expect(toasts).toHaveLength(1);
        expect(toasts[0].textContent).toContain("Archive downloaded.");
        expect(toasts[0].querySelector("svg.icon[data-icon='Info']")).not.toBeNull();
    });

    it("shows a warning notification with correct icon", async () => {
        const { container } = render(renderNotificationCenter());

        await act(() => {
            void NotificationCenter.showWarning({ key: "notice.signInToSave" });
        });

        const toasts = container.querySelectorAll(".toast");
        expect(toasts).toHaveLength(1);
        expect(toasts[0].textContent).toContain("Sign in to save this score.");
        expect(toasts[0].querySelector("svg.icon[data-icon='Warning']")).not.toBeNull();
    });

    it("shows an error notification with correct icon", async () => {
        const { container } = render(renderNotificationCenter());

        await act(() => {
            void NotificationCenter.showError({ key: "notice.noEditPermission" });
        });

        const toasts = container.querySelectorAll(".toast");
        expect(toasts).toHaveLength(1);
        expect(toasts[0].textContent).toContain("You do not have permission to edit this score.");
        expect(toasts[0].querySelector("svg.icon[data-icon='Error']")).not.toBeNull();
    });

    it("removes a toast when close button is clicked", async () => {
        const { container } = render(renderNotificationCenter());

        await act(() => {
            void NotificationCenter.showInfo({ key: "notice.scoreUrlCopied" });
        });

        let toasts = container.querySelectorAll(".toast");
        expect(toasts).toHaveLength(1);

        const closeButton = toasts[0].querySelector(".close-button")!;
        await act(() => {
            fireEvent.click(closeButton);
        });

        // closeToast sets state="removing" and waits for animationend.
        toasts[0].dispatchEvent(new Event("animationend"));

        await act(() => {
            // Force re-render after transitionend handler runs.
        });

        toasts = container.querySelectorAll(".toast");
        expect(toasts).toHaveLength(0);
    });

    it("limits visible toasts to 3 after older ones finish adding", async () => {
        const { container } = render(renderNotificationCenter());

        await act(() => {
            void NotificationCenter.showInfo(namedNotice("1st"));
        });
        await act(() => {
            void NotificationCenter.showInfo(namedNotice("2nd"));
        });
        await act(() => {
            void NotificationCenter.showInfo(namedNotice("3rd"));
        });

        // Trigger transitionend on each toast to move them from adding → normal.
        const toastsAfter3 = container.querySelectorAll(".toast");
        for (const t of toastsAfter3) {
            t.classList.remove("adding");
            t.dispatchEvent(new Event("transitionend"));
        }

        await act(() => {
            void NotificationCenter.showInfo(namedNotice("4th"));
        });

        const toasts = container.querySelectorAll(".toast");
        expect(toasts.length).toBeLessThanOrEqual(3);
        expect(container.textContent).not.toContain("1st");
        expect(container.textContent).toContain("4th");
    });

    it("auto-hides info toast after 5 s default timeout", async () => {
        const { container } = render(renderNotificationCenter());

        await act(() => {
            void NotificationCenter.showInfo({ key: "notice.scoreSaved" });
        });

        // Move past the adding state.
        const toast = container.querySelector(".toast")!;
        toast.classList.remove("adding");

        expect(container.textContent).toContain("Score saved.");

        await act(() => {
            vi.advanceTimersByTime(6000);
        });

        // Trigger the animationend to complete removal.
        toast.dispatchEvent(new Event("animationend"));

        await act(() => {
            // Force a re-render after the event.
        });

        expect(container.querySelectorAll(".toast")).toHaveLength(0);
        expect(container.textContent).not.toContain("Score saved.");
    });

    it("shows a notice in the language the app switched to", async () => {
        Messages.setLanguage(Language.German);

        const { container } = render(renderNotificationCenter());

        await act(() => {
            void NotificationCenter.showInfo({ key: "notice.scoreSaved" });
        });

        expect(container.querySelector(".toast")?.textContent).toContain("Partitur gespeichert.");
    });

    it("keeps error toasts visible beyond the info timeout", async () => {
        const { container } = render(renderNotificationCenter());

        await act(() => {
            void NotificationCenter.showError({ key: "notice.saveUnreachable" });
        });

        // Move past the adding state.
        const toast = container.querySelector(".toast")!;
        toast.classList.remove("adding");

        await act(() => {
            vi.advanceTimersByTime(6000);
        });

        expect(container.querySelectorAll(".toast")).toHaveLength(1);
        expect(container.textContent).toContain("Save failed");
    });
});
