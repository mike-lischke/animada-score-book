/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { ComponentChild, createRef } from "preact";

import { Device } from "../../../core/Device.js";
import { Container } from "./Container.js";
import { Label } from "./Label.js";
import { Portal, type IPortalOptions } from "./Portal.js";
import { UIComponent, type ICommonUIProperties } from "./UIComponent.js";
import { ChildAlignment, Orientation } from "./ui-types.js";

/** What decision made the user to close a dialog. */
export enum DialogResponseClosure {
    Accept,
    Decline,
    Alternative,

    /** Set when no decision was made. */
    Cancel,
}

/** A set of values that describe a single modal dialog request. */
export interface IDialogRequest extends Record<string, unknown> {
    /** An id to identify the invocation. */
    id: string;

    /** Optionally used to set a customized dialog title (where supported). */
    title?: string;

    /** A list of strings to be rendered before the actual prompt, each in an own paragraph. */
    description?: string[];

    /** Values to configure how the dialog looks like (available options in drop downs etc.). */
    parameters?: Record<string, unknown>;

    /** Values to pre-fill certain elements or additional data for captions, payload etc. */
    values?: Record<string, unknown>;

    /** Additional data which is passed along with the dialog request. */
    data?: Record<string, unknown>;
}

export interface IDialogResponse {
    id: string;
    closure: DialogResponseClosure;

    data: Record<string, unknown>;
}

interface IDialogProperties extends ICommonUIProperties {
    /** The title text of the standard header; together with {@link icon} it forms the fixed header. */
    caption?: string;

    /** The icon the standard header shows in its mark beside the caption. */
    icon?: ComponentChild;

    /**
     * A fully custom title line, for headers that carry more than an icon and a caption, e.g. a subtitle, a close
     * button or actions. Takes precedence over {@link caption}.
     */
    header?: ComponentChild;

    actions?: ComponentChild[];

    /** Names the dialog for assistive technology when the caption alone does not describe it. */
    ariaLabel?: string;

    /** When true, clicking the backdrop closes the dialog (default: false). ESC always closes. */
    closeOnBackdropClick?: boolean;

    /**
     * Asked before Escape or a click beside the dialog closes it. Returning false keeps it open, so an owner can
     * refuse the close while something would be lost by it.
     */
    canClose?: () => boolean;

    /** Called when the dialog is closed. */
    onClose?: (returnValue: string) => void;
}

/**
 * A modal dialog built on {@link Portal}. Renders centered with a
 * semi-transparent backdrop. Escape and click-outside-to-close are
 * handled by the underlying Portal.
 */
export class Dialog extends UIComponent<IDialogProperties> {
    private portalRef = createRef<Portal | null>();
    private dialogRef = createRef<HTMLDivElement | null>();

    /** When set, suppresses the default onClose mapping in handlePortalClose. */
    private customReturnValue?: string;

    public render(): ComponentChild {
        const { id, children, actions, ariaLabel, caption } = this.props;

        const className = this.generateFinalClassName(["dialog"]);
        const header = this.renderHeader();

        return (
            <Portal
                ref={this.portalRef}
                onOpen={this.handlePortalOpen}
                onClose={this.handlePortalClose}
                onEnter={this.handleEnter}
            >
                <div
                    id={id}
                    ref={this.dialogRef}
                    class={className}
                    role="dialog"
                    aria-modal="true"
                    aria-label={ariaLabel ?? caption}
                    tabIndex={-1}
                    onClick={(e: Event) => {
                        e.stopPropagation();
                    }}
                >
                    {header}
                    <div class="dialog-content">
                        {children}
                    </div>
                    {actions && actions.length > 0 && (
                        <div class="dialog-actions" onClick={this.handleActionClick}>
                            {actions}
                        </div>
                    )}
                </div>
            </Portal>
        );
    }

    public open(): void {
        const { closeOnBackdropClick } = this.props;
        const options: IPortalOptions = {
            backgroundOpacity: 0.5,
            closeOnEscape: true,
            closeOnPortalClick: closeOnBackdropClick ?? false,
            canClose: () => {
                return this.props.canClose?.() ?? true;
            },
        };

        this.portalRef.current?.open(options);
    }

    public close(cancelled: boolean): void {
        this.portalRef.current?.close(cancelled);
    }

    /**
     * @returns The fixed title band of the dialog: a custom header when the caller brings one, or the standard header
     * with the mark, the caption and the trailing header actions.
     */
    private renderHeader(): ComponentChild {
        const { header, caption, icon } = this.props;

        if (header !== undefined) {
            return <div class="dialog-caption">{header}</div>;
        }

        if (caption === undefined) {
            return undefined;
        }

        let mark: ComponentChild = undefined;
        if (icon !== undefined) {
            mark = (
                <Container className="dialog-mark" orientation={Orientation.LeftToRight}
                    mainAlignment={ChildAlignment.Center} crossAlignment={ChildAlignment.Center}>
                    {icon}
                </Container>
            );
        }

        return (
            <div class="dialog-caption">
                <Container className="dialog-header" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    {mark}
                    <Container className="dialog-header-text" orientation={Orientation.TopDown}>
                        <Label className="dialog-title" caption={caption} />
                    </Container>
                </Container>
            </div>
        );
    }

    /**
     * Takes the focus for the dialog itself instead of for its first button. A dialog is not a menu: its first control
     * is often a close button, and the ring that a scripted focus puts around a button reads as if the keyboard were
     * in charge to a reader who just clicked. A field the dialog is about still takes the focus, so typing can start
     * right away; the buttons keep their rings once Tab reaches them. On a phone the field waits for a tap instead,
     * because the device would raise its on-screen keyboard over the content the dialog just showed.
     */
    private handlePortalOpen = (): void => {
        const dialog = this.dialogRef.current;
        if (dialog === null) {
            return;
        }

        const field = dialog.querySelector<HTMLElement>(
            "input:not([type='hidden']):not([disabled]), select:not([disabled]), textarea:not([disabled])",
        );

        const target = field !== null && Device.allowsAutomaticFocus(field) ? field : dialog;
        target.focus();
    };

    private handlePortalClose = (cancelled: boolean): void => {
        const { onClose } = this.props;

        if (this.customReturnValue) {
            onClose?.(this.customReturnValue);
            this.customReturnValue = undefined;
        } else {
            onClose?.(cancelled ? "cancel" : "accept");
        }
    };

    private handleActionClick = (e: MouseEvent): void => {
        const target = e.target as HTMLElement;
        const button = target.closest("button");

        if (!button) {
            return;
        }

        // Only handle default buttons (type=submit or no type).
        if (button.type === "button") {
            return;
        }

        if (button.value) {
            this.customReturnValue = button.value;
            this.portalRef.current?.close(button.value !== "accept");
        }
    };

    private handleEnter = (e: KeyboardEvent): void => {
        const target = e.target as HTMLElement | null;

        // Keep native Enter handling for focused inputs and buttons.
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
            || target instanceof HTMLSelectElement || target instanceof HTMLButtonElement) {
            return;
        }

        const defaultButton = this.dialogRef.current
            ?.querySelector<HTMLButtonElement>("button.du-btn-primary");

        defaultButton?.click();
    };
}
