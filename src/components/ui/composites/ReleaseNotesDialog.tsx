/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { createRef, type ComponentChild } from "preact";

import releaseNotes from "../../../../release-notes.md?raw";
import { Messages } from "../../../i18n/Messages.js";
import { Button } from "../framework/Button.js";
import { Container } from "../framework/Container.js";
import { Dialog } from "../framework/Dialog.js";
import { ChildAlignment, Orientation } from "../framework/ui-types.js";
import { SegmentedSwitch, type ISegmentOption } from "../framework/SegmentedSwitch.js";
import { UIComponent, type ICommonUIProperties } from "../framework/UIComponent.js";
import { LicensesAndCredits } from "./LicensesAndCredits.js";

enum DialogPage {
    ReleaseNotes,
    Licenses,
}

interface IReleaseNotesDialogState {
    page: DialogPage;
}

export class ReleaseNotesDialog extends UIComponent<ICommonUIProperties, IReleaseNotesDialogState> {
    public override state: IReleaseNotesDialogState = { page: DialogPage.ReleaseNotes };

    private dialogRef = createRef<Dialog | null>();

    public open(): void {
        this.setState({ page: DialogPage.ReleaseNotes });
        this.dialogRef.current?.open();
    }

    public render(): ComponentChild {
        const { page } = this.state;
        const releaseNotesLabel = Messages.text("footer.releaseNotes");
        const licensesLabel = Messages.text("footer.licensesAndCredits");
        const options: Array<ISegmentOption<DialogPage>> = [
            { value: DialogPage.ReleaseNotes, label: releaseNotesLabel, title: releaseNotesLabel },
            { value: DialogPage.Licenses, label: licensesLabel, title: licensesLabel },
        ];
        const caption = page === DialogPage.ReleaseNotes ? releaseNotesLabel : licensesLabel;
        const body = page === DialogPage.ReleaseNotes ? this.renderReleaseNotes() : <LicensesAndCredits />;
        const actions = [<Button value="close" caption={Messages.text("action.close")} />];

        return (
            <Dialog id="releaseNotesDialog" ref={this.dialogRef} caption={caption} actions={actions}>
                <Container className="release-notes-pages" orientation={Orientation.TopDown}
                    crossAlignment={ChildAlignment.Stretch}>
                    <SegmentedSwitch options={options} value={page} onChange={this.selectPage} />
                    <Container key={page} className="releaseNotesBody" orientation={Orientation.TopDown}>
                        {body}
                    </Container>
                </Container>
            </Dialog>
        );
    }

    /**
     * Joins the markdown's hard-wrapped lines back into logical lines the dialog can style.
     *
     * @param markdown The raw markdown text.
     *
     * @returns The lines to render.
     */
    private static toTextLines(markdown: string): string[] {
        const lines: string[] = [];

        for (const rawLine of markdown.split("\n")) {
            const line = rawLine.trimEnd();
            const continuesPrevious = lines.length > 0 && lines[lines.length - 1].length > 0
                && rawLine.startsWith(" ") && rawLine.trim().length > 0;

            if (continuesPrevious) {
                lines[lines.length - 1] += ` ${line.trim()}`;
            } else {
                lines.push(line);
            }
        }

        // Drop the inline emphasis markers the plain-text rendering does not interpret.
        return lines.map((line) => {
            return line.replaceAll("**", "").replaceAll("`", "");
        });
    }

    private renderReleaseNotes(): ComponentChild {
        const lines = ReleaseNotesDialog.toTextLines(releaseNotes);

        return lines.map((line, index) => {
            const key = `releaseNote${index}`;
            if (line.startsWith("## ")) {
                return <h2 key={key} className="releaseNotesHeading">{line.substring(3)}</h2>;
            }

            if (line.startsWith("# ")) {
                return <h1 key={key} className="releaseNotesTitle">{line.substring(2)}</h1>;
            }

            if (line.startsWith("- ")) {
                return <p key={key} className="releaseNotesItem">{line.substring(2)}</p>;
            }

            if (line.length === 0) {
                return <div key={key} className="releaseNotesSpacer" />;
            }

            return <p key={key} className="releaseNotesParagraph">{line}</p>;
        });
    }

    private selectPage = (page: DialogPage): void => {
        this.setState({ page });
    };
}
