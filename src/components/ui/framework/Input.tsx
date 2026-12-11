/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { ComponentChild, createRef } from "preact";

import { Device } from "../../../core/Device.js";
import { KeyboardKeys } from "../../../core/utils.js";
import { Button } from "./Button.js";
import { UIIcon } from "./UIIcon.js";
import { Icon } from "./Icon.js";
import { UIComponent, type ICommonUIProperties } from "./UIComponent.js";
import type { TextAlignment } from "./ui-types.js";

export interface IInputProperties extends ICommonUIProperties {
    placeholder?: string;
    password?: boolean;

    /**
     * When auto focus is set then all content is selected as well. A phone ignores it, since the focus alone would
     * raise its on-screen keyboard without the user having asked to type.
     */
    autoFocus?: boolean;

    value?: string;
    textAlignment?: TextAlignment;
    autoComplete?: boolean;
    spellCheck?: boolean;
    readOnly?: boolean;

    /** Shows a toggle button to reveal the password in plain text. */
    showPasswordToggle?: boolean;

    innerRef?: preact.RefObject<HTMLElement | null>;

    onChange?: (e: InputEvent, props: IInputProperties) => void;
    onConfirm?: (e: KeyboardEvent, props: IInputProperties) => void;
    onCancel?: (e: KeyboardEvent, props: IInputProperties) => void;
    onBlur?: (e: FocusEvent, props: IInputProperties) => void;
}

interface IInputState {
    passwordVisible: boolean;
}

export class Input extends UIComponent<IInputProperties, IInputState> {
    private inputRef: preact.RefObject<HTMLElement | null>;

    public constructor(props: IInputProperties) {
        super(props);

        this.inputRef = props.innerRef ?? createRef<HTMLElement | null>();
        this.state = { passwordVisible: false };
    }

    /**
     * Selects all text in the input field.
     */
    public select(): void {
        if (this.inputRef.current instanceof HTMLInputElement) {
            this.inputRef.current.select();
        }
    }

    public override componentDidUpdate(): void {
        // Reset visibility when switching from password to non-password mode.
        const { password } = this.props;
        const { passwordVisible } = this.state;

        if (!password && passwordVisible) {
            this.setState({ passwordVisible: false });
        }
    }

    public override componentDidMount(): void {
        const { autoFocus } = this.props;
        const element = this.inputRef.current;

        if (element !== null && autoFocus && Device.allowsAutomaticFocus(element)) {
            element.focus();
            if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
                element.select();
            }
        }
    }

    public render(): ComponentChild {
        const {
            id, password, showPasswordToggle, textAlignment, value, spellCheck = true, readOnly, disabled, style,
            placeholder,
        } = this.props;
        const { passwordVisible } = this.state;

        const className = this.generateFinalClassName(["input"]);

        const newStyle = {
            padding: "3px",
            ...style,
            textAlign: textAlignment,
        };

        const inputType = password && !passwordVisible ? "password" : "text";

        const inputProps = {
            id,
            ref: this.inputRef as preact.Ref<HTMLInputElement>,
            onInput: this.handleInput,
            onKeyDown: this.handleKeyDown,
            onBlur: this.handleBlur,
            className,
            value,
            spellcheck: spellCheck,
            style: password && showPasswordToggle ? { ...newStyle, paddingRight: "28px" } : newStyle,
            readOnly,
            disabled,
            placeholder,
        };
        let inputElement: ComponentChild;
        if (inputType === "password") {
            inputElement = <input {...inputProps} type="password" />;
        } else {
            inputElement = <input {...inputProps} type="text" />;
        }

        if (password && showPasswordToggle) {
            return (
                <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
                    {inputElement}
                    <Button
                        imageOnly
                        className="du-btn-xs du-btn-ghost"
                        style={{
                            position: "absolute",
                            right: "2px",
                            padding: "0",
                            minHeight: "unset",
                            height: "20px",
                            width: "24px",
                        }}
                        tabIndex={-1}
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            this.setState({ passwordVisible: !passwordVisible }, () => {
                                this.inputRef.current?.focus();
                            });
                        }}
                    >
                        <Icon
                            src={passwordVisible ? UIIcon.EyeClosed : UIIcon.Eye}
                            style={{ fontSize: "14px" }}
                        />
                    </Button>
                </div>
            );
        }

        return inputElement;
    }

    private handleInput = (e: Event): void => {
        const { onChange } = this.props;

        const element = e.target as HTMLInputElement;
        onChange?.(e as InputEvent, { ...this.props, value: element.value });
    };

    private handleBlur = (e: FocusEvent): void => {
        const { onBlur } = this.props;

        const element = e.target as HTMLInputElement;
        onBlur?.(e, { ...this.props, value: element.value });
    };

    private handleKeyDown = (e: KeyboardEvent): void => {
        const { onConfirm, onCancel, onKeyDown } = this.props;

        switch (e.key) {
            case KeyboardKeys.Enter: {
                const element = e.target as HTMLInputElement;
                onConfirm?.(e, { ...this.props, value: element.value });

                break;
            }

            case KeyboardKeys.A: {
                if (e.metaKey && this.inputRef.current instanceof HTMLInputElement) {
                    this.inputRef.current.select();
                }

                break;
            }

            case KeyboardKeys.Escape: {
                if (onCancel) {
                    // A canceled edit owns the key, so it must not also close the layer the field lives in.
                    e.stopPropagation();
                    onCancel(e, this.props);
                }

                break;
            }

            default: {
                onKeyDown?.(e);
                break;
            }
        }
    };

}
