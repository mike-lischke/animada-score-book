/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { cleanup, fireEvent, render, type RenderResult } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlayStopButton } from "../../src/components/ui/Arrangement/PlayStopButton.js";
import { PlayerPlayState, type ArrangementPlayer } from "../../src/player/ArrangementPlayer.js";

/** A player whose transport calls are recorded and whose state the test sets. */
interface IPlayerStub {
    player: ArrangementPlayer;
    play: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    setState: (state: PlayerPlayState) => void;
}

describe("PlayStopButton", { concurrent: false }, () => {
    let renderResult: RenderResult | null = null;
    let coveringElement: Element | null = null;

    const createPlayer = (state = PlayerPlayState.Stopped): IPlayerStub => {
        let currentState = state;

        const play = vi.fn(() => {
            return Promise.resolve();
        });
        const stop = vi.fn();

        const player = {
            get state(): PlayerPlayState {
                return currentState;
            },
            play,
            stop,
        } as unknown as ArrangementPlayer;

        return {
            player,
            play,
            stop,
            setState: (nextState: PlayerPlayState) => {
                currentState = nextState;
            },
        };
    };

    const renderButton = (player: ArrangementPlayer): HTMLButtonElement => {
        renderResult = render(<PlayStopButton id="playbackButton" arrangementPlayer={player} />);

        return renderResult.container.querySelector<HTMLButtonElement>("#playbackButton")!;
    };

    /**
     * Gives the button a size and lets the hit test find it at its center.
     *
     * @param button The rendered play button.
     */
    const makeVisible = (button: HTMLButtonElement): void => {
        vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
            x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 40, width: 100, height: 40,
            toJSON: () => {
                return {};
            },
        });

        document.elementFromPoint = () => {
            return coveringElement ?? button;
        };
    };

    beforeEach(() => {
        coveringElement = null;
        Object.defineProperty(document, "elementFromPoint", {
            configurable: true,
            writable: true,
            value: () => {
                return null;
            },
        });
    });

    afterEach(() => {
        renderResult?.unmount();
        cleanup();
        renderResult = null;
        coveringElement = null;
    });

    it("starts and stops playback with the space bar", () => {
        const { player, play, stop, setState } = createPlayer();
        const button = renderButton(player);
        makeVisible(button);

        const defaultAllowed = fireEvent.keyDown(window, { key: " " });

        expect(defaultAllowed).toBe(false);
        expect(play).toHaveBeenCalledOnce();

        setState(PlayerPlayState.Playing);
        fireEvent.keyDown(window, { key: " " });
        expect(stop).toHaveBeenCalledOnce();

        setState(PlayerPlayState.Counting);
        fireEvent.keyDown(window, { key: " " });
        expect(stop).toHaveBeenCalledTimes(2);
    });

    it("leaves the space bar to text fields and controls that handle it themselves", () => {
        const { player, play } = createPlayer();
        const button = renderButton(player);
        makeVisible(button);

        const input = document.createElement("input");
        document.body.appendChild(input);

        fireEvent.keyDown(input, { key: " " });
        fireEvent.keyDown(button, { key: " " });
        fireEvent.keyDown(window, { key: " ", repeat: true });
        fireEvent.keyDown(window, { key: " ", shiftKey: true });

        input.remove();

        expect(play).not.toHaveBeenCalled();
    });

    it("ignores the space bar while the play button is covered or has no size", () => {
        const { player, play } = createPlayer();
        const button = renderButton(player);
        makeVisible(button);

        coveringElement = document.createElement("div");
        fireEvent.keyDown(window, { key: " " });
        expect(play).not.toHaveBeenCalled();

        coveringElement = null;
        vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
            x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0,
            toJSON: () => {
                return {};
            },
        });
        fireEvent.keyDown(window, { key: " " });
        expect(play).not.toHaveBeenCalled();
    });
});
