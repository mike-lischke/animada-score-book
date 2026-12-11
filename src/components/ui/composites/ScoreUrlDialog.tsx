/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { ComponentChild, createRef } from "preact";

import { Messages } from "../../../i18n/Messages.js";
import { Semaphore } from "../../../supplement/Semaphore.js";
import { Button } from "../framework/Button.js";
import { Container } from "../framework/Container.js";
import { Dialog, DialogResponseClosure } from "../framework/Dialog.js";
import { Icon } from "../framework/Icon.js";
import { Input, type IInputProperties } from "../framework/Input.js";
import { Label } from "../framework/Label.js";
import { ChildAlignment, Orientation } from "../framework/ui-types.js";
import { UIComponent } from "../framework/UIComponent.js";
import { UIIcon } from "../framework/UIIcon.js";

/** Options for {@link ScoreUrlDialog.show}. */
export interface IScoreUrlDialogOptions {
    /** The id of the dialog element, e.g. `importScoreDialog`. */
    id: string;

    /** The caption of the dialog header. */
    caption: string;

    /** The icon of the dialog header. */
    icon: UIIcon;

    /** An example link shown while the field is empty. */
    placeholder?: string;

    /** The link the field starts with, e.g. one read from the clipboard. */
    value?: string;
}

export interface IScoreUrlResult {
    closure: DialogResponseClosure;

    /** The trimmed link the user entered, empty when the field was left empty. */
    url: string;
}

interface IScoreUrlDialogState {
    id: string;
    caption: string;
    icon: UIIcon;
    placeholder: string;
    url: string;
}

/**
 * Asks for a score link. Both imports the app offers start here: a BananaDrum song that replaces a demo score and a
 * link that becomes a new score in the collection. Accepting hands the trimmed link back, Escape and Cancel answer
 * with {@link DialogResponseClosure.Cancel}.
 */
export class ScoreUrlDialog extends UIComponent<{}, IScoreUrlDialogState> {
    private dialogRef = createRef<Dialog | null>();
    private signal?: Semaphore<IScoreUrlResult>;

    public constructor(props: {}) {
        super(props);

        this.state = {
            id: "",
            caption: "",
            icon: UIIcon.Undefined,
            placeholder: "",
            url: "",
        };
    }

    public async show(options: IScoreUrlDialogOptions): Promise<IScoreUrlResult> {
        this.signal = new Semaphore<IScoreUrlResult>();
        this.setState({
            id: options.id,
            caption: options.caption,
            icon: options.icon,
            placeholder: options.placeholder ?? "",
            url: options.value ?? "",
        }, () => {
            return this.dialogRef.current?.open();
        });

        const result = await this.signal.wait();
        this.signal = undefined;

        return result;
    }

    public render(): ComponentChild {
        const { id, caption, icon, placeholder, url } = this.state;

        return (
            <Dialog
                id={id}
                ref={this.dialogRef}
                caption={caption}
                icon={<Icon src={icon} />}
                actions={[
                    <Button
                        id="accept"
                        key="accept"
                        caption={Messages.text("action.ok")}
                        isDefault
                        onClick={this.handleButtonClick}
                    />,
                    <Button
                        id="cancel"
                        key="cancel"
                        caption={Messages.text("action.cancel")}
                        onClick={this.handleButtonClick}
                    />,
                ]}
                onClose={this.handleClose}
            >
                <Container
                    orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}
                    style={{ gap: "8px" }}
                >
                    <Label caption={Messages.text("scoreUrl.label")} style={{ minWidth: "120px" }} />
                    <Input
                        id="scoreUrl"
                        value={url}
                        autoFocus
                        placeholder={placeholder}
                        style={{ flex: 1 }}
                        onChange={this.handleUrlChange}
                        onConfirm={this.handleConfirm}
                    />
                </Container>
            </Dialog>
        );
    }

    private handleUrlChange = (e: InputEvent, props: IInputProperties): void => {
        this.setState({ url: props.value ?? "" });
    };

    private handleConfirm = (): void => {
        this.dialogRef.current?.close(false);
    };

    private handleButtonClick = (e: MouseEvent | KeyboardEvent): void => {
        const target = e.currentTarget as HTMLElement;
        const isAccept = target.id === "accept";

        this.dialogRef.current?.close(!isAccept);
    };

    private handleClose = (returnValue: string): void => {
        const { url } = this.state;

        if (returnValue !== "accept") {
            this.signal?.notify({ closure: DialogResponseClosure.Cancel, url: "" });

            return;
        }

        this.signal?.notify({ closure: DialogResponseClosure.Accept, url: url.trim() });
    };
}
