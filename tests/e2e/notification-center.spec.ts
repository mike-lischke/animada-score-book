/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { expect, test, type Page } from "@playwright/test";

import type { INotice } from "../../src/i18n/Messages.js";
import { beijaFlorImportPath, expectImportedPolyrhythmSong, routeApi } from "./e2e-test-helpers.js";

/**
 * Fires a notification topic inside the browser page.
 *
 * @param page The Playwright page.
 * @param topic The notification topic to fire.
 * @param notice The message the toast shows.
 *
 * @returns A promise that resolves when the evaluate completes.
 */
const showNotice = (page: Page, topic: "showInfo" | "showWarning" | "showError", notice: INotice): Promise<void> => {
    return page.evaluate(({ t, n }) => {
        void window.__e2e!.requisitions.execute(t, n);
    }, { t: topic, n: notice });
};

test.beforeEach(async ({ page }) => {
    await routeApi(page);
});

test.describe("NotificationCenter", () => {
    test("renders the notification center in the DOM", async ({ page }) => {
        await page.goto(beijaFlorImportPath);
        await expectImportedPolyrhythmSong(page);

        await expect(page.locator(".notification-center")).toBeAttached();
    });

    test("shows a notification when showInfo is called", async ({ page }) => {
        await page.goto(beijaFlorImportPath);
        await expectImportedPolyrhythmSong(page);

        await showNotice(page, "showInfo", { key: "notice.scoreSaved" });

        const toast = page.locator(".toast.info");
        await expect(toast).toBeVisible();
        await expect(toast).toContainText("Score saved.");
        await expect(toast.locator("svg.icon[data-icon='Info']")).toBeVisible();
    });

    test("closes a toast when the close button is clicked", async ({ page }) => {
        await page.goto(beijaFlorImportPath);
        await expectImportedPolyrhythmSong(page);

        await showNotice(page, "showInfo", { key: "notice.scoreSaved" });

        const toast = page.locator(".toast.info");
        await expect(toast).toBeVisible();

        await toast.locator(".close-button").click();

        // Wait for the closing animation to finish.
        await expect(toast).not.toBeAttached({ timeout: 5000 });
    });

    test("closes a toast when Escape key is pressed", async ({ page }) => {
        await page.goto(beijaFlorImportPath);
        await expectImportedPolyrhythmSong(page);

        await showNotice(page, "showInfo", { key: "notice.scoreSaved" });

        const toast = page.locator(".toast.info");
        await expect(toast).toBeVisible();

        await page.keyboard.press("Escape");

        // The toast should transition to "removing" and then be detached.
        await expect(toast).toHaveClass(/removing/);
        await expect(toast).not.toBeAttached({ timeout: 5000 });
    });

    test("shows warning and error notifications with correct icons", async ({ page }) => {
        await page.goto(beijaFlorImportPath);
        await expectImportedPolyrhythmSong(page);

        await showNotice(page, "showWarning", { key: "notice.entryNotSaved" });
        await showNotice(page, "showError", { key: "notice.mp3ExportFailed" });

        const warningToast = page.locator(".toast.warning");
        await expect(warningToast).toBeVisible();
        await expect(warningToast).toContainText("The entry could not be saved.");
        await expect(warningToast.locator("svg.icon[data-icon='Warning']")).toBeVisible();

        const errorToast = page.locator(".toast.error");
        await expect(errorToast).toBeVisible();
        await expect(errorToast).toContainText("The MP3 could not be exported.");
        await expect(errorToast.locator("svg.icon[data-icon='Error']")).toBeVisible();
    });

    test("toggles the history view from the footer's notification button", async ({ page }) => {
        await page.goto(beijaFlorImportPath);
        await expectImportedPolyrhythmSong(page);

        // Show a notification first so there is content in the history.
        await showNotice(page, "showInfo", { key: "notice.scoreSaved" });
        await expect(page.locator(".toast.info")).toBeVisible();

        // Click the notification button while the toast is still visible. Closing a toast
        // removes it from both main and history lists, so we open history first.
        const bellButton = page.locator("#showNotificationHistory");
        await expect(bellButton).toBeVisible();
        await bellButton.click();

        const nc = page.locator(".notification-center.history");
        await expect(nc).toBeVisible();
        await expect(nc.locator("#historyHeader")).toBeVisible();
        await expect(nc.locator("#historyContainer .toast")).toContainText("Score saved.");

        // Close history via Escape.
        await page.keyboard.press("Escape");
        await expect(nc).not.toBeVisible({ timeout: 3000 });
    });

    test("clears all notifications from history", async ({ page }) => {
        await page.goto(beijaFlorImportPath);
        await expectImportedPolyrhythmSong(page);

        // Show a notification first (so the history is not empty).
        await showNotice(page, "showInfo", { key: "notice.scoreSaved" });
        await expect(page.locator(".toast.info")).toBeVisible();

        // Open history while the toast is still visible.
        await page.locator("#showNotificationHistory").click();

        const nc = page.locator(".notification-center.history");
        await expect(nc).toBeVisible();
        await expect(nc.locator("#historyContainer .toast")).toHaveCount(1);

        // Click "Clear All Notifications" (first button in the history header).
        await nc.locator("#historyHeader .du-btn").first().click();

        await expect(nc.locator("#historyHeader")).toContainText("NO NOTIFICATIONS");
        await expect(nc.locator("#historyContainer .toast")).toHaveCount(0);
    });

    test("toggles silent mode and suppresses non-error toasts", async ({ page }) => {
        await page.goto(beijaFlorImportPath);
        await expectImportedPolyrhythmSong(page);

        // Open history and enable silent mode (second button in the header).
        await page.locator("#showNotificationHistory").click();

        const nc = page.locator(".notification-center.history");
        await expect(nc).toBeVisible();
        await nc.locator("#historyHeader .du-btn").nth(1).click();

        // Close history.
        await page.locator("#showNotificationHistory").click();

        // The footer's notification button should now show a slash icon.
        const bellItem = page.locator("#showNotificationHistory");
        await expect(bellItem.locator("svg.icon[data-icon^='BellSlash']")).toBeVisible();

        // Info notifications should be suppressed in silent mode.
        await showNotice(page, "showInfo", { key: "notice.scoreSaved" });
        await expect(page.locator(".toast")).toHaveCount(0);

        // But they should still land in history.
        await page.locator("#showNotificationHistory").click();
        await expect(nc.locator("#historyContainer .toast")).toContainText("Score saved.");
    });

    test("shows error notifications even in silent mode", async ({ page }) => {
        await page.goto(beijaFlorImportPath);
        await expectImportedPolyrhythmSong(page);

        // Enable silent mode via history header.
        await page.locator("#showNotificationHistory").click();
        const nc = page.locator(".notification-center.history");
        await nc.locator("#historyHeader .du-btn").nth(1).click();
        await page.locator("#showNotificationHistory").click();

        // Error must bypass silent mode.
        await showNotice(page, "showError", { key: "notice.mp3ExportFailed" });

        const errorToast = page.locator(".toast.error");
        await expect(errorToast).toBeVisible();
        await expect(errorToast).toContainText("The MP3 could not be exported.");
    });
});
