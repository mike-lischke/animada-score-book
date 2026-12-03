/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { expect, test, type Page } from "@playwright/test";

import { routeApi, setupAuthenticatedSession } from "./e2e-test-helpers.js";

const archiveBody = JSON.stringify({ format: "animada-score-book-archive", formatVersion: 1 });

const planWith = (blockers: unknown[], objects: unknown[], warnings: unknown[] = []): Record<string, unknown> => {
    return {
        archiveDigest: "a".repeat(64),
        planDigest: "b".repeat(64),
        destinationDigest: "c".repeat(64),
        ownerAccountId: "AAAAAAAAAAAAAAAB",
        objects,
        reserved: [],
        blockers,
        warnings,
    };
};

/**
 * Opens the Backup & Restore dialog through the user menu.
 *
 * @param page The Playwright page.
 */
const openArchiveDialog = async (page: Page): Promise<void> => {
    const userMenuButton = page.locator("#userMenu button").first();

    await expect(userMenuButton).toBeVisible();
    await userMenuButton.click();

    const popover = page.locator("ul[popover]").filter({ hasText: "Backup & Restore" });

    await expect(popover).toBeVisible();
    await popover.locator("li a").filter({ hasText: "Backup & Restore" }).click();
    await expect(page.locator("#archiveDialog")).toBeVisible();
};

/**
 * Selects an archive file in the dialog.
 *
 * @param page The Playwright page.
 * @param content The file content.
 */
const chooseArchive = async (page: Page, content: string): Promise<void> => {
    await page.locator("#archiveDialog #archive-file").setInputFiles({
        name: "archive.json",
        mimeType: "application/json",
        buffer: Buffer.from(content),
    });
};

test.describe("Backup & Restore dialog", () => {
    test.beforeEach(async ({ page }) => {
        await routeApi(page);

        // The catch-all of routeApi answers whoami with a placeholder; registering the session after it makes the
        // administrator the caller the app sees.
        await setupAuthenticatedSession(page);
    });

    test("offers export and restore to an administrator", async ({ page }) => {
        await page.goto("/");
        await openArchiveDialog(page);

        const dialog = page.locator("#archiveDialog");

        await expect(dialog).toContainText("Backup & Restore");
        await expect(dialog).toContainText("never contains accounts");
        await expect(dialog.locator("#archive-export")).toBeVisible();
        await expect(dialog.locator("#archive-file")).toBeVisible();
        await expect(dialog.locator("#archive-preview")).toBeDisabled();

        for (const area of ["groups", "scores", "instruments", "tags", "setLists", "setListEntries"]) {
            await expect(dialog.locator(`#archive-area-${area}`)).toBeChecked();
        }
    });

    const closeActions: Array<{ name: string; close: (page: Page) => Promise<void>; }> = [
        {
            name: "the Close button",
            close: async (page) => {
                await page.locator("#archiveDialog .dialog-actions button").filter({ hasText: "Close" }).click();
            },
        },
        {
            name: "the close button in the header",
            close: async (page) => {
                await page.locator("#archiveDialog .archive-header-close button").click();
            },
        },
        {
            name: "Escape",
            close: async (page) => {
                await page.keyboard.press("Escape");
            },
        },
        {
            name: "a click beside the dialog",
            close: async (page) => {
                await page.mouse.click(5, 5);
            },
        },
    ];

    for (const { name, close } of closeActions) {
        test(`closes with ${name} and opens again`, async ({ page }) => {
            const errors: string[] = [];
            page.on("pageerror", (error) => {
                errors.push(error.message);
            });

            await page.goto("/");
            await openArchiveDialog(page);
            await close(page);
            await expect(page.locator("#archiveDialog")).toHaveCount(0);

            await openArchiveDialog(page);
            await close(page);
            await expect(page.locator("#archiveDialog")).toHaveCount(0);
            expect(errors).toEqual([]);
        });
    }

    test("toggles all areas and explains why the preview is unavailable", async ({ page }) => {
        await page.goto("/");
        await openArchiveDialog(page);

        const dialog = page.locator("#archiveDialog");
        const preview = dialog.locator("#archive-preview");
        const hint = dialog.locator(".archive-hint");
        const toggle = dialog.locator(".archive-link");

        await expect(dialog.locator(".archive-counter")).toHaveText("6 / 6");
        await expect(hint).toHaveText("Select a JSON archive to enable preview.");
        await expect(preview).toBeDisabled();

        await toggle.click();
        await expect(dialog.locator(".archive-counter")).toHaveText("0 / 6");
        await expect(toggle).toHaveText("Select all");

        await toggle.click();
        await expect(dialog.locator(".archive-counter")).toHaveText("6 / 6");
        await expect(toggle).toHaveText("Deselect all");

        await chooseArchive(page, archiveBody);
        await expect(hint).toHaveText("Ready to preview 6 selected areas.");
        await expect(preview).toBeEnabled();

        await toggle.click();
        await expect(hint).toHaveText("Select at least one area to preview.");
        await expect(preview).toBeDisabled();
    });

    test("rejects a file that is not JSON", async ({ page }) => {
        await page.goto("/");
        await openArchiveDialog(page);
        await chooseArchive(page, "{");

        await expect(page.locator("#archiveDialog")).toContainText("The file is not a JSON document.");
        await expect(page.locator("#archive-preview")).toBeDisabled();
    });

    test("shows blockers with a mapping choice and refuses to apply them", async ({ page }) => {
        await page.setViewportSize({ width: 900, height: 600 });

        await page.route("**/api?action=listArchiveTargets", async (route) => {
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({ groups: [{ id: "0000000000000202", name: "Existing group" }], tags: [] }),
            });
        });

        await page.route("**/api?action=previewArchive", async (route) => {
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(planWith([{
                    code: "name-conflict",
                    message: "A different group already uses this name; bind the archived group to it explicitly.",
                    section: "groups",
                    objectId: "0000000000000201",
                }], [
                    { section: "groups", key: "g", id: "0000000000000201", operation: 0 },
                    { section: "groups", key: "existing", id: "0000000000000202", operation: 1 },
                    { section: "scores", key: "s", id: "0000000000000401", operation: 1 },
                    { section: "tags", key: "t", id: "0000000000000501", operation: 2 },
                ])),
            });
        });

        await page.goto("/");
        await openArchiveDialog(page);
        await chooseArchive(page, JSON.stringify({
            sections: { groups: [{ id: "0000000000000201", name: "Rehearsal group" }] },
        }));
        await page.locator("#archive-preview").click();

        const dialog = page.locator("#archiveDialog");
        const summary = dialog.getByRole("table", { name: "Restore plan summary" });
        const previewHeading = dialog.locator(".archive-plan-heading");

        await expect(previewHeading).toBeInViewport({ ratio: 1 });
        await expect(summary.getByRole("columnheader")).toHaveText(["Area", "To create", "To reuse", "To bind"]);
        await expect(summary.locator("tbody tr").nth(0).locator("th, td")).toHaveText(["Groups", "1", "1", "0"]);
        await expect(summary.locator("tbody tr").nth(1).locator("th, td")).toHaveText(["Scores", "0", "1", "0"]);
        await expect(summary.locator("tbody tr").nth(2).locator("th, td")).toHaveText(["Tags", "0", "0", "1"]);
        await expect(dialog.locator(".archive-plan-totals")).toHaveText("4 objects · 1 to create");
        await expect(dialog.locator(".archive-plan-heading .archive-card-detail")).toHaveCount(0);
        await expect(dialog).toContainText("Blocking conflicts");
        await expect(dialog.locator(".archive-conflict-badge")).toHaveText("1 unresolved");
        await expect(dialog.locator(".archive-issue-title"))
            .toHaveText('Groups: "Rehearsal group" (ID: 0000000000000201)');
        await expect(dialog).toContainText("Selecting an object refreshes the preview automatically.");
        await expect(dialog.locator("select[data-section='groups']")).toBeVisible();
        await expect(dialog.locator("#archive-apply")).toBeDisabled();

        await page.locator("#archive-preview").click();
        await expect(previewHeading).toBeInViewport({ ratio: 1 });
    });

    test("identifies groups with reserved names and explains why binding cannot resolve them", async ({ page }) => {
        const groups = [
            { id: "0000000000000201", name: "Admins" },
            { id: "0000000000000202", name: "World" },
        ];

        await page.route("**/api?action=previewArchive", async (route) => {
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(planWith(groups.map((group) => {
                    return {
                        code: "reserved-object",
                        message: "A group uses a reserved name or ID that does not match a built-in group.",
                        section: "groups",
                        objectId: group.id,
                    };
                }), [])),
            });
        });

        await page.goto("/");
        await openArchiveDialog(page);
        await chooseArchive(page, JSON.stringify({ sections: { groups } }));
        await page.locator("#archive-preview").click();

        const dialog = page.locator("#archiveDialog");
        const blockers = dialog.locator(".archive-issue-blocker");

        await expect(dialog.locator(".archive-plan-totals")).toHaveText("0 objects · 0 to create");
        await expect(dialog.locator(".archive-conflict-badge")).toHaveText("2 unresolved");
        await expect(blockers).toHaveCount(2);
        await expect(blockers.nth(0).locator(".archive-issue-title"))
            .toHaveText('Groups: "Admins" (ID: 0000000000000201)');
        await expect(blockers.nth(1).locator(".archive-issue-title"))
            .toHaveText('Groups: "World" (ID: 0000000000000202)');

        for (const blocker of await blockers.all()) {
            await expect(blocker).toContainText("cannot be imported or bound");
            await expect(blocker).toContainText("Resolve the reserved-name or ID conflict in the source installation");
            await expect(blocker.locator("select")).toHaveCount(0);
        }

        await expect(dialog.locator("#archive-apply")).toBeDisabled();
    });

    test("explains when no destination object is available for a binding", async ({ page }) => {
        await page.route("**/api?action=previewArchive", async (route) => {
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(planWith([{
                    code: "name-conflict",
                    message: "A different group already uses this name.",
                    section: "groups",
                    objectId: "0000000000000201",
                }], [])),
            });
        });

        await page.goto("/");
        await openArchiveDialog(page);
        await chooseArchive(page, archiveBody);
        await page.locator("#archive-preview").click();

        const blocker = page.locator("#archiveDialog .archive-issue-blocker");

        await expect(blocker.locator(".archive-issue-title")).toHaveText("Groups: 0000000000000201");
        await expect(blocker).toContainText("No destination objects are available to bind.");
        await expect(blocker).not.toContainText("Choose the existing destination object");
        await expect(blocker.locator("select")).toHaveCount(0);
        await expect(page.locator("#archive-apply")).toBeDisabled();
    });

    test("applies a confirmed plan and reports the result", async ({ page }) => {
        await page.route("**/api?action=previewArchive", async (route) => {
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(planWith([], [
                    { section: "scores", key: "s", id: "0000000000000401", operation: 0 },
                ], [{ code: "unsupported-extension", message: "A chunk travels verbatim." }])),
            });
        });

        await page.route("**/api?action=applyArchive", async (route) => {
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({
                    planDigest: "b".repeat(64),
                    ownerAccountId: "AAAAAAAAAAAAAAAB",
                    sections: [{ section: "scores", created: 1, reused: 0, mapped: 0 }],
                    warnings: [],
                }),
            });
        });

        await page.goto("/");
        await openArchiveDialog(page);
        await chooseArchive(page, archiveBody);
        await page.locator("#archive-preview").click();

        await expect(page.locator("#archiveDialog .archive-plan-totals")).toHaveText("1 object · 1 to create");

        const applyButton = page.locator("#archive-apply");
        await expect(applyButton).toBeEnabled();
        await applyButton.click();

        const confirm = page.locator(".dialog").filter({ hasText: "Apply Restore Plan" });
        await expect(confirm).toBeVisible();
        await confirm.locator("#accept").click();

        await expect(page.locator("#archiveDialog")).toContainText("Result");
        await expect(page.locator("#archiveDialog")).toContainText("Scores: 1 created");

        await page.locator("#archiveDialog .dialog-actions button").filter({ hasText: "Close" }).click();
        await expect(page.locator("#archiveDialog")).toHaveCount(0);
    });

    test("previews and applies only the areas that are left selected", async ({ page }) => {
        const previews: unknown[] = [];
        const applies: unknown[] = [];

        await page.route("**/api?action=previewArchive", async (route) => {
            previews.push(route.request().postDataJSON());
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(planWith([], [
                    { section: "scores", key: "s", id: "0000000000000401", operation: 0 },
                ])),
            });
        });

        await page.route("**/api?action=applyArchive", async (route) => {
            applies.push(route.request().postDataJSON());
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({
                    planDigest: "b".repeat(64),
                    ownerAccountId: "AAAAAAAAAAAAAAAB",
                    sections: [{ section: "scores", created: 1, reused: 0, mapped: 0 }],
                    warnings: [],
                }),
            });
        });

        await page.goto("/");
        await openArchiveDialog(page);
        await chooseArchive(page, archiveBody);

        for (const area of ["groups", "instruments", "tags", "setLists", "setListEntries"]) {
            await page.locator(`#archive-area-${area}`).uncheck();
        }

        await expect(page.locator(".archive-counter")).toHaveText("1 / 6");
        await page.locator("#archive-preview").click();
        await expect.poll(() => {
            return previews.length;
        }).toBe(1);

        expect(previews[0]).toMatchObject({
            archive: JSON.parse(archiveBody) as unknown,
            selection: { sections: ["scores"] },
            mappings: [],
        });

        await page.locator("#archive-apply").click();
        await page.locator(".dialog").filter({ hasText: "Apply Restore Plan" }).locator("#accept").click();
        await expect.poll(() => {
            return applies.length;
        }).toBe(1);

        expect(applies[0]).toMatchObject({
            selection: { sections: ["scores"] },
            planDigest: "b".repeat(64),
        });
    });

    test("binds a conflicting object and sends the binding with the next preview and the apply", async ({ page }) => {
        const archivedGroupId = "0000000000000201";
        const destinationGroupId = "0000000000000202";
        const previews: unknown[] = [];
        const applies: unknown[] = [];

        await page.route("**/api?action=listArchiveTargets", async (route) => {
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({
                    groups: [{ id: destinationGroupId, name: "Existing group" }],
                    tags: [],
                }),
            });
        });

        await page.route("**/api?action=previewArchive", async (route) => {
            previews.push(route.request().postDataJSON());

            const conflict = previews.length === 1;
            const blockers = conflict
                ? [{
                    code: "name-conflict",
                    message: "A different group already uses this name; bind the archived group to it explicitly.",
                    section: "groups",
                    objectId: archivedGroupId,
                }]
                : [];

            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(planWith(blockers, [
                    {
                        section: "groups", key: archivedGroupId, id: archivedGroupId,
                        operation: conflict ? 0 : 2, targetId: conflict ? undefined : destinationGroupId,
                    },
                    { section: "scores", key: "s", id: "0000000000000401", operation: 0 },
                ])),
            });
        });

        await page.route("**/api?action=applyArchive", async (route) => {
            applies.push(route.request().postDataJSON());
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({
                    planDigest: "b".repeat(64),
                    ownerAccountId: "AAAAAAAAAAAAAAAB",
                    sections: [
                        { section: "groups", created: 0, reused: 0, mapped: 1 },
                        { section: "scores", created: 1, reused: 0, mapped: 0 },
                    ],
                    warnings: [],
                }),
            });
        });

        await page.goto("/");
        await openArchiveDialog(page);
        await chooseArchive(page, JSON.stringify({
            sections: { groups: [{ id: archivedGroupId, name: "Rehearsal group" }] },
        }));
        await page.locator("#archive-preview").click();

        const dialog = page.locator("#archiveDialog");
        const chooser = dialog.locator("select[data-section='groups']");

        await expect(chooser).toBeVisible();
        await expect(dialog.locator("#archive-apply")).toBeDisabled();

        await chooser.selectOption(destinationGroupId);
        await expect.poll(() => {
            return previews.length;
        }).toBe(2);

        expect(previews[1]).toMatchObject({
            mappings: [{ section: "groups", archiveId: archivedGroupId, targetId: destinationGroupId }],
        });

        await expect(dialog).not.toContainText("Blocking conflicts");
        await expect(dialog.locator(".archive-plan-totals")).toHaveText("2 objects · 1 to create");

        await dialog.locator("#archive-apply").click();
        await page.locator(".dialog").filter({ hasText: "Apply Restore Plan" }).locator("#accept").click();
        await expect.poll(() => {
            return applies.length;
        }).toBe(1);

        expect(applies[0]).toMatchObject({
            mappings: [{ section: "groups", archiveId: archivedGroupId, targetId: destinationGroupId }],
        });
        await expect(dialog).toContainText("Groups: 0 created, 0 reused, 1 bound");
    });

    test("lists the objects a selection pulls in and what required them", async ({ page }) => {
        await page.route("**/api?action=previewArchive", async (route) => {
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(planWith([], [
                    { section: "scores", key: "s1", id: "s1", operation: 0 },
                    {
                        section: "tags", key: "t1", id: "t1", operation: 0,
                        requiredBy: { section: "scores", key: "s1" },
                    },
                ])),
            });
        });

        await page.goto("/");
        await openArchiveDialog(page);
        await chooseArchive(page, JSON.stringify({
            sections: {
                scores: [{ id: "s1", name: "Samba de Enredo" }],
                tags: [{ id: "t1", name: "Groovy" }],
            },
        }));
        await page.locator("#archive-preview").click();

        const dialog = page.locator("#archiveDialog");
        const dependencies = dialog.locator(".archive-dependency-text");

        await expect(dialog).toContainText("Included as dependencies");
        await expect(dependencies).toHaveCount(1);
        await expect(dependencies).toHaveText("Tags · Groovy — required by Scores · Samba de Enredo");
    });

    test("is not offered to a regular user", async ({ page }) => {
        await page.route("**/api?action=whoami", async (route) => {
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({
                    authenticated: true,
                    user: { id: 2, email: "member@example.com", displayName: "Member", isAdmin: false },
                    capabilities: {
                        canEditScores: true, canManageUsers: false,
                        canManageInstruments: false, canExportMP3: false,
                    },
                }),
            });
        });

        await page.goto("/");

        const userMenuButton = page.locator("#userMenu button").first();
        await expect(userMenuButton).toBeVisible();
        await userMenuButton.click();

        const popover = page.locator("ul[popover]").filter({ hasText: "My Groups" });
        await expect(popover).toBeVisible();
        await expect(popover).not.toContainText("Backup & Restore");
    });
});
