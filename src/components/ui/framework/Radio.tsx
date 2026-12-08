/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { ComponentChild } from "preact";

import { UIComponent, type ICommonUIProperties } from "./UIComponent.js";

interface IRadioProperties extends ICommonUIProperties {
    /** The group the button belongs to: the buttons of one name present one choice. */
    name: string;

    checked: boolean;
    disabled?: boolean;

    /** The accessible name of the button, which a bare radio has none of otherwise. */
    ariaLabel?: string;

    onChange?: (checked: boolean) => void;
}

/** A radio button of the framework, which wears the design of the buttons like the checkbox does. */
export class Radio extends UIComponent<IRadioProperties> {
    public render(): ComponentChild {
        const { id, name, checked, disabled = false, style, title, ariaLabel } = this.props;
        const className = this.generateFinalClassName(["radio"]);

        return (
            <input
                id={id}
                type="radio"
                name={name}
                className={className}
                {...this.dataAttributes}
                checked={checked}
                disabled={disabled}
                style={style}
                title={title}
                aria-label={ariaLabel}
                onChange={this.handleChange}
            />
        );
    }

    private handleChange = (event: Event): void => {
        const { onChange } = this.props;

        const target = event.currentTarget as HTMLInputElement;
        onChange?.(target.checked);
    };
}
