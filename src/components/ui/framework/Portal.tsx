/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { ComponentChild, render } from "preact";

import { Device } from "../../../core/Device.js";
import { escapeStack } from "../../../supplement/EscapeStack.js";
import { Stack } from "../../../supplement/Stack.js";
import { UIComponent, type ICommonUIProperties } from "./UIComponent.js";

/** Options that can change on every open call. */
export interface IPortalOptions {
    /** Translucency of the background element (0..1, default: 0.5). */
    backgroundOpacity?: number;

    /** If true, close the portal when Escape is pressed (default: true). */
    closeOnEscape?: boolean;

    /** If true, close the portal when clicking the background area (default: false). */
    closeOnPortalClick?: boolean;

    /**
     * Asked before Escape or a click on the background closes the portal. Returning false keeps it open, which lets
     * the owner refuse a close it would lose work by - a dialog with unsaved changes among them.
     */
    canClose?: () => boolean;

    /**
     * When true, mouse events are blocked from reaching elements behind the portal
     * (default: true).
     */
    blockMouseEvents?: boolean;

    /** Moves the focus into the portal, keeps Tab there and gives the focus back when it closes (default: true). */
    trapFocus?: boolean;
}

/** The elements a Tab press can reach inside a portal, in DOM order. */
const focusableSelector = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled]):not([type='hidden'])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
].join(", ");

export enum PortalCloseReason {
    Escape,
    OutsideClick,
    Replaced,
    Programmatic,

    /** Another layer took over the screen, so the portal had to make room. */
    Superseded,
}

export interface IPortalProperties extends ICommonUIProperties {
    /**
     * The element that hosts the portal. Defaults to document.body.
     */
    container?: HTMLElement;

    onOpen?: (props: IPortalProperties) => void;
    onClose?: (cancelled: boolean, props: IPortalProperties, reason: PortalCloseReason) => void;

    /** Called when Enter is pressed while this is the topmost portal. */
    onEnter?: (event: KeyboardEvent) => void;
}

interface IPortalState {
    open: boolean;
    options: IPortalOptions;
}

/**
 * Renders children into a managed DOM node appended to an arbitrary parent
 * (default: `document.body`), ensuring correct stacking order.
 *
 * A static stack tracks all open portals. Only the topmost portal responds
 * to Enter, and Escape is handled by the global escape stack. Each new portal
 * receives an incrementally higher z-index.
 */
export class Portal extends UIComponent<IPortalProperties, IPortalState> {

    /** Stack of all currently open portals, for stacking and Enter handling. */
    private static portalStack = new Stack<Portal>();

    private host?: HTMLDivElement;

    /** The element that had the focus before the portal opened, which gets it back when the portal closes. */
    private previouslyFocused?: HTMLElement;

    public constructor(props: IPortalProperties) {
        super(props);

        this.state = {
            open: false,
            options: {},
        };
    }

    /**
     * Closes every open portal, e.g. when the sidebar takes over the screen. A portal that cannot be
     * closed by Escape is left alone, since it is meant to block the app.
     */
    public static closeAll(): void {
        // A copy, because closing removes the portals from the stack.
        for (const portal of [...Portal.portalStack]) {
            if (portal.state.options.closeOnEscape) {
                portal.close(true, PortalCloseReason.Superseded);
            }
        }
    }

    public override componentDidUpdate(): void {
        const { id, children, container = document.body } = this.props;
        const { open, options } = this.state;

        if (open) {
            let hostCreated = false;
            if (!this.host) {
                const blockMouseEvents = options.blockMouseEvents ?? true;
                const className = this.generateFinalClassName([
                    "portal",
                    this.classFromProperty(blockMouseEvents, ["ignoreMouse", ""]),
                ]);

                this.host = document.createElement("div");
                if (id) {
                    this.host.id = id;
                }

                // The host itself is a focus target, so a portal without a focusable element still takes the focus.
                this.host.tabIndex = -1;
                this.host.className = className;
                this.host.style.setProperty(
                    "--background-opacity", String(options.backgroundOpacity ?? 0.5),
                );

                this.host.addEventListener("mousedown", this.handlePortalMouseDown);
                this.host.addEventListener("keydown", this.handleHostKeyDown);
                container.appendChild(this.host);

                hostCreated = true;
            }

            render(children, this.host);

            // Only a new host takes the focus; a later render of the same portal must not pull it away again.
            if (hostCreated && (options.trapFocus ?? true)) {
                this.focusFirstElement();
            }
        } else {
            this.host?.remove();
            this.host = undefined;
        }
    }

    public override componentWillUnmount(): void {
        this.host?.remove();
        this.host = undefined;

        const index = Portal.portalStack.findIndex((portal) => {
            return portal === this;
        });
        if (index >= 0) {
            Portal.portalStack.splice(index, 1);
        }

        escapeStack.remove(this.handleEscape);
    }

    public render(): ComponentChild {
        return null;
    }

    public get isOpen(): boolean {
        const { open } = this.state;

        return open;
    }

    public open(options?: IPortalOptions): void {
        const { open } = this.state;

        if (!open) {
            const activeOptions: IPortalOptions = {
                closeOnEscape: true,
                closeOnPortalClick: false,
                blockMouseEvents: true,
                trapFocus: true,
                ...options,
            };

            // Only a layer that takes the focus gives it back. A layer without the trap leaves the focus where it
            // is, so closing it must not pull the focus back from wherever the user moved it meanwhile.
            const activeElement = document.activeElement;
            this.previouslyFocused = activeOptions.trapFocus && activeElement instanceof HTMLElement
                ? activeElement
                : undefined;

            this.setState({ open: true, options: activeOptions }, () => {
                Portal.portalStack.push(this);
                escapeStack.push(this.handleEscape);

                const { onOpen } = this.props;
                onOpen?.(this.props);
            });
        }
    }

    public close(cancelled: boolean, reason = PortalCloseReason.Programmatic): void {
        const { open } = this.state;

        if (open) {
            const { onClose } = this.props;

            onClose?.(cancelled, this.props, reason);

            // The focus goes back before the host disappears: by the time a close handler unmounts this portal,
            // a later callback would never run.
            this.restoreFocus();
            this.setState({ open: false, options: {} });
            const index = Portal.portalStack.findIndex((portal) => {
                return portal === this;
            });

            if (index > -1) {
                Portal.portalStack.splice(index, 1);
            }

            escapeStack.remove(this.handleEscape);
        }
    }

    /**
     * Handles mousedown on the portal background. Closes the portal
     * if `closeOnPortalClick` is enabled and the click target
     * is the background itself (not a child element).
     *
     * @param event The mouse event.
     */
    private handlePortalMouseDown = (event: MouseEvent): void => {
        const { open, options } = this.state;

        if (open && options.closeOnPortalClick && event.target === this.host && this.mayClose()) {
            this.close(true, PortalCloseReason.OutsideClick);
        }
    };

    private handleEscape = (): void => {
        const { open, options } = this.state;

        if (open && options.closeOnEscape && this.mayClose()) {
            this.close(true, PortalCloseReason.Escape);
        }
    };

    /**
     * @returns Whether the owner allows the portal to close itself, which it may refuse while it holds work that is
     * not stored yet.
     */
    private mayClose(): boolean {
        const { canClose } = this.state.options;

        return canClose === undefined || canClose();
    }

    /**
     * Keeps Tab inside the portal: from the last element it wraps to the first and back.
     *
     * @param event The keydown event of an element inside the portal.
     */
    private handleHostKeyDown = (event: KeyboardEvent): void => {
        const { open, options } = this.state;

        if (!open || event.key !== "Tab" || !(options.trapFocus ?? true)) {
            return;
        }

        const elements = this.focusableElements();
        const first = elements[0];
        const last = elements[elements.length - 1];

        if (elements.length === 0) {
            // Nothing can take the focus, so Tab must not leave the portal either.
            event.preventDefault();

            return;
        }

        const active = document.activeElement;

        // The layer itself can hold the focus, which is where it starts. Any focus that no Tab press can reach is a
        // boundary, so both directions have to wrap from there.
        const atBoundary = active === null || !elements.includes(active as HTMLElement);

        if (event.shiftKey) {
            if (atBoundary || active === first) {
                event.preventDefault();
                last.focus();
            }
        } else if (atBoundary || active === last) {
            event.preventDefault();
            first.focus();
        }
    };

    /**
     * @returns The elements inside the portal that a Tab press can reach.
     */
    private focusableElements(): HTMLElement[] {
        if (!this.host) {
            return [];
        }

        return Array.from(this.host.querySelectorAll<HTMLElement>(focusableSelector));
    }

    private focusFirstElement(): void {
        const elements = this.focusableElements();

        // A phone would raise its on-screen keyboard for a field, so the first element that may take the focus
        // without a tap is used; on a desktop that is always the first focusable element.
        const target = elements.find((element) => {
            return Device.allowsAutomaticFocus(element);
        }) ?? this.host;

        target?.focus();
    }

    private restoreFocus(): void {
        const target = this.previouslyFocused;
        this.previouslyFocused = undefined;

        if (target?.isConnected) {
            target.focus();
        }
    }

    static {
        // A single keydown handler for all portals. Enter is forwarded to the topmost portal's onEnter
        // callback (e.g. the dialog's default action). Escape runs through the escape stack, so that a
        // single press never closes more than one layer.
        document.body.addEventListener("keydown", (e: KeyboardEvent): void => {
            if (e.key !== "Enter" || Portal.portalStack.length === 0) {
                return;
            }

            Portal.portalStack.top?.props.onEnter?.(e);
        });
    }
}
