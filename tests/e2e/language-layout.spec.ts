/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { expect, test, type TestInfo } from "@playwright/test";

import { routeApi, setupAuthenticatedSession } from "./e2e-test-helpers.js";

interface ILanguageCase {
    /** The language tag the stored preference states. */
    tag: string;

    /** The settings dialog title in that language. */
    settingsTitle: string;

    /** The archive dialog title in that language. */
    archiveTitle: string;

    /** The word for a bar, which the footer counts. */
    barWord: string;
}

const languages: readonly ILanguageCase[] = [
    { tag: "en", settingsTitle: "Settings", archiveTitle: "Backup & Restore", barWord: "Bar" },
    { tag: "de", settingsTitle: "Einstellungen", archiveTitle: "Sichern & Wiederherstellen", barWord: "Takt" },
    { tag: "pt", settingsTitle: "Definições", archiveTitle: "Cópia de segurança e restauro", barWord: "Compasso" },
    { tag: "pt-BR", settingsTitle: "Configurações", archiveTitle: "Backup e restauração", barWord: "Compasso" },
];

/**
 * @param testInfo The running test, which names the file.
 * @param language The language of the run.
 * @param dialog The dialog the screenshot shows.
 *
 * @returns The path the screenshot is written to, inside the test's own output folder.
 */
const screenshotPath = (testInfo: TestInfo, language: ILanguageCase, dialog: string): string => {
    return testInfo.outputPath(`${language.tag}-${dialog}.png`);
};

test.describe("interface language", () => {
    for (const language of languages) {
        test(`shows the ${language.tag} interface from the stored preference`, async ({ page }, testInfo) => {
            await routeApi(page);

            // The catch-all of routeApi answers whoami with a placeholder; registering the session after it makes
            // the administrator the caller the app sees.
            await setupAuthenticatedSession(page);

            // A stored preference is what a restart reads, so seeding it checks the same path a reload takes.
            await page.addInitScript((tag: string) => {
                window.localStorage.setItem("asb-ui-settings", JSON.stringify({ language: tag }));
            }, language.tag);

            await page.goto("/");

            await expect(page.locator("html")).toHaveAttribute("lang", language.tag);

            const settingsButton = page.locator(".displayOptionsButton");

            await expect(settingsButton).toHaveAttribute("title", language.settingsTitle);
            await expect(page.locator(".appFooterRange")).toContainText(language.barWord);

            // A longer translation must not push the save chip out of the header: the row ellipsizes instead.
            const overflow = await page.evaluate(() => {
                const chip = document.querySelector(".arrangement-save-chip");
                const row = document.querySelector(".arrangementIdentityRow");

                return {
                    chip: chip === null ? -1 : chip.scrollWidth - chip.clientWidth,
                    row: row === null ? -1 : row.scrollWidth - row.clientWidth,
                };
            });

            expect(overflow, `the header of ${language.tag} clips`).toEqual({ chip: 0, row: 0 });

            await page.screenshot({ path: screenshotPath(testInfo, language, "shell") });

            await settingsButton.click();

            const settingsDialog = page.locator("#settingsDialog");

            await expect(settingsDialog).toBeVisible();
            await expect(settingsDialog).toContainText(language.settingsTitle);
            await page.screenshot({ path: screenshotPath(testInfo, language, "settings") });

            await page.keyboard.press("Escape");
            await expect(settingsDialog).toBeHidden();

            const userMenuButton = page.locator("#userMenu button").first();

            await userMenuButton.click();

            const menu = page.locator("ul[popover]").filter({ hasText: language.archiveTitle });

            await expect(menu).toBeVisible();
            await menu.locator("li a").filter({ hasText: language.archiveTitle }).click();

            const archiveDialog = page.locator("#archiveDialog");

            await expect(archiveDialog).toBeVisible();
            await expect(archiveDialog).toContainText(language.archiveTitle);
            await page.screenshot({ path: screenshotPath(testInfo, language, "archive") });
        });
    }
});
