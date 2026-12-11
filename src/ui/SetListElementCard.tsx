/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { ComponentChild } from "preact";

import { Badge } from "../components/ui/framework/Badge.js";
import { Container } from "../components/ui/framework/Container.js";
import { Icon } from "../components/ui/framework/Icon.js";
import { UIComponent, type ICommonUIProperties } from "../components/ui/framework/UIComponent.js";
import { ChildAlignment, Orientation } from "../components/ui/framework/ui-types.js";
import type { ISetListElement } from "../core/DatabaseTypes.js";
import { Messages } from "../i18n/Messages.js";
import { setListGlyphOf } from "./SetListIconGlyphs.js";

export interface ISetListElementCardProperties extends ICommonUIProperties {
    /** The pause or announcement the card stands for. */
    element: ISetListElement;

    /** Its place in the running order, which the badge shows. */
    position: number;
}

/**
 * @param durationSeconds How long an element takes, if its author entered a length.
 *
 * @returns The caption the length of an element is shown with.
 */
export const elementLengthCaption = (durationSeconds: number | undefined): string => {
    return durationSeconds === undefined
        ? Messages.text("elements.noLength")
        : Messages.format("elements.minutes", { minutes: Math.max(1, Math.round(durationSeconds / 60)) });
};

/**
 * A pause or an announcement between two scores, as the overview shows it: the icon its author picked, its text, its
 * length and its place in the running order. It has no actions of its own; changing it happens in the editor.
 */
export class SetListElementCard extends UIComponent<ISetListElementCardProperties> {
    public render(): ComponentChild {
        const { element, position } = this.props;
        const note = element.note ?? Messages.text("elements.pause");
        const length = elementLengthCaption(element.durationSeconds);
        const className = this.generateFinalClassName(["set-list-element-card"]);

        return (
            <Container className={className} orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center} data-element-id={element.id}>
                <Badge className="set-list-element-card-position" caption={`#${position}`} />
                <Icon src={setListGlyphOf(element.icon)} className="set-list-element-card-icon" />
                <span className="set-list-element-card-note" title={note}>{note}</span>
                <span className="set-list-element-card-length">{length}</span>
            </Container>
        );
    }
}
