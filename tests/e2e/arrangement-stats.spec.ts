/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { expect, test, type Page } from "@playwright/test";

import { stringifyPackedArrangement } from "../../src/core/serialisation/snapshot-packing.js";
import { arrangementSnapshotVersion } from "../../src/core/serialisation/snapshots.js";
import type { IArrangementSnapshot, ITrackPieceSnapshot } from "../../src/core/types/general.js";
import { instrumentIdOf } from "../instrument-ids.js";
import { beijaFlorImportPath, expectImportedPolyrhythmSong, routeApi } from "./e2e-test-helpers.js";

const meter = { beats: 4, beatUnits: 4 };

/**
 * @param number The 1-based measure number.
 *
 * @returns The bar of a whole rest.
 */
const restPiece = (number: number): ITrackPieceSnapshot => {
    return {
        number,
        meter,
        events: [{ start: { numerator: 0, denominator: 1 }, duration: { numerator: 1, denominator: 1 } }],
        subdivisions: [],
    };
};

/**
 * @returns The snapshot of three bars of whole rests at 120 bpm, the second of them repeated once.
 */
const repeatedSnapshot = (): IArrangementSnapshot => {
    return {
        version: arrangementSnapshotVersion,
        title: "E2E arrangement stats repeat",
        timeParams: { timeSignature: "4/4", tempo: 120, length: 3, pulse: "1/4" },
        tracks: [{ id: 300, instrumentId: instrumentIdOf("0"), measures: [restPiece(1), restPiece(2), restPiece(3)] }],
        extensions: { repeatBars: { 2: { start: true, end: true } } },
    };
};

/**
 * Loads a score into the app through the session settings the app restores on start.
 *
 * @param page The page under test.
 * @param score The score to load.
 */
const seedScore = async (page: Page, score: IArrangementSnapshot): Promise<void> => {
    await page.addInitScript((packed: string) => {
        const sessionId = "e2e-arrangement-stats-repeat";
        window.history.replaceState({ ...(window.history.state ?? {}), sessionId }, "");
        window.sessionStorage.setItem("asb-session-id", sessionId);
        window.localStorage.setItem(`asb-ui-settings-session-${sessionId}`, JSON.stringify({
            currentScore: packed,
        }));
    }, stringifyPackedArrangement(score));

    await page.goto("/");
    await expect(page.locator("#scoreStats")).toBeVisible();
};

test.beforeEach(async ({ page }) => {
    await routeApi(page);
});

test.describe("Arrangement stats", () => {
    test("shows the performance metrics below the arrangement name", async ({ page }) => {
        await page.goto(beijaFlorImportPath);
        await expectImportedPolyrhythmSong(page);

        const stats = page.locator("#scoreStats");

        await expect(stats).toBeVisible();

        // Expected format: "4/4 • 14 bars • X s"
        await expect(stats).toHaveText(/4\/4\s*•\s*14\s+bars\s*•\s*[\d.]+\s*s/);
    });

    test("counts the bars a repeat plays in the stats", async ({ page }) => {
        await seedScore(page, repeatedSnapshot());

        // The second bar is played twice, so the performance is one bar longer than the score.
        await expect(page.locator("#scoreStats")).toHaveText(/4\/4\s*•\s*4\s+bars/);

        // Four bars of two seconds each, twice as long as the three written bars would take.
        await expect(page.locator("#scoreStats")).toHaveText(/•\s*8(\.0+)?\s*s/);
    });
});
