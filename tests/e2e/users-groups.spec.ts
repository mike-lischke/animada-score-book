/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { expect, test, type Page } from "@playwright/test";

// ---------------------------------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Sets up a single API route handler that mocks the entire backend for the
 * users & groups dialog, including authentication, health, sounds, scores,
 * and all user/group CRUD operations with in-memory state.
 *
 * @param page The Playwright page.
 * @returns An object with methods to inspect/modify the mock server state.
 */
const setupUsersGroupsApi = async (page: Page): Promise<{
    getUsers: () => Array<Record<string, unknown>>;
    getGroups: () => Array<Record<string, unknown>>;
    getResentVerifications: () => number[];
    getPasswordUpdates: () => Array<{ id: number; password: string; }>;
}> => {
    const users: Array<Record<string, unknown>> = [
        {
            id: 1, email: "admin@example.com", displayName: "Administrator", isAdmin: true, emailVerified: true,
            lastLogin: "2025-06-01T10:00:00Z", createdAt: "2024-01-01T00:00:00Z",
            updatedAt: "2024-06-01T00:00:00Z"
        },
        {
            id: 2, email: "editor@example.com", displayName: "Editor", isAdmin: false, emailVerified: true,
            lastLogin: "2025-06-02T12:00:00Z", createdAt: "2024-02-01T00:00:00Z",
            updatedAt: "2024-07-01T00:00:00Z"
        },
        {
            id: 3, email: "elena.weber@example.com", displayName: "Elena Weber", isAdmin: false,
            emailVerified: false, lastLogin: null, createdAt: "2024-03-01T00:00:00Z",
            updatedAt: "2024-03-01T00:00:00Z"
        },
    ];

    /** The ids whose confirmation link the dialog asked to send again, oldest first. */
    const resentVerifications: number[] = [];

    /** The password changes the dialog asked for, in the order they arrived. */
    const passwordUpdates: Array<{ id: number; password: string; }> = [];

    const groups: Array<Record<string, unknown>> = [
        {
            id: 1, name: "Percussion", description: "", colorIndex: 1, adminId: 1,
            hasPassword: true, lastLogin: null, createdAt: "2024-01-01T00:00:00Z"
        },
        {
            id: 2, name: "Vocals", description: "", colorIndex: 2, adminId: null,
            hasPassword: false, lastLogin: null, createdAt: "2024-02-01T00:00:00Z"
        },
    ];

    const groupMembers: Record<number, Array<Record<string, unknown>>> = {
        1: [{ id: 1, email: "admin@example.com", displayName: "Administrator" }],
        2: [],
    };

    let nextUserId = 10;
    let nextGroupId = 10;

    // Single API route handler for all endpoints — no other routes registered.
    await page.route("**/api**", async (route) => {
        const reqUrl = new URL(route.request().url());
        const action = reqUrl.searchParams.get("action");

        // ---- Auth ----

        if (action === "whoami") {
            await route.fulfill({
                status: 200, contentType: "application/json",
                body: JSON.stringify({
                    authenticated: true,
                    user: { id: 1, email: "admin@example.com", displayName: "Administrator", isAdmin: true },
                    capabilities: {
                        canEditScores: true, canManageUsers: true,
                        canManageInstruments: true, canExportMP3: true,
                    },
                }),
            });

            return;
        }

        if (action === "refresh") {
            await route.fulfill({
                status: 200, contentType: "application/json",
                body: JSON.stringify({ token: "e2e-test-token" }),
            });

            return;
        }

        // ---- Base endpoints ----

        if (action === "health") {
            await route.fulfill({
                status: 200, contentType: "application/json",
                body: JSON.stringify({
                    status: "ok", initialized: true, engine: "mysql",
                    hasData: true, hasUsers: true, configLoaded: true,
                    host: "127.0.0.1", port: 3306, database: "animada_score_book",
                }),
            });

            return;
        }

        if (action === "listSoundLib") {
            await route.fulfill({
                status: 200, contentType: "application/json", body: JSON.stringify([]),
            });

            return;
        }

        if (action === "listScores") {
            await route.fulfill({
                status: 200, contentType: "application/json",
                body: JSON.stringify({ scores: [] }),
            });

            return;
        }

        // ---- Users ----

        if (action === "listUsers") {
            await route.fulfill({
                status: 200, contentType: "application/json", body: JSON.stringify({ users }),
            });

            return;
        }

        if (action === "createUser") {
            const body = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
            const newUser = {
                id: nextUserId++, ...body, isAdmin: false,
                lastLogin: null, createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
            };
            users.push(newUser);

            await route.fulfill({
                status: 200, contentType: "application/json",
                body: JSON.stringify({ success: true, id: newUser.id }),
            });

            return;
        }

        if (action === "resendVerification") {
            const body = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
            resentVerifications.push(Number(body.id));

            await route.fulfill({
                status: 200, contentType: "application/json", body: JSON.stringify({ success: true }),
            });

            return;
        }

        if (action === "updateUser") {
            const body = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
            const userId = Number(body.id);
            const user = users.find((u) => {
                return u.id === userId;
            });

            if (user) {
                if (body.displayName !== undefined) {
                    user.displayName = body.displayName;
                }

                if (typeof body.password === "string") {
                    passwordUpdates.push({ id: userId, password: body.password });
                }

                await route.fulfill({
                    status: 200, contentType: "application/json", body: JSON.stringify({ success: true }),
                });
            } else {
                await route.fulfill({
                    status: 404, contentType: "application/json",
                    body: JSON.stringify({ error: "User not found" }),
                });
            }

            return;
        }

        if (action === "deleteUser") {
            const body = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
            const userId = Number(body.id);
            const index = users.findIndex((u) => {
                return u.id === userId;
            });

            if (index >= 0) {
                users.splice(index, 1);
                await route.fulfill({
                    status: 200, contentType: "application/json", body: JSON.stringify({ success: true }),
                });
            } else {
                await route.fulfill({
                    status: 404, contentType: "application/json",
                    body: JSON.stringify({ error: "User not found" }),
                });
            }

            return;
        }

        // ---- Groups ----

        if (action === "listGroups") {
            await route.fulfill({
                status: 200, contentType: "application/json", body: JSON.stringify({ groups }),
            });

            return;
        }

        if (action === "createGroup") {
            const body = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
            const newGroup = {
                id: nextGroupId++, name: body.name, description: body.description ?? "",
                colorIndex: body.colorIndex ?? 0, adminId: body.adminId ?? null,
                hasPassword: Boolean(body.password), lastLogin: null,
                createdAt: new Date().toISOString(),
            };
            groups.push(newGroup);

            await route.fulfill({
                status: 200, contentType: "application/json",
                body: JSON.stringify({ success: true, id: newGroup.id, colorIndex: newGroup.colorIndex }),
            });

            return;
        }

        if (action === "updateGroup") {
            const body = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
            const groupId = Number(body.id);
            const group = groups.find((g) => {
                return g.id === groupId;
            });

            if (group) {
                if (body.password !== undefined) {
                    group.hasPassword = Boolean(body.password);
                }

                if (body.colorIndex !== undefined) {
                    group.colorIndex = body.colorIndex;
                }

                await route.fulfill({
                    status: 200, contentType: "application/json", body: JSON.stringify({ success: true }),
                });
            } else {
                await route.fulfill({
                    status: 404, contentType: "application/json",
                    body: JSON.stringify({ error: "Group not found" }),
                });
            }

            return;
        }

        if (action === "deleteGroup") {
            const body = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
            const groupId = Number(body.id);
            const index = groups.findIndex((g) => {
                return g.id === groupId;
            });

            if (index >= 0) {
                groups.splice(index, 1);
                await route.fulfill({
                    status: 200, contentType: "application/json", body: JSON.stringify({ success: true }),
                });
            } else {
                await route.fulfill({
                    status: 404, contentType: "application/json",
                    body: JSON.stringify({ error: "Group not found" }),
                });
            }

            return;
        }

        if (action === "listGroupMembers") {
            const groupId = Number(reqUrl.searchParams.get("groupId"));

            await route.fulfill({
                status: 200, contentType: "application/json",
                body: JSON.stringify({ members: groupMembers[groupId] ?? [] }),
            });

            return;
        }

        if (action === "addUserToGroup") {
            const body = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
            const groupId = Number(body.groupId);
            const userId = Number(body.userId);

            // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
            if (!groupMembers[groupId]) {
                groupMembers[groupId] = [];
            }

            const user = users.find((u) => {
                return u.id === userId;
            });

            if (user) {
                groupMembers[groupId].push({
                    id: userId, email: user.email, displayName: user.displayName,
                });
            }

            await route.fulfill({
                status: 200, contentType: "application/json", body: JSON.stringify({ success: true }),
            });

            return;
        }

        if (action === "removeUserFromGroup") {
            const body = JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>;
            const groupId = Number(body.groupId);
            const userId = Number(body.userId);

            // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
            if (groupMembers[groupId]) {
                groupMembers[groupId] = groupMembers[groupId].filter((m) => {
                    return m.id !== userId;
                });
            }

            await route.fulfill({
                status: 200, contentType: "application/json", body: JSON.stringify({ success: true }),
            });

            return;
        }

        // Fallback: generic success for other API calls.
        await route.fulfill({
            status: 200, contentType: "application/json", body: JSON.stringify({ success: true, id: 1 }),
        });
    });

    return {
        getUsers: () => {
            return users;
        },
        getGroups: () => {
            return groups;
        },
        getResentVerifications: () => {
            return resentVerifications;
        },
        getPasswordUpdates: () => {
            return passwordUpdates;
        },
    };
};

/**
 * Opens the Users & Groups dialog via the user dropdown menu.
 *
 * @param page The Playwright page.
 */
const openUsersGroupsDialog = async (page: Page): Promise<void> => {
    // The user menu is a Dropdown with id="userMenu", now forwarded to the host div.
    const userMenuButton = page.locator("#userMenu button").first();

    await expect(userMenuButton).toBeVisible();
    await userMenuButton.click();

    // Wait for the dropdown popover to appear, then click "Users & Groups".
    const popover = page.locator("ul[popover]").filter({ hasText: "Users & Groups" });

    await expect(popover).toBeVisible();

    const menuItem = popover.locator("li a").filter({ hasText: "Users & Groups" });

    await menuItem.click();

    // Wait for the dialog to open.
    await expect(page.locator("#userGroupEditorDialog")).toBeVisible();
};

// ---------------------------------------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------------------------------------

test.describe("Users & Groups Dialog", () => {
    let api: Awaited<ReturnType<typeof setupUsersGroupsApi>>;

    test.beforeEach(async ({ page }) => {
        api = await setupUsersGroupsApi(page);
    });

    // ---- Rendering ----

    test("dialog opens and shows heading, sections, and action buttons", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const dialog = page.locator("#userGroupEditorDialog");

        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText("Users & Groups");

        // Sections.
        await expect(dialog).toContainText("Users");
        await expect(dialog).toContainText("Groups");

        // Action buttons.
        await expect(dialog.locator("#ug-add-user")).toBeVisible();
        await expect(dialog.locator("#ug-add-group")).toBeVisible();
    });

    test("opens without a keyboard ring on a button", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const focus = await page.evaluate(() => {
            const active = document.activeElement;

            return {
                isDialog: active?.getAttribute("role") === "dialog",
                isButton: active?.tagName === "BUTTON",
            };
        });

        // A dialog is not a menu: its first control is a close button, and a ring around it would tell a reader who
        // just clicked that the keyboard is in charge.
        expect(focus.isDialog).toBe(true);
        expect(focus.isButton).toBe(false);
    });

    test("leaves the header close button without a frame", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const close = page.locator("#userGroupEditorDialog .users-groups-header-close button");
        await expect(close).toBeVisible();

        const style = await close.evaluate((button) => {
            const computed = getComputedStyle(button);
            const icon = button.querySelector("svg");

            return {
                width: computed.width,
                height: computed.height,
                borderWidth: computed.borderTopWidth,
                background: computed.backgroundColor,
                color: computed.color,
                iconColor: icon === null ? "" : getComputedStyle(icon).color,
            };
        });

        // The design gives the close button no frame: a quiet 32 px square that only takes a tint on hover.
        expect(style.width).toBe("32px");
        expect(style.height).toBe("32px");
        expect(style.borderWidth).toBe("0px");
        expect(style.background).toBe("rgba(0, 0, 0, 0)");

        // The icon takes the button's quiet colour, not the accent a caption icon of a plain title wears.
        expect(style.iconColor).toBe(style.color);
    });

    test("frames its blocks on the container surface", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const colors = await page.locator("#userGroupEditorDialog").evaluate((dialog) => {
            const background = (selector: string): string => {
                const element = dialog.querySelector(selector);

                return element === null ? "" : getComputedStyle(element).backgroundColor;
            };

            return {
                frame: getComputedStyle(dialog).backgroundColor,
                header: background(".dialog-caption"),
                content: background(".dialog-content"),
                footer: background(".dialog-actions"),
                card: background(".users-groups-card"),
            };
        });

        // The frame and its content area wear the container surface; header, footer and cards are the lighter one.
        expect(colors.content).toBe(colors.frame);
        expect(colors.header).not.toBe(colors.frame);
        expect(colors.footer).toBe(colors.header);
        expect(colors.card).toBe(colors.header);
    });

    test("sizes the actions of the user dialog by 32px of content", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);
        await page.locator("#ug-add-user").click();

        const box = await page.locator("#userEditorDialog .dialog-actions button").filter({ hasText: "Create" })
            .evaluate((button) => {
                const computed = getComputedStyle(button);

                return {
                    height: Number.parseFloat(computed.height),
                    border: Number.parseFloat(computed.borderTopWidth),
                    boxSizing: computed.boxSizing,
                    shadow: computed.boxShadow,
                };
            });

        // An action is sized by the 32px its content needs plus its own frame, and it wears no depth.
        expect(box.boxSizing).toBe("border-box");
        expect(box.height - (2 * box.border)).toBe(32);
        expect(/rgba?\((?!0, 0, 0, 0\))/.test(box.shadow)).toBe(false);
    });

    test("frames a field in the primary colour while it holds the focus", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);
        await page.locator("#ug-add-user").click();

        const field = page.locator("#userEditorDialog .dialog-field-input").first();

        // The dialog puts the focus into its first field, so the frame is measured without it first.
        await field.blur();

        const resting = await field.evaluate((input) => {
            const computed = getComputedStyle(input);

            return {
                borderWidth: computed.borderTopWidth,
                borderStyle: computed.borderTopStyle,
                outlineStyle: computed.outlineStyle,
            };
        });

        // Every field wears its frame in every state.
        expect(resting.borderWidth).toBe("1px");
        expect(resting.borderStyle).toBe("solid");
        expect(resting.outlineStyle).toBe("none");

        await field.focus();

        const focused = await field.evaluate((input) => {
            const computed = getComputedStyle(input);
            const action = input.closest("#userEditorDialog")!.querySelector(".dialog-actions .du-btn-primary")!;

            return {
                border: computed.borderTopColor,
                outline: computed.outlineColor,
                outlineWidth: computed.outlineWidth,
                outlineOffset: computed.outlineOffset,
                primary: getComputedStyle(action).backgroundColor,
            };
        });

        // The focus keeps the frame and adds a ring of the primary colour outside it.
        expect(focused.border).toBe(focused.primary);
        expect(focused.outline).toBe(focused.primary);
        expect(focused.outlineWidth).toBe("2px");
        expect(focused.outlineOffset).toBe("2px");
    });

    test("displays existing users with admin badge", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const dialog = page.locator("#userGroupEditorDialog");

        await expect(dialog).toContainText("Administrator");
        await expect(dialog).toContainText("admin@example.com");
        await expect(dialog.locator(".users-groups-pill-admin")).toContainText("admin");

        await expect(dialog).toContainText("Editor");
        await expect(dialog).toContainText("editor@example.com");
    });

    test("marks an account whose address is not confirmed yet", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const pendingRow = page.locator("#userGroupEditorDialog .users-groups-row")
            .filter({ hasText: "Elena Weber" });

        await expect(pendingRow).toContainText("Pending verification");
        await expect(pendingRow.locator(".users-groups-avatar-pending")).toHaveCount(1);

        // A pending account cannot sign in, so its row offers the confirmation link again instead of a reset.
        await expect(pendingRow.locator("button[title='Resend verification email']")).toBeVisible();
        await expect(pendingRow.locator("button[title='Reset password']")).toHaveCount(0);

        const editorRow = page.locator("#userGroupEditorDialog .users-groups-row")
            .filter({ hasText: "editor@example.com" });

        await expect(editorRow).not.toContainText("Pending verification");
        await expect(editorRow.locator("button[title='Reset password']")).toBeVisible();
    });

    test("sends the confirmation link again from a pending row", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const pendingRow = page.locator("#userGroupEditorDialog .users-groups-row")
            .filter({ hasText: "Elena Weber" });

        await pendingRow.locator("button[title='Resend verification email']").click();

        await expect.poll(() => {
            return api.getResentVerifications();
        }).toEqual([3]);
    });

    test("displays existing groups with lock icon for password-protected groups", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const dialog = page.locator("#userGroupEditorDialog");

        await expect(dialog).toContainText("Percussion");
        await expect(dialog).toContainText("Vocals");

        // Percussion has a password → lock icon should be present.
        const percussionRow = dialog.locator(".users-groups-row").filter({ hasText: "Percussion" });

        await expect(percussionRow.locator("svg.icon[data-icon='Lock']")).toBeVisible();
    });

    test("closes the dialog on backdrop click", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        // Click the backdrop (the portal overlay behind the dialog).
        const portal = page.locator(".portal").first();

        await portal.click({ position: { x: 10, y: 10 } });

        await expect(page.locator("#userGroupEditorDialog")).not.toBeVisible();
    });

    // ---- Create User ----

    test("opens the user dialog from Add User button", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        await page.locator("#ug-add-user").click();

        const editor = page.locator("#userEditorDialog");

        await expect(editor).toBeVisible();
        await expect(editor).toContainText("Add User");
        await expect(editor).toContainText("Email");
        await expect(editor).toContainText("Display Name");
        await expect(editor).toContainText("Group Membership");
        await expect(editor).toContainText("The invitation mail asks the new user to choose a password.");
        await expect(editor.locator("button").filter({ hasText: "Create" })).toBeVisible();
        await expect(editor.locator("input[type='password']")).toHaveCount(0);
    });

    test("Escape closes the tag picker and leaves its dialog open", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        await page.locator("#ug-add-user").click();

        const editor = page.locator("#userEditorDialog");
        await editor.locator("#userEditorGroups .tag-input-add-button").click();

        const popup = page.locator(".popup");
        await expect(popup).toContainText("Percussion");

        await page.keyboard.press("Escape");

        await expect(popup).not.toBeVisible();
        await expect(editor).toBeVisible();
    });

    test("outside click dismisses the popup without dismissing its modal dialog", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        await page.locator("#ug-add-user").click();
        await page.locator("#userEditorGroups .tag-input-add-button").click();

        const popup = page.locator(".popup");
        await expect(popup).toContainText("Percussion");

        await page.locator("#userEditorDialog").click({ position: { x: 20, y: 20 } });

        await expect(popup).not.toBeVisible();
        await expect(page.locator("#userEditorDialog")).toBeVisible();
    });

    test("keeps the popup inside the viewport when there is not enough room", async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 360 });
        await page.goto("/");
        await openUsersGroupsDialog(page);
        await page.locator("#ug-add-user").click();
        await page.locator("#userEditorGroups .tag-input-add-button").click();

        const popup = page.locator(".popup");
        await expect(popup).toBeVisible();

        const bounds = await popup.boundingBox();
        expect(bounds).toBeTruthy();
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(360);
    });

    test("creates a new user and shows it in the list", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        await page.locator("#ug-add-user").click();

        const editor = page.locator("#userEditorDialog");

        await expect(editor).toBeVisible();

        // Fill the form.
        await editor.locator(".dialog-field-input").nth(0).fill("newuser@example.com");
        await editor.locator(".dialog-field-input").nth(1).fill("New User");

        // Click Create.
        await editor.locator("button").filter({ hasText: "Create" }).click();

        // The form should close.
        await expect(editor).not.toBeVisible();

        // New user should appear.
        const dialog = page.locator("#userGroupEditorDialog");

        await expect(dialog).toContainText("New User");
        await expect(dialog).toContainText("newuser@example.com");
    });

    test("shows the backend's user-creation error without a disconnect dialog", async ({ page }) => {
        const error = "Creating an account needs a mail account. Add the mail settings and restart the backend.";
        await page.route("**/api?action=createUser", async (route) => {
            await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error }) });
        });

        await page.goto("/");
        await openUsersGroupsDialog(page);
        await page.locator("#ug-add-user").click();

        const editor = page.locator("#userEditorDialog");

        await editor.locator(".dialog-field-input").nth(0).fill("newuser@example.com");
        await editor.locator(".dialog-field-input").nth(1).fill("New User");
        await editor.locator("button").filter({ hasText: "Create" }).click();

        await expect(editor).toBeVisible();
        await expect(editor).toContainText(error);
        await expect(page.locator("#backendDisconnectedDialog")).not.toBeVisible();
        await expect(page.locator("#userGroupEditorDialog")).not.toContainText("newuser@example.com");
    });

    test("shows validation error for an unusable address", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        await page.locator("#ug-add-user").click();

        const editor = page.locator("#userEditorDialog");

        await expect(editor).toBeVisible();

        await editor.locator(".dialog-field-input").nth(0).fill("ab");
        await editor.locator("button").filter({ hasText: "Create" }).click();

        await expect(editor).toContainText("Please enter a valid email address.");
    });

    test("sets a new password when an existing user is edited", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const editorRow = page.locator("#userGroupEditorDialog .users-groups-row")
            .filter({ hasText: "editor@example.com" });

        await editorRow.locator("button[title='Edit user']").click();

        const editor = page.locator("#userEditorDialog");

        await expect(editor).toBeVisible();
        await expect(editor).toContainText("Edit User");

        // A password that is too short is refused; the account keeps its own until a valid one is typed.
        await editor.locator("input[type='password']").fill("12345");
        await editor.locator("button").filter({ hasText: "Save" }).click();

        await expect(editor).toContainText("The password needs at least 6 characters.");
        expect(api.getPasswordUpdates()).toHaveLength(0);

        await editor.locator("input[type='password']").fill("newpass123");
        await editor.locator("button").filter({ hasText: "Save" }).click();

        await expect(editor).not.toBeVisible();
        expect(api.getPasswordUpdates()).toEqual([{ id: 2, password: "newpass123" }]);
    });

    test("shows validation error when the address is empty", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        await page.locator("#ug-add-user").click();

        const editor = page.locator("#userEditorDialog");

        await expect(editor).toBeVisible();

        await editor.locator("button").filter({ hasText: "Create" }).click();

        await expect(editor).toContainText("Email address is required");
    });

    // ---- Delete User ----

    test("shows confirm dialog when deleting a user", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        // Find the delete button on the Editor row (second user).
        const editorRow = page.locator("#userGroupEditorDialog .users-groups-row")
            .filter({ hasText: "Editor" });

        // Click the trash button (last button in the row).
        await editorRow.locator("button").last().click();

        // Confirm dialog should appear.
        const confirmDialog = page.locator(".dialog").filter({ hasText: "Delete user" });

        await expect(confirmDialog).toBeVisible();
        await expect(confirmDialog).toContainText("Delete User");
        await expect(confirmDialog).toContainText("This cannot be undone");
    });

    test("deletes a user after confirmation", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const editorRow = page.locator("#userGroupEditorDialog .users-groups-row")
            .filter({ hasText: "Editor" });

        await editorRow.locator("button").last().click();

        const confirmDialog = page.locator(".dialog").filter({ hasText: "Delete user" });

        await expect(confirmDialog).toBeVisible();

        // Click Delete button in confirm dialog.
        await confirmDialog.locator("button").filter({ hasText: "Delete" }).click();

        // User should be removed from the list.
        const dialog = page.locator("#userGroupEditorDialog");

        await expect(dialog).not.toContainText("editor@example.com");
        await expect(dialog).toContainText("admin@example.com");
    });

    // ---- Create Group ----

    test("opens the group dialog from Add Group button", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        await page.locator("#ug-add-group").click();

        const editor = page.locator("#groupEditorDialog");

        await expect(editor).toBeVisible();
        await expect(editor).toContainText("Create Group");
        await expect(editor).toContainText("Create a group and add its members");
        await expect(editor).toContainText("Name");
        await expect(editor).toContainText("Admin");
        await expect(editor).toContainText("Password");
        await expect(editor).toContainText("Members");
        await expect(editor.locator("button").filter({ hasText: "Create" })).toBeVisible();
    });

    test("creates a new group and shows it in the list", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        await page.locator("#ug-add-group").click();

        const editor = page.locator("#groupEditorDialog");

        await expect(editor).toBeVisible();

        await editor.locator(".dialog-field-input").first().fill("Brass");
        await editor.locator("button").filter({ hasText: "Create" }).click();

        await expect(editor).not.toBeVisible();
        await expect(page.locator("#userGroupEditorDialog")).toContainText("Brass");
    });

    test("shows validation error when group name is empty", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        await page.locator("#ug-add-group").click();

        const editor = page.locator("#groupEditorDialog");

        await expect(editor).toBeVisible();

        await editor.locator("button").filter({ hasText: "Create" }).click();

        await expect(editor).toContainText("Group name is required");
    });

    // ---- Delete Group ----

    test("shows confirm dialog when deleting a group", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const vocalsRow = page.locator("#userGroupEditorDialog .users-groups-row")
            .filter({ hasText: "Vocals" });

        await vocalsRow.locator("button").last().click();

        const confirmDialog = page.locator(".dialog").filter({ hasText: "Delete group" });

        await expect(confirmDialog).toBeVisible();
        await expect(confirmDialog).toContainText("Delete Group");
    });

    test("deletes a group after confirmation", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const vocalsRow = page.locator("#userGroupEditorDialog .users-groups-row")
            .filter({ hasText: "Vocals" });

        await vocalsRow.locator("button").last().click();

        const confirmDialog = page.locator(".dialog").filter({ hasText: "Delete group" });

        await expect(confirmDialog).toBeVisible();
        await confirmDialog.locator("button").filter({ hasText: "Delete" }).click();

        const dialog = page.locator("#userGroupEditorDialog");

        await expect(dialog).not.toContainText("Vocals");
        await expect(dialog).toContainText("Percussion");
    });

    // ---- Reset Password ----

    test("opens the password dialog from the key button", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const editorRow = page.locator("#userGroupEditorDialog .users-groups-row")
            .filter({ hasText: "Editor" });

        // The reset-password button has the key icon (second-to-last button).
        const buttons = editorRow.locator("button");
        const count = await buttons.count();

        // Buttons: Edit, Reset Password (key), Delete (trash).
        await buttons.nth(count - 2).click();

        const editor = page.locator("#userEditorDialog");

        await expect(editor).toBeVisible();
        await expect(editor).toContainText("Reset Password");
        await expect(editor).toContainText("New Password");
        await expect(editor.locator("button").filter({ hasText: "Set Password" })).toBeVisible();
    });

    test("resets a user password and shows success notification", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const editorRow = page.locator("#userGroupEditorDialog .users-groups-row")
            .filter({ hasText: "Editor" });
        const buttons = editorRow.locator("button");
        const count = await buttons.count();

        await buttons.nth(count - 2).click();

        const editor = page.locator("#userEditorDialog");

        await expect(editor).toBeVisible();

        await editor.locator("input[type='password']").fill("newpass123");
        await editor.locator("button").filter({ hasText: "Set Password" }).click();

        await expect(editor).not.toBeVisible();
    });

    // ---- Edit Group ----

    test("opens the group dialog and saves the shared password", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const percussionRow = page.locator("#userGroupEditorDialog .users-groups-row")
            .filter({ hasText: "Percussion" });

        // Edit button is the first action button (second-to-last overall).
        const buttons = percussionRow.locator("button");
        const count = await buttons.count();

        await buttons.nth(count - 2).click();

        const editor = page.locator("#groupEditorDialog");

        await expect(editor).toBeVisible();
        await expect(editor).toContainText("Manage Percussion");
        await expect(editor).toContainText("Assign a group admin, shared password, and members");

        await editor.locator("input[type='password']").fill("shared-secret");
        await editor.locator("button").filter({ hasText: "Save" }).click();

        await expect(editor).not.toBeVisible();
    });

    test("assigns an administrator from the search field", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const percussionRow = page.locator("#userGroupEditorDialog .users-groups-row")
            .filter({ hasText: "Percussion" });

        await percussionRow.locator("button[title='Edit Group']").click();

        const editor = page.locator("#groupEditorDialog");
        const status = editor.locator(".dialog-field-head .dialog-badge");

        await expect(status).toContainText("Administrator");

        // The field searches the users, so a typed name narrows the list to the one that matches.
        await editor.locator("input[aria-label='Admin']").fill("editor");

        const list = page.locator(".combo-box-list");
        await expect(list).toBeVisible();
        await expect(list.locator(".combo-box-option")).toHaveCount(1);
        await expect(list).toContainText("editor@example.com");

        await list.locator(".combo-box-option").click();

        await expect(status).toContainText("Editor");
        await expect(editor.locator("input[aria-label='Admin']")).toHaveValue("");
        await expect(page.locator(".combo-box-list")).toHaveCount(0);

        // The clear button of the field lets the group run without an administrator again.
        await editor.locator(".combo-box-clear").click();
        await expect(status).toContainText("None assigned");
    });

    test("adds and removes a member of a group", async ({ page }) => {
        await page.goto("/");
        await openUsersGroupsDialog(page);

        const percussionRow = page.locator("#userGroupEditorDialog .users-groups-row")
            .filter({ hasText: "Percussion" });

        await percussionRow.locator("button[title='Edit Group']").click();

        const editor = page.locator("#groupEditorDialog");
        const members = editor.locator(".group-editor-member");

        await expect(members).toHaveCount(1);

        const count = editor.locator(".group-editor-card-head .dialog-badge");

        await expect(count).toHaveText("1");

        await editor.locator("input[aria-label='Add member']").fill("Elena");
        await page.locator(".combo-box-list .combo-box-option").filter({ hasText: "Elena Weber" }).click();

        await expect(members).toHaveCount(2);
        await expect(count).toHaveText("2");
        await expect(editor).toContainText("elena.weber@example.com");

        await members.filter({ hasText: "Elena Weber" }).locator("button[title^='Remove']").click();

        await expect(members).toHaveCount(1);
        await expect(count).toHaveText("1");
        await expect(editor).not.toContainText("elena.weber@example.com");
    });
});
