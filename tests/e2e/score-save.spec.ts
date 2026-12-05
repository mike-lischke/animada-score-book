/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { expect, test, type Page } from "@playwright/test";

import {
    stringifyPackedArrangement, tryParsePackedArrangement,
} from "../../src/core/serialisation/snapshot-packing.js";
import { arrangementSnapshotVersion } from "../../src/core/serialisation/snapshots.js";
import { EditEntryMode, type IArrangementSnapshot } from "../../src/core/types/general.js";
import { instrumentIdOf } from "../instrument-ids.js";
import { testPortableId } from "../portable-id.js";
import {
    readStoredCurrentScore, routeApi, scrollClearOfToolsBar, setupAnonymousSession, setupAuthenticatedSession,
    showTrackView,
} from "./e2e-test-helpers.js";

/** Four quarter notes, which give an edit something to remove. */
const snapshot = {
    version: arrangementSnapshotVersion,

    // A DB-backed id, which puts the model on its "update an existing score" path.
    scoreId: testPortableId(10996),
    title: "E2E Score Save",
    timeParams: { timeSignature: "4/4", tempo: 120, length: 1, pulse: "1/4" },
    tracks: [{
        id: 300,
        instrumentId: instrumentIdOf("0"),
        measures: [{
            number: 1,
            meter: { beats: 4, beatUnits: 4 },
            events: Array.from({ length: 4 }, (_, index) => {
                return {
                    start: { numerator: index, denominator: 4 },
                    duration: { numerator: 1, denominator: 4 },
                    noteStyleId: "1",
                };
            }),
            subdivisions: [],
        }],
    }],
};

/** What the backend answers with for one action. */
interface IApiAnswer {
    status: number;
    body: unknown;
}

/**
 * @param answer The answer of an action: one for every call, or a sequence whose last entry repeats.
 * @param call The zero-based number of the call.
 *
 * @returns The answer that call receives.
 */
const answerAt = (answer: IApiAnswer | IApiAnswer[], call: number): IApiAnswer => {
    return Array.isArray(answer) ? answer[Math.min(call, answer.length - 1)] : answer;
};

/**
 * Opens the seeded score with the given answers in place. The catch-all of {@link routeApi} covers every other
 * action, so a test only states the one it exercises.
 *
 * @param page The page under test.
 * @param answers The action the backend answers how, keyed by the action name. A sequence answers call by call,
 *                which a test uses for a session that ends while the app runs.
 * @param anonymous Boots the app without a session, which runs it as a demo.
 * @param initialScore The snapshot the app opens.
 */
const openScore = async (page: Page, answers: Record<string, IApiAnswer | IApiAnswer[]>,
    anonymous = false, initialScore: IArrangementSnapshot = snapshot): Promise<void> => {
    await routeApi(page);

    if (anonymous) {
        // Registered after the catch-all of `routeApi`, so it answers the session calls instead of it.
        await setupAnonymousSession(page);
    } else {
        // The catch-all of `routeApi` shadows its own session mocks, which leaves the app without an access token.
        await setupAuthenticatedSession(page);
    }

    const calls = new Map<string, number>();

    for (const action of Object.keys(answers)) {
        await page.route(`**/api?action=${action}`, async (route) => {
            const call = calls.get(action) ?? 0;
            calls.set(action, call + 1);

            const answer = answerAt(answers[action], call);
            await route.fulfill({
                status: answer.status,
                contentType: "application/json",
                body: JSON.stringify(answer.body),
            });
        });
    }

    await page.addInitScript((data: { packed: string; entryMode: number; sessionId: string; anonymous: boolean; }) => {
        window.history.replaceState({ ...(window.history.state ?? {}), sessionId: data.sessionId }, "");
        window.sessionStorage.setItem("asb-session-id", data.sessionId);

        if (data.anonymous) {
            // A demo reads no settings, so only the score it keeps is seeded.
            window.localStorage.setItem("asb-demo-score", JSON.stringify({ version: 1, score: data.packed }));

            return;
        }

        window.localStorage.setItem(`asb-ui-settings-session-${data.sessionId}`, JSON.stringify({
            currentScore: data.packed,
            entryMode: data.entryMode,
            viewSettings: { arrangementViewSettings: { displayMode: "staff" } },
        }));
    }, {
        packed: stringifyPackedArrangement(initialScore),
        entryMode: EditEntryMode.Overwrite,
        sessionId: "e2e-score-save",
        anonymous,
    });

    await page.goto("/");

    if (anonymous) {
        // A demo starts in the grid view, which the test leaves for the staff view it edits in.
        await showTrackView(page, "staff");
    }

    await expect(page.locator(".staff-measure-track-row").first()).toBeVisible();
};

/**
 * Enters edit mode and duplicates the bar, which is the edit a save is asked to store.
 *
 * @param page The page under test.
 */
const editSomething = async (page: Page): Promise<void> => {
    await expect(page.locator("#arrangementActionBar")).toBeVisible();
    await page.locator("#editModeButton").click({ force: true });

    await expect(page.locator(".bar-action-group")).toHaveCount(1);
    await expect(page.locator(".bar-action-button")).toHaveCount(7);

    // The tools bar overlaps the band's right end, so the bar's actions have to be scrolled out first.
    const duplicate = page.locator('.bar-action-button[data-action="duplicate"]');
    await scrollClearOfToolsBar(page, duplicate);
    await duplicate.click();

    await expect(page.locator(".staff-measure-viewer")).toHaveCount(2);
};

test("reports the reason when the backend refuses the save", async ({ page }) => {
    await openScore(page, {
        lockScore: { status: 200, body: { success: true, token: "lock-token" } },
        updateScore: { status: 403, body: { error: "Forbidden" } },
    });
    await editSomething(page);

    await page.keyboard.press("ControlOrMeta+s");

    // The save states what the backend answered instead of claiming it returned no content.
    await expect(page.locator(".toast.error")).toContainText("You do not have permission to save this score.");
});

test("keeps the newly assigned score ID in the cached snapshot", async ({ page }) => {
    const scoreId = testPortableId(10997);
    await openScore(page, {
        addScore: { status: 200, body: { success: true, id: scoreId } },
    }, false, { ...snapshot, scoreId: undefined });
    await editSomething(page);

    await page.keyboard.press("ControlOrMeta+s");
    await expect(page.locator(".toast.info")).toContainText("Score saved.");

    const stored = await readStoredCurrentScore(page);
    expect(tryParsePackedArrangement(stored, [])?.scoreId).toBe(scoreId);
});

test("recreates a deleted score and renews its edit lock", async ({ page }) => {
    const replacementId = testPortableId(10997);
    const lockIds: string[] = [];
    const updates: Array<{ id?: string; token?: string; }> = [];
    page.on("request", (request) => {
        const action = new URL(request.url()).searchParams.get("action");
        if (action === "lockScore") {
            const body = request.postDataJSON() as { scoreId: string; };
            lockIds.push(body.scoreId);
        } else if (action === "updateScore") {
            const body = request.postDataJSON() as { id?: string; token?: string; };
            updates.push({ id: body.id, token: body.token });
        }
    });

    await openScore(page, {
        lockScore: [
            { status: 200, body: { success: true, token: "old-lock" } },
            { status: 200, body: { success: true, token: "new-lock" } },
        ],
        updateScore: [
            { status: 404, body: { error: "Score not found" } },
            { status: 200, body: { success: true } },
        ],
        addScore: { status: 200, body: { success: true, id: replacementId } },
    });
    await editSomething(page);

    await page.keyboard.press("ControlOrMeta+s");
    await expect.poll(() => {
        return lockIds;
    }).toEqual([snapshot.scoreId, replacementId]);

    const duplicate = page.locator('.bar-action-button[data-action="duplicate"]').first();
    await scrollClearOfToolsBar(page, duplicate);
    await duplicate.click();
    await expect(page.locator(".bar-action-group")).toHaveCount(3);
    await page.keyboard.press("ControlOrMeta+s");

    await expect.poll(() => {
        return updates;
    }).toEqual([
        { id: snapshot.scoreId, token: "old-lock" },
        { id: replacementId, token: "new-lock" },
    ]);
});

test("stops editing if the recreated score cannot be locked", async ({ page }) => {
    const replacementId = testPortableId(10997);
    await openScore(page, {
        lockScore: [
            { status: 200, body: { success: true, token: "old-lock" } },
            { status: 409, body: { success: false, locked: true } },
        ],
        updateScore: { status: 404, body: { error: "Score not found" } },
        addScore: { status: 200, body: { success: true, id: replacementId } },
    });
    await editSomething(page);

    await page.keyboard.press("ControlOrMeta+s");

    await expect(page.locator(".toast.warning")).toContainText("The score was saved");
    await expect(page.locator("#trackViewerContainer")).not.toHaveClass(/edit-mode/);
    const stored = await readStoredCurrentScore(page);
    expect(tryParsePackedArrangement(stored, [])?.scoreId).toBe(replacementId);
});

test("keeps edit mode off when the backend refuses the lock", async ({ page }) => {
    await openScore(page, {
        lockScore: { status: 403, body: { error: "Forbidden" } },
    });

    await page.locator("#editModeButton").click({ force: true });

    // Editing without the lock would only fail at the save, so the mode stays off and says why.
    await expect(page.locator(".toast.error")).toContainText("You do not have permission to edit this score.");
    await expect(page.locator("#trackViewerContainer")).not.toHaveClass(/edit-mode/);
});

test("asks for a login when the session cannot be renewed", async ({ page }) => {
    await openScore(page, {
        // The session is valid when the app starts and ends while it runs.
        refresh: [
            { status: 200, body: { token: "test-token" } },
            { status: 401, body: { error: "No refresh token" } },
        ],
        lockScore: { status: 401, body: { error: "Authentication required." } },
    });

    await page.locator("#editModeButton").click({ force: true });

    await expect(page.locator("#loginDialog")).toBeVisible();
});

test("lets a visitor without a session edit locally and refuses to save", async ({ page }) => {
    let lockCalls = 0;
    let saveCalls = 0;

    await openScore(page, {}, true);

    await page.route("**/api?action=lockScore", async (route) => {
        lockCalls++;
        await route.fulfill({ status: 401, body: JSON.stringify({ error: "Authentication required." }) });
    });
    await page.route("**/api?action=updateScore", async (route) => {
        saveCalls++;
        await route.fulfill({ status: 401, body: JSON.stringify({ error: "Authentication required." }) });
    });

    await editSomething(page);

    // The edit starts without a lock and stays in this browser.
    await expect(page.locator(".toast.info")).toContainText("Editing locally. Sign in to save your changes.");
    await expect(page.locator(".arrangement-save-chip")).toHaveText("Unsaved changes");

    await page.locator("#saveButton").click();

    // Saving is refused in the browser instead of reaching the backend and losing the local copy to a reload.
    await expect(page.locator(".toast.warning")).toContainText("Sign in to save this score.");
    await expect(page.locator("#loginDialog")).toHaveCount(0);
    expect(lockCalls).toBe(0);
    expect(saveCalls).toBe(0);

    // Leaving edit mode keeps the local edit; only a save would have written it.
    await page.locator("#editModeButton").click({ force: true });
    await expect(page.locator(".staff-measure-viewer")).toHaveCount(2);
});
