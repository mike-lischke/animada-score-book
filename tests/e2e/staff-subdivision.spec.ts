/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { expect, test } from "@playwright/test";

import { stringifyPackedArrangement } from "../../src/core/serialisation/snapshot-packing.js";
import { arrangementSnapshotVersion } from "../../src/core/serialisation/snapshots.js";
import { EditEntryMode } from "../../src/core/types/general.js";
import { instrumentIdOf } from "../instrument-ids.js";
import { routeApi } from "./e2e-test-helpers.js";

/** Two quarter notes followed by a rest, so a subdivision has room in the bar. */
const snapshot = {
    version: arrangementSnapshotVersion,
    title: "E2E Staff Subdivision",
    timeParams: { timeSignature: "4/4", tempo: 120, length: 1, pulse: "1/4" },
    tracks: [{
        id: 200,
        instrumentId: instrumentIdOf("0"),
        measures: [{
            number: 1,
            meter: { beats: 4, beatUnits: 4 },
            events: [
                {
                    start: { numerator: 0, denominator: 1 }, duration: { numerator: 1, denominator: 4 },
                    noteStyleId: "1"
                },
                {
                    start: { numerator: 1, denominator: 4 }, duration: { numerator: 1, denominator: 4 },
                    noteStyleId: "1"
                },
                { start: { numerator: 1, denominator: 2 }, duration: { numerator: 1, denominator: 2 } },
            ],
            subdivisions: [],
        }],
    }],
};

test.beforeEach(async ({ page }) => {
    await routeApi(page);
    await page.addInitScript((data: { packed: string; entryMode: EditEntryMode; }) => {
        const sessionId = "e2e-staff-subdivision";
        window.history.replaceState({ ...(window.history.state ?? {}), sessionId }, "");
        window.sessionStorage.setItem("asb-session-id", sessionId);
        window.localStorage.setItem(`asb-ui-settings-session-${sessionId}`, JSON.stringify({
            currentScore: data.packed,
            entryMode: data.entryMode,
            viewSettings: { arrangementViewSettings: { displayMode: "staff" } },
        }));
    }, { packed: stringifyPackedArrangement(snapshot), entryMode: EditEntryMode.Overwrite });

    await page.goto("/");
    await expect(page.locator(".staff-measure-track-row").first()).toBeVisible();
    await page.locator("#editModeButton").click({ force: true });
});

test("creates a subdivision from the notes selected in the staff view", async ({ page }) => {
    await page.locator(".staff-measure-track-row .staff-note-head-symbol").first().click();
    await expect(page.locator("#selectionEditPopup .subdivision-toolbar")).toBeVisible();
    const runsBefore = await page.locator(".staff-note-viewer-run").count();

    await page.locator(".subdivision-toolbar button").first().click();
    const quadruplet = page.locator(".subdivision-toolbar .du-dropdown li", { hasText: "Quadruplet" }).locator("a");

    // A quarter note is four grid steps long, so a 4:1 split must be offered for it.
    await expect(quadruplet).toBeVisible();
    await quadruplet.click({ force: true });

    // The quarter note becomes the subdivision's four slots, so the measure holds three runs more.
    await expect.poll(() => {
        return page.locator(".staff-note-viewer-run").count();
    }).toBe(runsBefore + 3);
});

test("applies a length to a note beside a subdivision", async ({ page }) => {
    await page.locator(".staff-measure-track-row .staff-note-head-symbol").first().click();
    await expect(page.locator("#selectionEditPopup .subdivision-toolbar")).toBeVisible();
    await page.locator(".subdivision-toolbar button").first().click();
    const quadruplet = page.locator(".subdivision-toolbar .du-dropdown li", { hasText: "Quadruplet" }).locator("a");
    await quadruplet.click({ force: true });

    // The quarter note behind the subdivision is an event of its own, so it takes a new length even
    // though its track holds a subdivision. The marks come from the model, so the dot only lights up
    // when the edit really reached it.
    const noteSymbols = page.locator(".staff-measure-track-row .staff-note-head-symbol");
    await expect(noteSymbols).toHaveCount(2);
    await noteSymbols.nth(1).click();
    await expect(page.locator(".note-length-toolbar .note-length-button").first()).toBeEnabled();

    await page.locator(".note-length-toolbar .note-dot-button").click();

    await expect(page.locator(".note-length-toolbar .note-dot-button.du-btn-primary")).toBeVisible();
});

test("nests a subdivision inside the first slot of the subdivision around it", async ({ page }) => {
    const runsBefore = await page.locator(".staff-note-viewer-run").count();

    await page.locator(".staff-measure-track-row .staff-note-head-symbol").first().click();
    await expect(page.locator("#selectionEditPopup .subdivision-toolbar")).toBeVisible();
    await page.locator(".subdivision-toolbar button").first().click();
    await page.locator(".subdivision-toolbar .du-dropdown li", { hasText: "Triplet" }).locator("a")
        .click({ force: true });

    // The creation leaves the first slot selected, so the selection moves aside before it is addressed again.
    await page.locator(".staff-measure-track-row .staff-note-head-symbol").nth(1).click();
    await expect(page.locator("#selectionEditPopup .subdivision-toolbar")).toBeVisible();

    // The first slot starts exactly on the beat, so only its fraction shows that it is a slot of a tuplet.
    await page.locator(".staff-measure-track-row .staff-note-head-symbol").first().click();
    await expect(page.locator("#selectionEditPopup .subdivision-toolbar")).toBeVisible();
    await page.locator(".subdivision-toolbar button").first().click();

    const triplet = page.locator(".subdivision-toolbar .du-dropdown li", { hasText: "Triplet" }).locator("a");
    await expect(triplet).toBeVisible();
    await expect(triplet).not.toHaveAttribute("aria-disabled", "true");
    await triplet.click({ force: true });

    // The nested triplet and the two slots beside it are four runs more than the measure held before.
    await expect.poll(() => {
        return page.locator(".staff-note-viewer-run").count();
    }).toBe(runsBefore + 4);

    // The outer tuplet is labelled above the notes, the nested one below them.
    await expect(page.locator(".staff-note-viewer-tuplet-above .staff-note-viewer-tuplet-text")).toHaveText("3");
    await expect(page.locator(".staff-note-viewer-tuplet-below .staff-note-viewer-tuplet-text")).toHaveText("3");
});

test("nests a subdivision inside a later slot of the subdivision around it", async ({ page }) => {
    const runsBefore = await page.locator(".staff-note-viewer-run").count();

    await page.locator(".staff-measure-track-row .staff-note-head-symbol").first().click();
    await expect(page.locator("#selectionEditPopup .subdivision-toolbar")).toBeVisible();
    await page.locator(".subdivision-toolbar button").first().click();
    await page.locator(".subdivision-toolbar .du-dropdown li", { hasText: "Triplet" }).locator("a")
        .click({ force: true });

    // The triplet's second slot is a rest, so the run stands in for the slot's note head.
    await page.locator(".staff-note-viewer-run").nth(1).click();
    await page.locator(".subdivision-toolbar button").first().click();
    await page.locator(".subdivision-toolbar .du-dropdown li", { hasText: "Triplet" }).locator("a")
        .click({ force: true });

    // The nested triplet and the two slots beside it are four runs more than the measure held before.
    await expect.poll(() => {
        return page.locator(".staff-note-viewer-run").count();
    }).toBe(runsBefore + 4);

    // The outer tuplet is labelled above the notes, the nested one below them.
    await expect(page.locator(".staff-note-viewer-tuplet-above .staff-note-viewer-tuplet-text")).toHaveText("3");
    await expect(page.locator(".staff-note-viewer-tuplet-below .staff-note-viewer-tuplet-text")).toHaveText("3");
});
