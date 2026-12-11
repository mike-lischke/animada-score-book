/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { ComponentChild, createRef } from "preact";

import { UIComponent, type ICommonUIProperties } from "./UIComponent.js";

export enum CheckState {
    Unchecked,
    Checked,
    Indeterminate,
}

export interface IToggleProperties extends ICommonUIProperties {
    checkState?: CheckState;
    disabled?: boolean;

    /** The accessible name of the toggle, which a bare toggle has none of otherwise. */
    ariaLabel?: string;

    /** When true, the toggle is rendered rotated 90° (handle moves vertically). */
    vertical?: boolean;

    /** Icon shown inside the toggle while it is unchecked. */
    uncheckedIcon?: ComponentChild;

    /** Icon shown inside the toggle while it is checked. */
    checkedIcon?: ComponentChild;

    onChange?: (e: InputEvent, checkState: CheckState) => void;
}

export class Toggle extends UIComponent<IToggleProperties> {
    private toggleRef = createRef<HTMLInputElement | null>();

    public constructor(props: IToggleProperties) {
        super(props);
    }

    public override componentDidMount(): void {
        const { checkState = CheckState.Unchecked } = this.props;

        if (this.toggleRef.current && checkState === CheckState.Indeterminate) {
            this.toggleRef.current.indeterminate = true;
        }
    }

    public override componentDidUpdate(prevProps: IToggleProperties): void {

        if (this.toggleRef.current) {
            const { checkState = CheckState.Unchecked } = this.props;

            this.toggleRef.current.checked = checkState === CheckState.Checked;
        }
    }

    public render(): ComponentChild {
        const {
            id, checkState = CheckState.Unchecked, vertical, disabled = false, uncheckedIcon, checkedIcon, ariaLabel,
            title,
        } = this.props;

        const className = this.generateFinalClassName([
            "toggle",
            "du-toggle",
            ...(vertical ? ["toggle-vertical"] : []),
        ]);

        if (uncheckedIcon !== undefined || checkedIcon !== undefined) {
            const input = (
                <input
                    id={id}
                    ref={this.toggleRef}
                    className={className}
                    type="checkbox"
                    checked={checkState === CheckState.Checked}
                    disabled={disabled}
                    title={title}
                    aria-label={ariaLabel}
                    onInput={this.handleInput}
                />
            );

            return (
                <label className={className} {...this.dataAttributes}>
                    {input}
                    {uncheckedIcon}
                    {checkedIcon}
                </label>
            );
        }

        return (
            <input
                id={id}
                ref={this.toggleRef}
                className={className}
                type="checkbox"
                checked={checkState === CheckState.Checked}
                disabled={disabled}
                title={title}
                aria-label={ariaLabel}
                onInput={this.handleInput}
                {...this.dataAttributes}
            />
        );
    }

    private handleInput = (e: Event): void => {
        if (e.target) {
            const { onChange } = this.props;

            e.preventDefault();
            const element = e.target as HTMLInputElement;
            onChange?.(e as InputEvent,
                element.indeterminate
                    ? CheckState.Indeterminate
                    : (element.checked ? CheckState.Checked : CheckState.Unchecked),
            );
        }
    };

}
