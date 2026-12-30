/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ScoreBookDataModel } from "../../src/core/ScoreBookDataModel.js";
import { ScoreElementKind, ScoreElementRegistry } from "../../src/ui/ScoreElementRegistry.js";
import { SelectionManager } from "../../src/ui/SelectionManager.js";
import { SelectionGranularity, type ISelectionEntry } from "../../src/ui/SelectionSerializer.js";
import { createInstrument } from "../unit-test-helpers.js";

const rectOf = (x: number, y: number, width: number, height: number): DOMRect => {
    return {
        x, y, width, height,
        left: x, top: y, right: x + width, bottom: y + height,
        toJSON: () => {
            return {};
        },
    };
};

describe("SelectionView grid note overlays", { concurrent: false }, () => {
    let container: HTMLElement;
    let contentHost: HTMLElement;
    let overlayContainer: HTMLElement;
    let manager: SelectionManager | undefined;

    beforeEach(() => {
        vi.useFakeTimers();
        container = document.createElement("div");
        contentHost = document.createElement("div");
        contentHost.id = "trackViewerContentHost";
        overlayContainer = document.createElement("div");
        overlayContainer.id = "trackViewerDecorationOverlay";
        container.append(contentHost, overlayContainer);
        document.body.append(container);
    });

    afterEach(() => {
        manager?.dispose();
        manager = undefined;
        container.remove();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("draws every grid cell covered by a multi-cell note entry", () => {
        const model = new ScoreBookDataModel();
        model.startNewArrangement([createInstrument("0", 0, 0)]);
        const track = model.arrangement!.tracks[0];
        const measure = track.measures[0];
        const registry = new ScoreElementRegistry();
        const event = measure.events[0];

        for (let step = 1; step <= 3; step++) {
            const cell = document.createElement("div");
            cell.className = "note-viewer";
            contentHost.append(cell);
            vi.spyOn(cell, "getBoundingClientRect").mockReturnValue(rectOf(100 + ((step - 1) * 20), 10, 20, 30));
            registry.createRef({
                kind: ScoreElementKind.GridCell,
                bar: measure.number,
                trackId: track.id,
                step,
                start: { numerator: step, denominator: 16 },
                measure,
            }, event)(cell);
        }

        manager = new SelectionManager();
        manager.setEventContainer(container, registry);
        const entry: ISelectionEntry = {
            granularity: SelectionGranularity.Note,
            target: {
                granularity: SelectionGranularity.Note,
                measure,
                event,
                start: { numerator: 1, denominator: 16 },
                end: { numerator: 4, denominator: 16 },
            },
        };

        manager.replaceSelection([entry]);

        const overlays = [...overlayContainer.querySelectorAll<HTMLElement>(".selection-overlay")];
        expect(overlays).toHaveLength(1);
        expect(parseFloat(overlays[0].style.width)).toBeGreaterThanOrEqual(60);
    });
});
