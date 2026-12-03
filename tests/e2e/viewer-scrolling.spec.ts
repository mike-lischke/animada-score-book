/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { expect, test, type Page } from "@playwright/test";

import type { IScoreScrollPosition } from "../../src/core/AppStorage.js";
import { stringifyPackedArrangement } from "../../src/core/serialisation/snapshot-packing.js";
import type { PortableId } from "../../src/supplement/PortableIds.js";
import { testPortableId } from "../portable-id.js";
import { openSeededStaffScore, routeApi, seededScoreSnapshot, setupAuthenticatedSession } from "./e2e-test-helpers.js";

/** Tracks of the seeded score. They drive the vertical extent, so the viewer has something to scroll. */
const seededTracks = 10;

/** Measures of the seeded score. */
const seededMeasures = 2;

const openRememberedScore = async (page: Page, position: IScoreScrollPosition, scoreId?: PortableId): Promise<void> => {
    await setupAuthenticatedSession(page);

    const snapshot = { ...seededScoreSnapshot(seededTracks, 12), scoreId };
    await page.addInitScript((data: { packed: string; position: IScoreScrollPosition; }) => {
        const sessionId = "e2e-remembered-score";
        window.history.replaceState({ ...(window.history.state ?? {}), sessionId }, "");
        window.sessionStorage.setItem("asb-session-id", sessionId);

        if (window.sessionStorage.getItem("e2e-remembered-score-seeded") !== null) {
            return;
        }

        window.localStorage.setItem(`asb-ui-settings-session-${sessionId}`, JSON.stringify({
            currentScore: data.packed,
            currentScoreScroll: data.position,
            viewSettings: { arrangementViewSettings: { displayMode: "staff" } },
        }));
        window.sessionStorage.setItem("e2e-remembered-score-seeded", "yes");
    }, { packed: stringifyPackedArrangement(snapshot), position });

    await page.goto("/");
    await expect(page.locator(".staff-measure-track-row").first()).toBeVisible();
};

test.beforeEach(async ({ page }) => {
    await routeApi(page);
});

test("scrolls the score vertically with the wheel", async ({ page }) => {
    await openSeededStaffScore(page, seededTracks, seededMeasures);

    const viewer = page.locator("#viewerScrollHost");

    /**
     * @returns The vertical scroll position of the viewer.
     */
    const scrollTop = (): Promise<number> => {
        return viewer.evaluate((element) => {
            return element.scrollTop;
        });
    };

    const scrollable = await viewer.evaluate((element) => {
        return element.scrollHeight > element.clientHeight;
    });

    // A score that fits the viewport would make the wheel assertions below pass without proving anything.
    expect(scrollable).toBe(true);

    // The score is taller than the window, so the wheel goes to the first row instead of the host's centre.
    const row = (await page.locator(".staff-measure-track-row").first().boundingBox())!;
    await page.mouse.move(Math.round(row.x + (row.width / 2)), Math.round(row.y + (row.height / 2)));

    await page.mouse.wheel(0, 300);
    await expect.poll(scrollTop).toBeGreaterThan(0);

    await page.mouse.wheel(0, -300);
    await expect.poll(scrollTop).toBe(0);
});

test("blocks the overscroll per axis, so the vertical wheel keeps passing through", async ({ page }) => {
    await openSeededStaffScore(page, seededTracks, seededMeasures);

    // The score is the host's horizontal scroller, so a swipe past its end stops there. Vertically the host has to
    // keep passing the wheel on to the outer port, which is where the viewer's own overscroll is blocked.
    await expect(page.locator("#trackViewerHost")).toHaveCSS("overscroll-behavior-x", "none");
    await expect(page.locator("#trackViewerHost")).toHaveCSS("overscroll-behavior-y", "auto");
    await expect(page.locator("#viewerScrollHost")).toHaveCSS("overscroll-behavior-x", "none");
    await expect(page.locator("#viewerScrollHost")).toHaveCSS("overscroll-behavior-y", "none");
});

test("restores and remembers the viewport of a saved score by its portable ID", async ({ page }) => {
    const scoreId = testPortableId(42);
    await openRememberedScore(page, { scoreId, x: 320, y: 150 }, scoreId);

    await expect.poll(() => {
        return page.locator("#trackViewerHost").evaluate((element) => {
            return element.scrollLeft;
        });
    }).toBe(320);
    await expect.poll(() => {
        return page.locator("#viewerScrollHost").evaluate((element) => {
            return element.scrollTop;
        });
    }).toBe(150);

    await page.reload();
    await expect(page.locator(".staff-measure-track-row").first()).toBeVisible();

    const stored = await page.evaluate(() => {
        const settings = window.localStorage.getItem("asb-ui-settings-session-e2e-remembered-score");

        return settings ? (JSON.parse(settings) as { currentScoreScroll?: IScoreScrollPosition; }).currentScoreScroll
            : undefined;
    });
    expect(stored).toEqual({ scoreId, x: 320, y: 150 });
    await expect.poll(() => {
        return page.locator("#trackViewerHost").evaluate((element) => {
            return element.scrollLeft;
        });
    }).toBe(320);
});

test("does not give a different saved score the cached viewport", async ({ page }) => {
    await openRememberedScore(page, { scoreId: testPortableId(41), x: 320, y: 150 }, testPortableId(42));

    await expect(page.locator("#trackViewerHost")).toHaveJSProperty("scrollLeft", 0);
    await expect(page.locator("#viewerScrollHost")).toHaveJSProperty("scrollTop", 0);
});

test("restores an unsaved score but clears its viewport when another draft is created", async ({ page }) => {
    await openRememberedScore(page, { x: 320, y: 150 });

    await expect.poll(() => {
        return page.locator("#trackViewerHost").evaluate((element) => {
            return element.scrollLeft;
        });
    }).toBe(320);

    await page.locator("#newScoreButton").click();
    await page.locator("#newScoreTitle").fill("Another draft");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.locator("#newScoreTitle")).not.toBeVisible();

    const stored = await page.evaluate(() => {
        const settings = window.localStorage.getItem("asb-ui-settings-session-e2e-remembered-score");

        return settings ? (JSON.parse(settings) as { currentScoreScroll?: IScoreScrollPosition; }).currentScoreScroll
            : undefined;
    });
    expect(stored).toBeUndefined();
    await expect(page.locator("#trackViewerHost")).toHaveJSProperty("scrollLeft", 0);
});
