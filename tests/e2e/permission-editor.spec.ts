/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { expect, test, type Page } from "@playwright/test";
import { testPortableId as id } from "../portable-id.js";
import type { PortableId } from "../../src/supplement/PortableIds.js";

/**
 * Sets up API route handlers for the permission editor tests.
 * Mocks authentication, health, scores, and permission CRUD.
 *
 * @param page The Playwright page to set up routes on.
 * @param setPermissionsError The error returned when saving permissions fails.
 *
 * @returns An object with access to the captured setPermission calls.
 */
const setupPermissionApi = async (page: Page, setPermissionsError?: string): Promise<{
    getPermissionCalls: () => Array<Record<string, unknown>>;
}> => {
    const permissionCalls: Array<Record<string, unknown>> = [];

    // In-memory permission state.
    const permissions: Record<string, {
        ownerId: PortableId | null; groups: Array<{ groupId: PortableId; writable: boolean; }>;
    }> = {
        [`score-${id(42)}`]: {
            ownerId: id(1),
            groups: [{ groupId: id(1), writable: false }],
        },
    };

    await page.route("**/api**", async (route) => {
        const url = new URL(route.request().url());
        const action = url.searchParams.get("action");

        if (action === "health") {
            const body = JSON.stringify({
                status: "ok", initialized: true, engine: "mysql", hasData: true, hasUsers: true,
                configLoaded: true, host: "127.0.0.1", port: 3306, database: "animada_score_book",
            });

            await route.fulfill({ status: 200, contentType: "application/json", body });

            return;
        }

        if (action === "whoami") {
            const body = JSON.stringify({
                authenticated: true,
                user: { id: id(1), email: "admin@example.com", displayName: "Administrator", isAdmin: true },
                capabilities: {
                    canEditScores: true, canManageUsers: true,
                    canManageInstruments: true, canExportMP3: true,
                },
            });

            await route.fulfill({ status: 200, contentType: "application/json", body });

            return;
        }

        if (action === "refresh") {
            const body = JSON.stringify({ token: "test-token" });

            await route.fulfill({ status: 200, contentType: "application/json", body });

            return;
        }

        if (action === "listSoundLib") {
            await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([]) });

            return;
        }

        if (action === "listScores") {
            const body = JSON.stringify({
                scores: [{
                    id: id(42), name: "Test Score", tagIds: [],
                    perm: {
                        isOwner: true, canRead: true, canWrite: true, isWorld: true, groupIds: [id(1)],
                    },
                }],
            });

            await route.fulfill({ status: 200, contentType: "application/json", body });

            return;
        }

        if (action === "loadScore") {
            await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({}) });

            return;
        }

        if (action === "listUsers") {
            const body = JSON.stringify({
                users: [{
                    id: id(1), email: "admin@example.com", displayName: "Administrator", isAdmin: true,
                    lastLogin: null, createdAt: "", updatedAt: "",
                }],
            });

            await route.fulfill({ status: 200, contentType: "application/json", body });

            return;
        }

        if (action === "listGroups") {
            const body = JSON.stringify({
                groups: [
                    {
                        id: id(1), name: "World", description: "Public", colorIndex: 0,
                        adminId: null, hasPassword: false, lastLogin: null, createdAt: "",
                    },
                    {
                        id: id(2), name: "Admins", description: "Admins", colorIndex: 1,
                        adminId: id(1), hasPassword: true, lastLogin: null, createdAt: "",
                    },
                    {
                        id: id(3), name: "Percussion", description: "", colorIndex: 2,
                        adminId: id(1), hasPassword: false, lastLogin: null, createdAt: "",
                    },
                    {
                        id: id(4), name: "Samba Section", description: "", colorIndex: 2,
                        adminId: id(1), hasPassword: false, lastLogin: null, createdAt: "",
                    },
                    {
                        id: id(5), name: "Metals and High Tones", description: "", colorIndex: 2,
                        adminId: id(1), hasPassword: false, lastLogin: null, createdAt: "",
                    },
                    {
                        id: id(6), name: "Ground Rhythm and Bass", description: "", colorIndex: 2,
                        adminId: id(1), hasPassword: false, lastLogin: null, createdAt: "",
                    },
                    {
                        id: id(7), name: "Vocals and Choir", description: "", colorIndex: 2,
                        adminId: id(1), hasPassword: false, lastLogin: null, createdAt: "",
                    },
                    {
                        id: id(8), name: "Rhythm and Snare", description: "", colorIndex: 2,
                        adminId: id(1), hasPassword: false, lastLogin: null, createdAt: "",
                    },
                    {
                        id: id(9), name: "Carpet", description: "", colorIndex: 2,
                        adminId: id(1), hasPassword: false, lastLogin: null, createdAt: "",
                    },
                    ...Array.from({ length: 14 }, (_, index) => {
                        return {
                            id: id(20 + index),
                            name: `Gruppe mit einem längeren Namen ${index + 1}`,
                            description: "",
                            colorIndex: 2,
                            adminId: id(1),
                            hasPassword: false,
                            lastLogin: null,
                            createdAt: "",
                        };
                    }),
                ],
            });

            await route.fulfill({ status: 200, contentType: "application/json", body });

            return;
        }

        if (action === "getPermissions") {
            const entityType = url.searchParams.get("entityType") ?? "";
            const entityId = url.searchParams.get("entityId") ?? "";
            const key = `${entityType}-${entityId}`;
            const perm = permissions[key] ?? { ownerId: null, groups: [] };

            const body = JSON.stringify({ permission: perm });

            await route.fulfill({ status: 200, contentType: "application/json", body });

            return;
        }

        if (action === "setPermissions") {
            const body = await route.request().postDataJSON() as Record<string, unknown>;

            if (setPermissionsError) {
                await route.fulfill({
                    status: 400,
                    contentType: "application/json",
                    body: JSON.stringify({ error: setPermissionsError }),
                });

                return;
            }

            const entityType = body.entityType as string;
            const entityId = body.entityId as PortableId;
            const key = `${entityType}-${entityId}`;

            // Update in-memory state.
            const existing = permissions[key] ?? { ownerId: null, groups: [] };

            if (Array.isArray(body.addGroups)) {
                for (const g of body.addGroups as Array<{ groupId: PortableId; writable: boolean; }>) {
                    const idx = existing.groups.findIndex((eg) => {
                        return eg.groupId === g.groupId;
                    });

                    if (idx >= 0) {
                        existing.groups[idx] = g;
                    } else {
                        existing.groups.push(g);
                    }
                }
            }

            if (Array.isArray(body.removeGroups)) {
                for (const g of body.removeGroups as Array<{ groupId: PortableId; }>) {
                    existing.groups = existing.groups.filter((eg) => {
                        return eg.groupId !== g.groupId;
                    });
                }
            }

            permissions[key] = existing;
            permissionCalls.push(body);

            const successBody = JSON.stringify({ success: true });

            await route.fulfill({ status: 200, contentType: "application/json", body: successBody });

            return;
        }

        if (action === "listInstruments") {
            await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([]) });

            return;
        }

        if (action === "listSetLists") {
            const body = JSON.stringify({ setLists: [], readableScoreCount: 0, canCreate: true });

            await route.fulfill({ status: 200, contentType: "application/json", body });

            return;
        }

        if (action === "listTags") {
            await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ tags: [] }) });

            return;
        }

        if (action === "listTagOwnerScopes") {
            await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ scopes: [] }) });

            return;
        }

        // Fallback — log unhandled actions so we can see what's missing.
        const unhandledAction = url.searchParams.get("action") ?? "(none)";

        console.log(`[e2e] Unhandled API: ${unhandledAction} ${route.request().method()} ${url.pathname}`);
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({}) });
    });

    return {
        getPermissionCalls: () => {
            return permissionCalls;
        },
    };
};

/**
 * Opens the score library sidebar and the Group Access popup for the first score entry.
 *
 * @param page The Playwright page.
 */
const openGroupAccess = async (page: Page): Promise<void> => {
    await page.goto("/");
    await page.click("#scoreLibraryButton");
    await page.waitForSelector("#scoreCardsHost .score-card", { timeout: 10000 });

    const entry = page.locator("#scoreCardsHost .score-card").first();

    await entry.hover();

    await entry.locator('.score-card-action[title="Group Access"]').click();
    await expect(page.locator("#permissionEditor")).toBeVisible({ timeout: 5000 });
};

test.describe("Permission Editor", () => {
    test("opens via Group Access button on a score", async ({ page }) => {
        await setupPermissionApi(page);
        await openGroupAccess(page);

        const header = page.locator("#permissionEditorHeader");

        await expect(header).toContainText("Administrator");
    });

    test("shows Read, Write, and Groups zones", async ({ page }) => {
        await setupPermissionApi(page);
        await openGroupAccess(page);

        await expect(page.locator(".perm-drop-zone")).toHaveCount(2);
        await expect(page.locator(".perm-group-pool")).toBeVisible();
    });

    test("drop hints are shown in empty zones", async ({ page }) => {
        await setupPermissionApi(page);
        await openGroupAccess(page);

        const writeHints = page.locator(".perm-drop-zone").nth(1).locator(".perm-drop-hint");

        await expect(writeHints).toBeVisible();
    });

    test("World group chip appears in the editor", async ({ page }) => {
        await setupPermissionApi(page);
        await openGroupAccess(page);

        const worldChip = page.locator(".perm-chip").filter({ hasText: "World" });

        await expect(worldChip).toBeVisible();
    });

    test("Admins group is excluded from the editor", async ({ page }) => {
        await setupPermissionApi(page);
        await openGroupAccess(page);

        const adminChip = page.locator(".perm-chip").filter({ hasText: "Admins" });

        await expect(adminChip).not.toBeVisible();
    });

    test("dragging a group to Read zone triggers save", async ({ page }) => {
        const { getPermissionCalls } = await setupPermissionApi(page);

        await openGroupAccess(page);

        const percussionChip = page.locator(".perm-chip").filter({ hasText: "Percussion" });
        const readZone = page.locator(".perm-drop-zone").first();

        await percussionChip.dragTo(readZone);

        await expect.poll(() => {
            return getPermissionCalls().length;
        }).toBeGreaterThan(0);
        await expect(readZone.locator(".perm-chip").filter({ hasText: "Percussion" })).toBeVisible();
    });

    test("shows an API error when saving permission changes fails", async ({ page }) => {
        await setupPermissionApi(page, "Permission denied.");
        await openGroupAccess(page);

        const percussionChip = page.locator(".perm-chip").filter({ hasText: "Percussion" });
        const readZone = page.locator(".perm-drop-zone").first();

        await percussionChip.dragTo(readZone);

        await expect(page.locator("#permissionEditor")).toContainText("Permission denied.");
        await expect(page.locator("#permissionEditor .perm-editor-layout")).toHaveCount(0);
    });

    test("keeps every group chip inside the popup", async ({ page }) => {
        await setupPermissionApi(page);
        await openGroupAccess(page);

        const result = await page.evaluate(() => {
            const popup = document.querySelector("#permissionEditor")!.getBoundingClientRect();
            const body = document.querySelector("#permissionEditor .popup-body")!;
            const chips = Array.from(document.querySelectorAll("#permissionEditor .perm-chip")).map((chip) => {
                const rect = chip.getBoundingClientRect();

                return {
                    name: chip.textContent.trim(),
                    left: rect.left,
                    right: rect.right,
                };
            });
            const outside = chips.filter((chip) => {
                return chip.left < popup.left || chip.right > popup.right;
            });

            return {
                outside,
                horizontalOverflow: body.scrollWidth - body.clientWidth,
                popup: { left: popup.left, right: popup.right, width: popup.width },
                viewportWidth: window.innerWidth,
            };
        });

        expect(result.popup.left).toBeGreaterThanOrEqual(0);
        expect(result.popup.right).toBeLessThanOrEqual(result.viewportWidth);
        expect(result.outside).toEqual([]);
        expect(result.horizontalOverflow).toBeLessThanOrEqual(1);
    });
});
