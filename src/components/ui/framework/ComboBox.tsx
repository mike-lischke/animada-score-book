/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import cx from "classnames";
import { createRef, type ComponentChild } from "preact";

import { getNewId } from "../../../core/utils.js";
import { Messages } from "../../../i18n/Messages.js";
import { Button } from "./Button.js";
import { Container } from "./Container.js";
import { Icon } from "./Icon.js";
import { Popup } from "./Popup.js";
import { ComponentPlacement, UIComponent, type ICommonUIProperties } from "./UIComponent.js";
import { UIIcon } from "./UIIcon.js";
import { ChildAlignment, Orientation } from "./ui-types.js";

/** One entry a combo box offers. */
export interface IComboBoxOption {
    /** The identity the field reports back; unique within the list. */
    id: string;

    /** The main line of the entry, and one of the texts the search matches. */
    caption: string;

    /** A second line, which the search matches as well. */
    description?: string;

    /** A glyph that leads the entry, e.g. the one of a "none" entry. */
    icon?: UIIcon;
}

export interface IComboBoxProperties extends ICommonUIProperties {
    /** The name of the field, for readers. The visible label is drawn by the caller. */
    label: string;
    options: IComboBoxOption[];
    placeholder?: string;

    /** A glyph shown inside the field, left of the text. */
    icon?: UIIcon;

    /** A glyph shown at the end of every entry, e.g. the plus of a list that adds what it offers. */
    optionIcon?: UIIcon;

    /** Called with the entry the user picked. */
    onSelect: (option: IComboBoxOption) => void;

    /** Offers a button that empties the field; without it the field has nothing to clear. */
    onClear?: () => void;
}

interface IComboBoxState {
    /** What the user typed, which narrows the list while it is not empty. */
    text: string;

    /** Whether the list is wanted; the popup follows it one render later. */
    open: boolean;

    /** The entry the keyboard sits on, or -1 while it sits nowhere. */
    activeIndex: number;
}

/**
 * A field that searches a list while it is typed into and reports the entry that is picked. It holds no value of its
 * own: what was picked is the caller's state, which is what lets one component serve a setting and an "add" list.
 */
export class ComboBox extends UIComponent<IComboBoxProperties, IComboBoxState> {
    private readonly listId = `combo-box-list-${getNewId()}`;
    private readonly containerRef = createRef<HTMLDivElement | null>();
    private readonly inputRef = createRef<HTMLInputElement | null>();
    private readonly popupRef = createRef<Popup | null>();

    /** Whether the popup was asked to open, which its own state reports only a render later. */
    private popupShown = false;

    public constructor(props: IComboBoxProperties) {
        super(props);

        this.state = { text: "", open: false, activeIndex: -1 };
    }

    public override componentDidUpdate(): void {
        this.syncPopup();
    }

    public render(): ComponentChild {
        const { id, label, placeholder, icon, options, onClear } = this.props;
        const { text, open, activeIndex } = this.state;

        const className = this.generateFinalClassName(["combo-box"]);
        const available = this.availableOptions();

        let leadingIcon: ComponentChild;
        if (icon !== undefined) {
            leadingIcon = <Icon src={icon} className="combo-box-icon" />;
        }

        let clearButton: ComponentChild;
        if (onClear !== undefined) {
            clearButton = (
                <Button className="combo-box-clear" imageOnly title={Messages.text("common.clear")} onClick={onClear}>
                    <Icon src={UIIcon.Close} />
                </Button>
            );
        }

        let rows: ComponentChild;
        if (available.length === 0) {
            rows = <li className="combo-box-empty">
                {options.length === 0 ? Messages.text("combo.nothingToOffer") : Messages.text("combo.noMatch")}
            </li>;
        } else {
            rows = available.map((option, index) => {
                return this.renderOption(option, index === activeIndex);
            });
        }

        const active = this.optionAt(available, activeIndex);

        return (
            <Container innerRef={this.containerRef} className={className} orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                {leadingIcon}
                <input
                    id={id}
                    ref={this.inputRef}
                    className="combo-box-field"
                    type="text"
                    role="combobox"
                    aria-label={label}
                    aria-expanded={open}
                    aria-controls={this.listId}
                    aria-autocomplete="list"
                    aria-activedescendant={active === undefined ? undefined : `${this.listId}-${active.id}`}
                    autoComplete="off"
                    placeholder={placeholder}
                    value={text}
                    onInput={this.handleInput}
                    onFocus={this.handleFocus}
                    onBlur={this.handleBlur}
                    onKeyDown={this.handleKeyDown}
                />
                {clearButton}
                <Popup
                    ref={this.popupRef}
                    className="combo-box-popup"
                    placement={ComponentPlacement.BottomLeft}
                    offset={4}
                    showArrow={false}
                    restoreFocusOnClose={false}
                    boundsProvider={this.popupBounds}
                    onClose={this.handlePopupClose}
                >
                    <ul id={this.listId} className="combo-box-list" role="listbox" aria-label={label}>
                        {rows}
                    </ul>
                </Popup>
            </Container>
        );
    }

    /**
     * @param option The entry to draw.
     * @param isActive Whether the keyboard sits on this entry.
     *
     * @returns One row of the list.
     */
    private renderOption(option: IComboBoxOption, isActive: boolean): ComponentChild {
        const { optionIcon } = this.props;

        let lead: ComponentChild;
        if (option.icon !== undefined) {
            lead = <Icon src={option.icon} className="combo-box-option-icon" />;
        }

        let description: ComponentChild;
        if (option.description !== undefined && option.description !== "") {
            description = <span className="combo-box-option-description">{option.description}</span>;
        }

        let trail: ComponentChild;
        if (optionIcon !== undefined) {
            trail = <Icon src={optionIcon} className="combo-box-option-trail" />;
        }

        return (
            <li
                id={`${this.listId}-${option.id}`}
                key={option.id}
                className={cx("combo-box-option", this.classFromProperty(isActive, "is-active"))}
                role="option"
                aria-selected={isActive}
                // The press keeps the focus in the field, so the list stays usable for the next entry.
                onMouseDown={(e) => {
                    e.preventDefault();
                    this.commit(option);
                }}
            >
                {lead}
                <Container className="combo-box-option-text" orientation={Orientation.TopDown}>
                    <span className="combo-box-option-caption">{option.caption}</span>
                    {description}
                </Container>
                {trail}
            </li>
        );
    }

    /**
     * @returns The entries the search text leaves, in the order the caller gave them.
     */
    private availableOptions(): IComboBoxOption[] {
        const { options } = this.props;
        const search = this.state.text.trim().toLowerCase();

        if (search === "") {
            return options;
        }

        return options.filter((option) => {
            return option.caption.toLowerCase().includes(search)
                || (option.description ?? "").toLowerCase().includes(search);
        });
    }

    /**
     * @param options The entries to look in.
     * @param index The entry the keyboard sits on.
     *
     * @returns The entry at that index, or undefined when the keyboard sits nowhere.
     */
    private optionAt(options: IComboBoxOption[], index: number): IComboBoxOption | undefined {
        return index < 0 ? undefined : options[index];
    }

    /**
     * Opens the list while the field wants it, and closes it otherwise. A search that leaves no entry keeps the list
     * open, because the row it then shows says more than a list that vanishes under the typing.
     */
    private syncPopup(): void {
        const { open } = this.state;
        const popup = this.popupRef.current;
        const anchor = this.containerRef.current;

        if (!popup || !anchor) {
            return;
        }

        if (open) {
            if (!this.popupShown) {
                this.popupShown = true;
                popup.open(anchor);
            } else {
                popup.updatePosition(anchor);
            }

            return;
        }

        if (this.popupShown) {
            this.popupShown = false;
            popup.close(true);
        }
    }

    private popupBounds = (): DOMRect | undefined => {
        return this.containerRef.current?.getBoundingClientRect();
    };

    /** The popup closes on its own after a press beside it or Escape; the field then no longer wants it either. */
    private handlePopupClose = (): void => {
        this.popupShown = false;
        if (this.state.open) {
            this.setState({ open: false, activeIndex: -1 });
        }
    };

    private commit(option: IComboBoxOption): void {
        this.props.onSelect(option);

        // The field keeps the focus anyway — the press of an entry does not take it — so the list stays closed
        // instead of being reopened by a focus it would get back.
        this.setState({ text: "", open: false, activeIndex: -1 });
    }

    private handleInput = (e: Event): void => {
        const value = (e.target as HTMLInputElement).value;

        this.setState({ text: value, open: true, activeIndex: -1 });
    };

    private handleFocus = (): void => {
        this.setState({ open: true });
    };

    private handleBlur = (): void => {
        this.setState({ open: false, activeIndex: -1 });
    };

    private handleKeyDown = (e: KeyboardEvent): void => {
        const { activeIndex } = this.state;
        const available = this.availableOptions();

        switch (e.key) {
            case "ArrowDown": {
                e.preventDefault();
                this.setState({ open: true, activeIndex: Math.min(activeIndex + 1, available.length - 1) });

                break;
            }

            case "ArrowUp": {
                e.preventDefault();
                this.setState({ activeIndex: Math.max(activeIndex - 1, 0) });

                break;
            }

            case "Enter": {
                const option = this.optionAt(available, activeIndex < 0 ? 0 : activeIndex);

                if (option !== undefined) {
                    e.preventDefault();
                    e.stopPropagation();
                    this.commit(option);
                }

                break;
            }

            case "Escape": {
                if (this.popupShown) {
                    // The list gives way first, so the dialog around the field stays open.
                    e.preventDefault();
                    e.stopPropagation();
                    this.setState({ open: false, activeIndex: -1 });
                }

                break;
            }

            case "Tab": {
                this.setState({ open: false, activeIndex: -1 });

                break;
            }

            default: {
                break;
            }
        }
    };
}
