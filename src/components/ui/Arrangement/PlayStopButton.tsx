/*
* Copyright (c) Mike Lischke. All rights reserved.
* Licensed under the MIT License. See License.txt in the project root for license information.
*/

import { createRef, type ComponentChild } from "preact";

import { PlayerPlayState, type ArrangementPlayer } from "../../../player/ArrangementPlayer.js";
import { Messages } from "../../../i18n/Messages.js";
import { Button } from "../framework/Button.js";
import { Icon } from "../framework/Icon.js";
import { UIIcon } from "../framework/UIIcon.js";
import { UIComponent, type ICommonUIProperties } from "../framework/UIComponent.js";
import { requisitions } from "../../../supplement/Requisitions.js";

export interface IPlayStopButtonProperties extends ICommonUIProperties {
    arrangementPlayer: ArrangementPlayer;
}

export class PlayStopButton extends UIComponent<IPlayStopButtonProperties> {
    private buttonRef = createRef<HTMLButtonElement | null>();

    public override componentDidMount(): void {
        requisitions.register("playerStateChanged", this.handlePlayerStateChanged);
        window.addEventListener("keydown", this.handleSpaceKey);
    }

    public override componentWillUnmount(): void {
        window.removeEventListener("keydown", this.handleSpaceKey);
        requisitions.unregister("playerStateChanged", this.handlePlayerStateChanged);
    }

    public override render(): ComponentChild {
        const { id, arrangementPlayer } = this.props;

        const isPlaying = arrangementPlayer.state === PlayerPlayState.Playing
            || arrangementPlayer.state === PlayerPlayState.Counting;

        const className = this.generateFinalClassName([
            "play-stop-button",
            this.classFromProperty(isPlaying, "is-playing"),
        ]);

        const playText = Messages.text("play.play");
        const stopText = Messages.text("play.stop");

        const icon = <Icon src={isPlaying ? UIIcon.Stop : UIIcon.Play} />;
        const label = <span className="play-stop-label" data-play={playText} data-stop={stopText}>
            <span className="play-stop-label-text">{isPlaying ? stopText : playText}</span>
        </span>;

        return (
            <Button
                id={id}
                innerRef={this.buttonRef}
                className={className}
                aria-pressed={isPlaying}
                title={isPlaying ? Messages.text("play.stopTitle") : Messages.text("play.playTitle")}
                onClick={this.handleClick}
            >
                {icon}
                {label}
            </Button>
        );
    }

    /**
     * @param target The event target of the key press.
     *
     * @returns True when the target is a text field, a button, or another control that handles Space itself.
     */
    private static usesSpaceKey(target: EventTarget | null): boolean {
        if (!(target instanceof HTMLElement)) {
            return false;
        }

        return target.isContentEditable
            || target.closest("input, textarea, select, button, a, summary, [contenteditable='true'], [popover], "
                + "[role='button'], [role='combobox'], [role='checkbox'], [role='radio'], [role='slider'], "
                + "[role='switch'], [role='tab']") !== null;
    }

    private handleClick = (): void => {
        void requisitions.execute("selectionEditPopupCloseRequested", undefined);
        this.togglePlayback();
    };

    /**
     * Space starts and stops playback while the Play button is on screen and no other control claims the key.
     *
     * @param event The keydown event.
     */
    private handleSpaceKey = (event: KeyboardEvent): void => {
        if (event.key !== " " || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
            return;
        }

        if (!this.isButtonVisible() || PlayStopButton.usesSpaceKey(event.target)) {
            return;
        }

        event.preventDefault();
        this.togglePlayback();
    };

    private togglePlayback(): void {
        const { arrangementPlayer } = this.props;

        if (arrangementPlayer.state === PlayerPlayState.Stopped) {
            void arrangementPlayer.play();
        } else {
            arrangementPlayer.stop();
        }
    }

    /**
     * @returns True when the button is laid out and not covered by a dialog or another overlay.
     */
    private isButtonVisible(): boolean {
        const button = this.buttonRef.current;
        if (!button?.isConnected) {
            return false;
        }

        const rect = button.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) {
            return false;
        }

        const hit = document.elementFromPoint(rect.left + (rect.width / 2), rect.top + (rect.height / 2));

        return hit !== null && (hit === button || button.contains(hit));
    }

    private handlePlayerStateChanged = (): Promise<boolean> => {
        this.forceUpdate();

        return Promise.resolve(true);
    };

}
