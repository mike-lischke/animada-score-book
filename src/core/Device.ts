/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

const userAgentRegex = /mobile|tablet|android|ipad|iphone/i;

const isTouchDevice = navigator.maxTouchPoints > 0;
const isIPadDesktopMode = navigator.platform === "MacIntel" && isTouchDevice;
const isCoarsePointerDevice = typeof window.matchMedia === "function"
    && window.matchMedia("(any-pointer: coarse)").matches;
const isLikelyMobileSizedScreen = Math.min(window.screen.width, window.screen.height) <= 1024;

const isMobileDevice = userAgentRegex.test(navigator.userAgent)
    || isIPadDesktopMode
    || (isTouchDevice && isCoarsePointerDevice && isLikelyMobileSizedScreen);

/** Input types that leave the on-screen keyboard closed, because they take no text. */
const keyboardFreeInputTypes = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range",
    "reset", "submit"]);

/**
 * The device the app runs on. A phone or tablet answers the focus of a text field with its on-screen keyboard, which
 * covers half of the screen before the user asked to type anything. Dialogs, popups and auto-focused fields therefore
 * ask this class whether an element may take the focus without a tap.
 */
export class Device {
    /**
     * @returns Whether the app runs on a phone or a tablet.
     */
    public static get isMobile(): boolean {
        return isMobileDevice;
    }

    /**
     * @param element The element that is about to take the focus.
     *
     * @returns Whether the element may take the focus without the user tapping it. Only a phone restricts this, and
     *          only for elements that would raise its on-screen keyboard.
     */
    public static allowsAutomaticFocus(element: Element): boolean {
        return !Device.isMobile || !Device.wantsTextEntry(element);
    }

    private static wantsTextEntry(element: Element): boolean {
        if (element instanceof HTMLTextAreaElement) {
            return true;
        }

        return element instanceof HTMLInputElement && !element.readOnly && !keyboardFreeInputTypes.has(element.type);
    }
}
