/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { ComponentChild, createRef } from "preact";

import { Container } from "../framework/Container.js";
import { Dialog } from "../framework/Dialog.js";
import { Icon } from "../framework/Icon.js";
import { Label } from "../framework/Label.js";
import { ProgressIndicator } from "../framework/ProgressIndicator.js";
import { UIIcon } from "../framework/UIIcon.js";
import { ChildAlignment, Orientation } from "../framework/ui-types.js";
import { UIComponent, type ICommonUIProperties } from "../framework/UIComponent.js";

/**
 * Content descriptor for a single status phase.
 */
export interface IStatusContent {
    /** Icon to show next to the title. */
    icon: UIIcon;

    /** Bold title line. */
    title: string;

    /** Primary message text (wrapped). */
    message: string;

    /** Optional secondary detail (smaller, muted colour). */
    detail?: string;

    /** Whether to show a spinner below the text. */
    showSpinner?: boolean;
}

interface IStatusDialogProperties extends ICommonUIProperties {
    /** Called when the dialog is dismissed. */
    onClose?: () => void;

    /**
     * Whether Escape closes the dialog. Defaults to false, so a status the app has to report stays until the app
     * itself dismisses it.
     */
    closeOnEscape?: boolean;

    /** The id attribute for the underlying dialog element. Defaults to "statusDialog". */
    dialogId?: string;
}

interface IStatusDialogState {
    content: IStatusContent;
}

/**
 * A modal dialog for status-only information (no user input).
 *
 * ## Usage
 *
 * ```
 * dialog.show({ icon: UIIcon.Error, title: "Error", message: "Something went wrong." });
 * dialog.update({ message: "Retrying…", showSpinner: true });
 * dialog.dismiss();
 * ```
 */
export class StatusDialog extends UIComponent<IStatusDialogProperties, IStatusDialogState> {
    private dialogRef = createRef<Dialog | null>();

    public constructor(props: IStatusDialogProperties) {
        super(props);

        this.state = { content: { icon: UIIcon.Info, title: "", message: "" } };
    }

    /**
     * Opens the dialog with the given content.
     *
     * @param content The initial content to display.
     */
    public show(content: IStatusContent): void {
        this.setState({ content }, () => {
            return this.dialogRef.current?.open();
        });
    }

    /**
     * Updates the content while the dialog is open.
     *
     * @param partial Fields to update. Omitted fields keep their current values.
     */
    public update(partial: Partial<IStatusContent>): void {
        this.setState((previous) => {
            return { content: { ...previous.content, ...partial } };
        });
    }

    /**
     * Closes the dialog programmatically.
     */
    public dismiss(): void {
        this.dialogRef.current?.close(false);
    }

    public render(): ComponentChild {
        const { dialogId, closeOnEscape } = this.props;
        const { icon, title, message, detail, showSpinner } = this.state.content;

        let detailLabel: ComponentChild = undefined;
        if (detail !== undefined) {
            detailLabel = <Label caption={detail} wrap />;
        }

        let spinner: ComponentChild = undefined;
        if (showSpinner) {
            spinner = <ProgressIndicator />;
        }

        return (
            <Dialog
                id={dialogId ?? "statusDialog"}
                ref={this.dialogRef}
                caption={title}
                icon={<Icon src={icon} />}
                canClose={() => {
                    return closeOnEscape ?? false;
                }}
                onClose={this.handleClose}
            >
                <Container
                    orientation={Orientation.TopDown}
                    crossAlignment={ChildAlignment.Stretch}
                    style={{ gap: "12px" }}
                >
                    <Label caption={message} wrap />
                    {detailLabel}
                    {spinner}
                </Container>
            </Dialog>
        );
    }

    private handleClose = (): void => {
        const { onClose } = this.props;

        onClose?.();
    };
}
