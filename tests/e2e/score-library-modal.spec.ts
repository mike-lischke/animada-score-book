/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { expect, test, type Page } from "@playwright/test";
import { instrumentIdOf } from "../instrument-ids.js";
import { testPortableId as id } from "../portable-id.js";
import type { PortableId } from "../../src/supplement/PortableIds.js";

interface ITagFilterGroup {
    tags?: PortableId[];
    text?: string;
}

interface IFilterTarget {
    name: string;
    tagIds: PortableId[];
}

interface IScoreLibraryMockOptions {
    /** The status the score request answers with; 200 serves the arrangement the app stored for the session. */
    getScoreStatus?: number;

    /** Whether the caller may select a shared list but not edit it. */
    setListReadOnly?: boolean;

    /** Whether the caller sees no set list at all. */
    hideSetLists?: boolean;
}

interface IScoreLibraryMock {
    /**
     * Sets the content the score request answers with.
     *
     * @param content The packed arrangement a load should receive.
     */
    setScoreContent: (content: string) => void;

    /** The manual filters the collection sent with a set-list query, oldest first. */
    setListQueries: Array<{ id: PortableId; groups: ITagFilterGroup[]; }>;

    /** The manual filters the collection sent with an overall query, oldest first. */
    scoreQueries: ITagFilterGroup[][];
}

/**
 * Sets up the backend for the score library: one score, one filterable tag and a signed-in administrator.
 *
 * @param page The Playwright page to set up routes on.
 * @param options Overrides for the score request.
 *
 * @returns The handles the tests need to steer the mocked backend.
 */
const setupLibraryApi = async (page: Page, options: IScoreLibraryMockOptions = {}): Promise<IScoreLibraryMock> => {
    let scoreContent = "";
    const setListQueries: IScoreLibraryMock["setListQueries"] = [];
    const scoreQueries: IScoreLibraryMock["scoreQueries"] = [];

    /**
     * @param score The score a query answers with.
     * @param groups The manual filter groups of the request.
     *
     * @returns Whether the score satisfies one of the OR-ed groups; an empty filter keeps every score.
     */
    const matchesFilter = (score: IFilterTarget, groups: ITagFilterGroup[]): boolean => {
        if (groups.length === 0) {
            return true;
        }

        return groups.some((group) => {
            const tags = group.tags ?? [];
            const text = group.text ?? "";

            return tags.every((tagId) => {
                return score.tagIds.includes(tagId);
            }) && score.name.toLowerCase().includes(text.toLowerCase());
        });
    };

    const lineup = {
        status: "ok",
        tracks: [
            { trackId: 1, instrumentId: instrumentIdOf("5") },
            { trackId: 2, instrumentId: instrumentIdOf("5") },
            { trackId: 3, instrumentId: instrumentIdOf("7") },
        ],
    };

    await page.route("**/api**", async (route) => {
        const url = new URL(route.request().url());
        const action = url.searchParams.get("action");

        if (action === "health") {
            await route.fulfill({
                status: 200, contentType: "application/json",
                body: JSON.stringify({
                    status: "ok", initialized: true, engine: "mysql", hasData: true, hasUsers: true,
                    configLoaded: true, host: "127.0.0.1", port: 3306, database: "animada_score_book",
                }),
            });

            return;
        }

        if (action === "whoami") {
            await route.fulfill({
                status: 200, contentType: "application/json",
                body: JSON.stringify({
                    authenticated: true,
                    user: { id: id(1), email: "admin@example.com", displayName: "Administrator", isAdmin: true },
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
                status: 200, contentType: "application/json", body: JSON.stringify({ token: "test-token" }),
            });

            return;
        }

        if (action === "listSoundLib") {
            await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([]) });

            return;
        }

        if (action === "listTags") {
            await route.fulfill({
                status: 200, contentType: "application/json",
                body: JSON.stringify({
                    tags: [
                        {
                            id: id(7), name: "Caixa", colorIndex: 2, editable: false, assignable: true, usageCount: 1,
                            instrumentId: instrumentIdOf("5"),
                        },
                        {
                            id: id(11), name: "Wettkampf", colorIndex: 4, editable: false, assignable: true,
                            usageCount: 1,
                        },
                    ],
                }),
            });

            return;
        }

        if (action === "listScores") {
            // The client reads the whole collection once and filters it itself, so the answer holds every score the
            // caller can read. The groups still narrow it here, which keeps a direct request honest.
            const request = route.request();
            const body = request.postDataJSON() as { groups?: ITagFilterGroup[]; } | null;
            const groups = body?.groups ?? [];
            scoreQueries.push(groups);

            const listed = [
                {
                    id: id(42), name: "Test Score", tagIds: [id(7), id(11)], lineup,
                    perm: { isOwner: true, canRead: true, canWrite: true, isWorld: true, groupIds: [] },
                },
                {
                    id: id(43), name: "Set Score", tagIds: [id(40), id(7)], lineup,
                    perm: { isOwner: true, canRead: true, canWrite: true, isWorld: false, groupIds: [] },
                },
                {
                    id: id(44), name: "Set Score Two", tagIds: [id(40)],
                    lineup: { status: "ok", tracks: [{ trackId: 4, instrumentId: instrumentIdOf("7") }] },
                    perm: { isOwner: true, canRead: true, canWrite: true, isWorld: false, groupIds: [] },
                },
            ];
            const scores = listed.filter((score) => {
                return matchesFilter(score, groups);
            });

            await route.fulfill({
                status: 200, contentType: "application/json",
                body: JSON.stringify({ scores }),
            });

            return;
        }

        if (action === "listSetLists") {
            const setLists = options.hideSetLists ? [] : [
                {
                    id: id(4), name: "Auftritt", tagId: id(40), revision: 1, memberCount: 2, groups: [],
                    editable: options.setListReadOnly !== true, managesAccess: options.setListReadOnly !== true,
                },
            ];

            await route.fulfill({
                status: 200, contentType: "application/json",
                body: JSON.stringify({
                    setLists,
                    readableScoreCount: 2,
                    canCreate: options.setListReadOnly !== true && options.hideSetLists !== true,
                }),
            });

            return;
        }

        if (action === "getSetList") {
            const request = route.request();
            const body = request.postDataJSON() as {
                id?: PortableId; groups?: ITagFilterGroup[];
            } | null;
            const listId = body?.id ?? id(4);
            const groups = body?.groups ?? [];
            setListQueries.push({ id: listId, groups });

            // Membership is the list's tag. A second member without the manual tag shows the intersection.
            const members = [
                {
                    id: id(43), name: "Set Score", tagIds: [id(40), id(7)], lineup,
                    perm: { isOwner: true, canRead: true, canWrite: true, isWorld: false, groupIds: [] },
                },
                {
                    id: id(44), name: "Set Score Two", tagIds: [id(40)],
                    lineup: { status: "ok", tracks: [{ trackId: 4, instrumentId: instrumentIdOf("7") }] },
                    perm: { isOwner: true, canRead: true, canWrite: true, isWorld: false, groupIds: [] },
                },
            ];
            const scores = members.filter((score) => {
                return matchesFilter(score, groups);
            });

            await route.fulfill({
                status: 200, contentType: "application/json",
                body: JSON.stringify({
                    id: listId, name: "Auftritt", tagId: id(40), revision: 1, memberCount: members.length, groups: [],
                    editable: options.setListReadOnly !== true,
                    managesAccess: options.setListReadOnly !== true,
                    scores,
                    elements: [],
                    order: scores.map((score) => {
                        return { kind: "score", id: score.id };
                    }),
                }),
            });

            return;
        }

        if (action === "getScore") {
            const status = options.getScoreStatus ?? 200;

            if (status !== 200) {
                await route.fulfill({
                    status, contentType: "application/json", body: JSON.stringify({ error: "Forbidden" }),
                });

                return;
            }

            await route.fulfill({
                status: 200, contentType: "application/json",
                body: JSON.stringify({
                    id: id(42), name: "Test Score", content: scoreContent, tagIds: [id(7)],
                    perm: { isOwner: true, canRead: true, canWrite: true, isWorld: true, groupIds: [] },
                }),
            });

            return;
        }

        await route.fulfill({
            status: 200, contentType: "application/json", body: JSON.stringify({ success: true, id: id(42) }),
        });
    });

    return {
        setScoreContent: (content: string) => {
            scoreContent = content;
        },
        setListQueries,
        scoreQueries,
    };
};

/** The localStorage prefix of the settings record a browser tab keeps; the current score is stored in one. */
const sessionSettingsPrefix = "asb-ui-settings-session-";

/**
 * @param page The Playwright page.
 *
 * @returns The arrangement the app stored for the session, which is readable score content. Waits until the app
 * saved it, which happens once the startup arrangement is in place.
 */
const currentScore = async (page: Page): Promise<string> => {
    const readStoredScore = (prefix: string): string => {
        const keys = Object.keys(localStorage).filter((key) => {
            return key.startsWith(prefix);
        });

        for (const key of keys) {
            const raw = localStorage.getItem(key);
            const settings = raw ? JSON.parse(raw) as { currentScore?: string; } : {};
            const score = settings.currentScore ?? "";

            if (score.length > 0) {
                return score;
            }
        }

        return "";
    };

    await page.waitForFunction(readStoredScore, sessionSettingsPrefix, { timeout: 10_000 });

    return await page.evaluate(readStoredScore, sessionSettingsPrefix);
};

test.describe("Score library modal", () => {
    test("opens as a dialog and shows the list", async ({ page }) => {
        await setupLibraryApi(page);
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();

        const dialog = page.locator("#scoreLibraryDialog");
        await expect(dialog).toBeVisible();
        await expect(dialog).toHaveAttribute("role", "dialog");
        await expect(dialog).toHaveAttribute("aria-modal", "true");
        await expect(page.locator(".du-drawer")).toHaveCount(0);
        await expect(page.locator("#scoreCardsHost .score-card")).toHaveCount(3);
    });

    test("selects a set list pill and shows its saved order", async ({ page }) => {
        await setupLibraryApi(page);
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();
        await expect(page.locator("#scoreLibraryDialog")).toBeVisible();

        const pills = page.locator(".set-list-pill");
        await expect(pills).toHaveCount(2);
        await expect(pills.nth(0)).toContainText("All Scores");
        await expect(page.locator("#set-list-tab-all")).toHaveAttribute("aria-selected", "true");
        await expect(pills.nth(1)).toContainText("Auftritt");

        await page.locator(`#set-list-tab-${id(4)}`).click();

        // A card that the switch drops keeps the place it had until its fade out is over, so only the cards of the
        // active list count here.
        const cards = page.locator("#scoreCardsHost .score-card:not(.score-card-leaving)");

        await expect(page.locator(`#set-list-tab-${id(4)}`)).toHaveAttribute("aria-selected", "true");
        await expect(cards).toHaveCount(2);
        await expect(cards.nth(0)).toContainText("Set Score");
        await expect(cards.nth(1)).toContainText("Set Score Two");

        await page.locator("#set-list-tab-all").click();

        await expect(cards).toHaveCount(3);
        await expect(cards.first()).toContainText("Test Score");
    });

    test("closes on Escape and gives the focus back to the library button", async ({ page }) => {
        await setupLibraryApi(page);
        await page.goto("/");

        // WebKit does not focus a button the mouse clicks, so the button is opened with the keyboard: only a
        // trigger that holds the focus has one the dialog can give back.
        const libraryButton = page.locator("#scoreLibraryButton");
        await libraryButton.focus();
        await page.keyboard.press("Enter");
        await expect(page.locator("#scoreLibraryDialog")).toBeVisible();

        await page.keyboard.press("Escape");

        await expect(page.locator("#scoreLibraryDialog")).toHaveCount(0);
        await expect(libraryButton).toBeFocused();
    });

    test("closes on a click beside the dialog", async ({ page }) => {
        await setupLibraryApi(page);
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();
        await expect(page.locator("#scoreLibraryDialog")).toBeVisible();

        await page.mouse.click(4, 4);

        await expect(page.locator("#scoreLibraryDialog")).toHaveCount(0);
    });

    test("keeps Tab inside the dialog", async ({ page }) => {
        await setupLibraryApi(page);
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();
        const dialog = page.locator("#scoreLibraryDialog");
        await expect(dialog).toBeVisible();

        for (let index = 0; index < 25; index++) {
            await page.keyboard.press("Tab");
        }

        const focusStaysInside = await dialog.evaluate((element) => {
            return element.contains(document.activeElement);
        });

        expect(focusStaysInside).toBe(true);
    });

    test("keeps the tag filter when the library is reopened", async ({ page }) => {
        await setupLibraryApi(page);
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();

        await page.locator("#scoreFilterGroup .tag-input-add-button").click();
        await page.locator(".tag-input-picker-pill").filter({ hasText: "Caixa" }).click();
        await expect(page.locator("#scoreFilterGroup")).toContainText("Caixa");

        // The first Escape closes the tag picker the add button opened, the second one the library.
        await page.keyboard.press("Escape");
        await expect(page.locator(".tag-input-picker")).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(page.locator("#scoreLibraryDialog")).toHaveCount(0);

        await page.locator("#scoreLibraryButton").click();
        await expect(page.locator("#scoreFilterGroup")).toContainText("Caixa");
    });

    test("filters by an instrument tag and counts the scores", async ({ page }) => {
        await setupLibraryApi(page);
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();
        await expect(page.locator(".score-filter-count")).toHaveText("3 scores");

        await page.locator("#scoreFilterGroup .tag-input-add-button").click();
        await page.locator(".tag-input-picker-pill").filter({ hasText: "Caixa" }).click();

        await expect(page.locator("#scoreFilterGroup .tag-input-tag")).toHaveText("Caixa");
        await expect(page.locator(".score-filter-count")).toHaveText("2 scores");
        // The instrument tag filters, but a card does not repeat it as a chip.
        const chips = page.locator(".score-card-tags").first();
        await expect(chips).toContainText("Wettkampf");
        await expect(chips).not.toContainText("Caixa");
    });

    test("offers every tag as a pill from the add button of the field", async ({ page }) => {
        await setupLibraryApi(page);
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();

        // A click into the text searches titles, so the pills stay closed.
        await page.locator("#scoreFilterGroup input").click();
        await expect(page.locator(".tag-input-picker-pill")).toHaveCount(0);

        await page.locator("#scoreFilterGroup .tag-input-add-button").click();
        await expect(page.locator(".tag-input-picker-pill")).toHaveCount(2);
        // A pill wears the colour of its tag.
        await expect(page.locator(".tag-input-picker-pill").first()).toHaveClass(/tag-input-picker-pill-colored/);

        // Picking a pill filters the list without typing anything.
        await page.locator(".tag-input-picker-pill").filter({ hasText: "Caixa" }).click();
        await expect(page.locator("#scoreFilterGroup .tag-input-tag")).toHaveText("Caixa");
    });

    test("searches the score titles with the free text of a row", async ({ page }) => {
        await setupLibraryApi(page);
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();

        const input = page.locator("#scoreFilterGroup input");
        await input.fill("Test");
        await expect(page.locator("#scoreCardsHost .score-card")).toHaveCount(1);

        await input.fill("Gesucht");
        await expect(page.locator("#scoreCardsHost .score-card")).toHaveCount(0);
        // A text that names a tag still searches titles; it never becomes a tag.
        await expect(page.locator("#scoreFilterGroup .tag-input-tag")).toHaveCount(0);
    });

    test("offers a further tag group below a row and resets the filter", async ({ page }) => {
        await setupLibraryApi(page);
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();

        await page.locator("#scoreFilterGroup .tag-input-add-button").click();
        await page.locator(".tag-input-picker-pill").filter({ hasText: "Caixa" }).click();

        await page.locator(".score-filter-group-add").first().click();
        await expect(page.locator("#scoreFilterGroup-1")).toBeVisible();

        await page.locator("#scoreFilterGroup-1 .tag-input-add-button").click();
        await page.locator(".tag-input-picker-pill").filter({ hasText: "Wettkampf" }).click();

        await expect(page.locator("#scoreFilterGroup .tag-input-tag")).toHaveText("Caixa");
        await expect(page.locator("#scoreFilterGroup-1 .tag-input-tag")).toHaveText("Wettkampf");

        await page.locator("#scoreFilterReset").click();
        await expect(page.locator("#scoreFilterGroup-1")).toHaveCount(0);
        await expect(page.locator("#scoreFilterGroup .tag-input-tag")).toHaveCount(0);
        await expect(page.locator("#scoreFilterReset")).toHaveCount(0);
    });

    test("takes the last tag off with the delete key while the text is empty", async ({ page }) => {
        await setupLibraryApi(page);
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();

        await page.locator("#scoreFilterGroup .tag-input-add-button").click();
        await page.locator(".tag-input-picker-pill").filter({ hasText: "Caixa" }).click();
        await expect(page.locator("#scoreFilterGroup .tag-input-tag")).toHaveText("Caixa");

        await page.locator("#scoreFilterGroup input").press("Backspace");
        await expect(page.locator("#scoreFilterGroup .tag-input-tag")).toHaveCount(0);
    });

    test("closes after loading a score", async ({ page }) => {
        const api = await setupLibraryApi(page);
        await page.goto("/");

        api.setScoreContent(await currentScore(page));

        await page.locator("#scoreLibraryButton").click();
        const entry = page.locator("#scoreCardsHost .score-card").first();
        await expect(entry).toBeVisible();

        await entry.locator(".score-card-open").click();

        await expect(page.locator("#scoreLibraryDialog")).toHaveCount(0);
        await expect(page.locator("#trackViewerContentHost")).toBeFocused();

        await page.keyboard.press("Space");
        await expect(page.locator("#playbackButton")).toHaveAttribute("aria-pressed", "true");
        await page.keyboard.press("Space");
        await expect(page.locator("#playbackButton")).toHaveAttribute("aria-pressed", "false");
    });

    test("stays open when the score cannot be read", async ({ page }) => {
        await setupLibraryApi(page, { getScoreStatus: 403 });
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();
        const entry = page.locator("#scoreCardsHost .score-card").first();
        await expect(entry).toBeVisible();

        await entry.locator(".score-card-open").click();

        await expect(page.locator("#scoreLibraryDialog")).toBeVisible();
    });

    test("fills nearly the whole small viewport and stays operable", async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 720 });
        await setupLibraryApi(page);
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();
        await expect(page.locator("#scoreLibraryDialog")).toBeVisible();

        const box = await page.locator("#scoreLibraryDialog").boundingBox();
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThan(370);
        expect(box!.height).toBeGreaterThan(690);

        await expect(page.locator("#scoreListNewScore")).toBeVisible();

        await page.locator(`#set-list-tab-${id(4)}`).click();
        await expect(page.locator("#scoreCardsHost .score-card:not(.score-card-leaving)")).toHaveCount(2);

        await page.locator(`#score-card-lineup-toggle-${id(43)}`).click();
        await expect(page.locator(`#score-card-lineup-${id(43)} .score-card-track`)).toHaveCount(3);

        await page.keyboard.press("Escape");
        await expect(page.locator("#scoreLibraryDialog")).toHaveCount(0);
    });

    test("combines the active set list with the manual filter and keeps the filter on All Scores", async ({ page }) => {
        const api = await setupLibraryApi(page);
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();
        await page.locator("#scoreFilterGroup .tag-input-add-button").click();
        await page.locator(".tag-input-picker-pill").filter({ hasText: "Caixa" }).click();

        const cards = page.locator("#scoreCardsHost .score-card:not(.score-card-leaving)");
        await expect(cards).toHaveCount(2);
        await expect(cards.first()).toContainText("Test Score");

        await page.locator(`#set-list-tab-${id(4)}`).click();

        // The list's tag and the manual tag are two restrictions: only the member that carries both stays. Both run
        // on the cached collection, so the requests never carry the manual filter.
        await expect(cards).toHaveCount(1);
        await expect(cards).toContainText("Set Score");
        expect(api.setListQueries.some((query) => {
            return query.id === id(4);
        })).toBe(true);
        expect(api.setListQueries.every((query) => {
            return query.groups.length === 0;
        })).toBe(true);

        await page.locator("#set-list-tab-all").click();

        // All Scores drops only the list's restriction; the manual filter stays in place.
        await expect(cards).toHaveCount(2);
        await expect(cards.first()).toContainText("Test Score");
        await expect(page.locator("#scoreFilterGroup .tag-input-tag")).toHaveText("Caixa");
        expect(api.scoreQueries.every((groups) => {
            return groups.length === 0;
        })).toBe(true);
    });

    test("opens the lineup and keeps two tracks of one instrument apart", async ({ page }) => {
        await setupLibraryApi(page);
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();

        const toggle = page.locator(`#score-card-lineup-toggle-${id(42)}`);
        await expect(toggle).toContainText("Lineup (3 voices)");

        await toggle.click();

        const lineup = page.locator(`#score-card-lineup-${id(42)}`);
        await expect(lineup).toBeVisible();
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        await expect(lineup.locator(".score-card-track")).toHaveCount(3);
        await expect(lineup.locator(".score-card-track-name").filter({ hasText: "Caixa" })).toHaveCount(2);
        await expect(lineup.locator(".score-card-track-name").filter({ hasText: "Surdo 3ª" })).toHaveCount(1);
    });

    test("offers a shared read-only list without its edit and add controls", async ({ page }) => {
        await setupLibraryApi(page, { setListReadOnly: true });
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();
        await page.locator(`#set-list-tab-${id(4)}`).click();

        const cards = page.locator("#scoreCardsHost .score-card:not(.score-card-leaving)");
        await expect(cards).toHaveCount(2);
        await expect(page.locator("#setListsEdit")).toHaveCount(0);
        await expect(page.locator("#setListsAdd")).toHaveCount(0);
    });

    test("opens the set-list name form above the library and closes only that form on Escape", async ({ page }) => {
        await setupLibraryApi(page);
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();
        await page.locator("#setListsAdd").click();

        await expect(page.locator("#setListCreateDialog")).toBeVisible();
        await expect(page.locator("#scoreLibraryDialog")).toBeVisible();

        await page.keyboard.press("Escape");

        await expect(page.locator("#setListCreateDialog")).toHaveCount(0);
        await expect(page.locator("#scoreLibraryDialog")).toBeVisible();
    });

    test("asks about unsaved running-order changes before leaving the edit mode", async ({ page }) => {
        await setupLibraryApi(page);
        await page.goto("/");

        await page.locator("#scoreLibraryButton").click();
        await page.locator(`#set-list-tab-${id(4)}`).click();
        await page.locator("#setListsEdit").click();
        await expect(page.locator("#setListEditor")).toBeVisible();

        const membership = page.locator(`#score-card-member-${id(42)}`);
        await expect(membership).toBeVisible();
        await membership.check();

        // The library refuses to close while the draft is pending.
        await page.keyboard.press("Escape");
        await expect(page.locator("#scoreLibraryDialog")).toBeVisible();
        await expect(page.locator("#setListCloseBlocked")).toBeVisible();

        await page.locator("#setListsEdit").click();
        await page.locator("#refuse").click();
        await expect(page.locator("#setListEditor")).toBeVisible();

        await page.locator("#setListsEdit").click();
        await page.locator("#alternative").click();
        await expect(page.locator("#setListEditor")).toHaveCount(0);
        await expect(page.locator("#scoreLibraryDialog")).toBeVisible();
    });
});
