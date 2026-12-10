/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { type ComponentChild, createRef } from "preact";

import { Button } from "../components/ui/framework/Button.js";
import { Container } from "../components/ui/framework/Container.js";
import { Dialog } from "../components/ui/framework/Dialog.js";
import { Label } from "../components/ui/framework/Label.js";
import { UIComponent, type ICommonUIProperties } from "../components/ui/framework/UIComponent.js";
import { ChildAlignment, Orientation } from "../components/ui/framework/ui-types.js";
import type { ISetListInfo } from "../core/DatabaseTypes.js";
import type { ISetListChangeResult, ScoreBookDataModel } from "../core/ScoreBookDataModel.js";
import { Messages } from "../i18n/Messages.js";
import type { PortableId } from "../supplement/PortableIds.js";

export interface ISetListNameDialogProperties extends ICommonUIProperties {
    dataModel: ScoreBookDataModel;

    open: boolean;

    /** The list whose name is asked for; absent while the form names a new one. */
    list?: ISetListInfo;

    /** Called when the user closes the form without naming anything. */
    onClose: () => void;

    /** Called with the id of the list that was created or renamed. */
    onDone: (id: PortableId) => void;
}

interface ISetListNameDialogState {
    name: string;

    /** What the backend answered to the last attempt. */
    message?: string;

    busy: boolean;
}

/**
 * The small popup that asks for a set list's name - for a new list behind the toolbar's add button, and for the list
 * the running-order editor is showing. An already named list starts with its current name in the field. Escape and a
 * press beside the popup close it without changing anything.
 */
export class SetListNameDialog extends UIComponent<ISetListNameDialogProperties, ISetListNameDialogState> {
    private readonly dialogRef = createRef<Dialog | null>();

    public constructor(props: ISetListNameDialogProperties) {
        super(props);

        this.state = { name: "", busy: false };
    }

    public override componentDidMount(): void {
        if (this.props.open) {
            this.openForm();
        }
    }

    public override componentDidUpdate(previousProperties: ISetListNameDialogProperties): void {
        const { open } = this.props;

        if (open === previousProperties.open) {
            return;
        }

        if (open) {
            this.openForm();
        } else {
            this.dialogRef.current?.close(true);
        }
    }

    public render(): ComponentChild {
        const { list } = this.props;
        const { name, message, busy } = this.state;

        let note: ComponentChild = undefined;
        if (message !== undefined) {
            note = (
                <Label id="setListCreateMessage" className="set-list-create-message" caption={message} wrap={true} />
            );
        }

        const namingKey = list === undefined ? "setLists.createNaming" : "setLists.renameNaming";
        const canSubmit = !busy && name.trim().length > 0;

        return (
            <Dialog
                id="setListCreateDialog"
                ref={this.dialogRef}
                className="set-list-create-dialog"
                ariaLabel={list === undefined
                    ? Messages.text("setLists.addTitle")
                    : Messages.text("setLists.renameTitle")}
                closeOnBackdropClick={true}
                onClose={this.handleDialogClose}
            >
                <Container className="set-list-create-form" orientation={Orientation.TopDown}>
                    <Label caption={Messages.text(namingKey)} />
                    <input
                        id="setListCreateName"
                        className="set-list-create-name"
                        type="text"
                        aria-label={Messages.text("setLists.nameLabel")}
                        value={name}
                        onInput={this.handleNameInput}
                        onKeyDown={this.handleNameKeyDown}
                    />
                    {note}
                    <Container className="set-list-create-actions" orientation={Orientation.LeftToRight}
                        mainAlignment={ChildAlignment.End}>
                        <Button id="setListCreateConfirm" isDefault={true} disabled={!canSubmit}
                            onClick={this.handleConfirmClick}>
                            <span>{list === undefined
                                ? Messages.text("action.create")
                                : Messages.text("action.rename")}</span>
                        </Button>
                    </Container>
                </Container>
            </Dialog>
        );
    }

    private openForm(): void {
        this.setState({ name: this.props.list?.name ?? "", busy: false });
        this.dialogRef.current?.open();
    }

    private handleNameInput = (event: Event): void => {
        this.setState({ name: (event.currentTarget as HTMLInputElement).value, message: undefined });
    };

    /**
     * @param event The key press in the name field. Enter submits the form, so it needs no second click.
     */
    private handleNameKeyDown = (event: KeyboardEvent): void => {
        if (event.key === "Enter") {
            event.preventDefault();
            void this.submitName();
        }
    };

    private handleConfirmClick = (): void => {
        void this.submitName();
    };

    /**
     * Creates the list or renames the one the form is open for. A rename keeps the list where it is, so the collection
     * only has to follow the name.
     */
    private async submitName(): Promise<void> {
        const { dataModel, list, onDone } = this.props;
        const { name } = this.state;
        const trimmed = name.trim();

        if (trimmed.length === 0) {
            return;
        }

        this.setState({ busy: true });

        let result: ISetListChangeResult;
        let id: PortableId | undefined;

        if (list === undefined) {
            const creation = await dataModel.createSetList(trimmed);
            result = creation;
            id = creation.id;
        } else {
            result = await dataModel.renameSetList(list.id, list.revision, trimmed);
            id = list.id;
        }

        this.setState({ busy: false });

        if (!result.success || id === undefined) {
            this.setState({
                message: result.error ?? Messages.text(list === undefined
                    ? "setLists.createFailed"
                    : "setLists.renameFailed"),
            });

            return;
        }

        onDone(id);
    }

    /**
     * Runs when the form closed itself, which Escape and a press beside it do. A close the collection asked for is
     * already known there, so only a self-close is reported.
     */
    private handleDialogClose = (): void => {
        if (this.props.open) {
            this.props.onClose();
        }
    };
}
