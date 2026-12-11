/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import cx from "classnames";
import { createRef, type ComponentChild, type CSSProperties } from "preact";

import { Device } from "../../../core/Device.js";
import { NameText } from "../../../core/NameText.js";
import { Messages } from "../../../i18n/Messages.js";
import type { PortableId } from "../../../supplement/PortableIds.js";
import { TagPalette } from "../../../core/TagPalette.js";
import { Button } from "./Button.js";
import { Container } from "./Container.js";
import { Icon } from "./Icon.js";
import { Popup } from "./Popup.js";
import { ComponentPlacement, UIComponent, type ICommonUIProperties } from "./UIComponent.js";
import { UIIcon } from "./UIIcon.js";
import { ChildAlignment, ChildWrap } from "./ui-types.js";

/** A tag as the input displays it. */
export interface ITag {
    id: PortableId;
    caption: string;

    /** The index of the tag's colour in {@link TagPalette}. Without a colour index the badge keeps its plain look. */
    colorIndex?: number;

    /**
     * Marks the first tag of a following group, which the list separates from the group before it with an extra gap.
     */
    startsGroup?: boolean;

    /**
     * A locked tag shows no close button, because the caller knows it cannot be taken off the entity: an instrument
     * tag follows the tracks of the score, and `Demo Score` needs an administrator.
     */
    locked?: boolean;
}

/** An entry of the completion list, and what committing the input hands to `onAdd`. */
export interface ITagCompletion {
    /** The name the completion offers. */
    caption: string;

    /** The tag the completion stands for, so committing it selects that tag instead of creating one. */
    tagId?: PortableId;

    /** Who owns the tag: the name of its group or of its account. Shown when the name is not unique. */
    owner?: string;

    /** The index of the tag's colour in {@link TagPalette}, so the picker can show the tag as its badge looks. */
    colorIndex?: number;
}

export interface ITagInputProperties extends ICommonUIProperties {
    /** The tags currently displayed. */
    tags: ITag[];

    /** Whether tags can be removed with a close button. Locked tags never get one. */
    removable?: boolean;

    /** Renders a plain wrapped tag list, without input field, close buttons and colour pickers. */
    readOnly?: boolean;

    /**
     * Whether the badges wrap onto further lines. Defaults to wrapping.
     */
    wrap?: ChildWrap;

    /**
     * Whether unknown text creates a tag. When false only a completion can be committed, so that a filter cannot
     * invent tags and a user without an owner scope cannot create any. Defaults to false.
     */
    allowNew?: boolean;

    /**
     * Offers every tag of the completion list as a pill, as soon as the field takes the focus. A filter uses this so
     * a condition can be picked without typing anything.
     */
    picker?: boolean;

    /** The hint the empty field shows, which says what adding a tag does there. */
    placeholder?: string;

    /**
     * Renders the control as one bordered field that holds the tags and the free text together, like a token field:
     * the text leads no tag and never becomes one, only a completion the picker offers adds a tag, and Backspace or
     * Delete on the empty text takes the last tag off. Needs `onSearchTextChange`.
     */
    inline?: boolean;

    /**
     * Renders the tags as a plain list that the round button at its end extends. It brings its own `picker`, and
     * there is no text field, so a tag can only come from that picker; the badges keep their close buttons and colour
     * pickers.
     */
    pickerOnly?: boolean;

    /** The free text the inline field holds beside its tags. */
    searchText?: string;

    /** Called while the text of the inline field changes. The text never becomes a tag. */
    onSearchTextChange?: (text: string) => void;

    /** The tags the input offers while typing. */
    completions?: ITagCompletion[];

    /**
     * Called with the committed completion, or with a completion that carries only a caption when `allowNew` turns
     * the typed text into a new tag.
     */
    onAdd?: (completion: ITagCompletion) => void;

    /** Called when a tag is removed. */
    onRemove?: (id: PortableId) => void;

    /** Called when the palette picker of a badge picks another colour index. */
    onBadgeColourChange?: (id: PortableId, colorIndex: number) => void;
}

interface ITagInputState {
    inputValue: string;
    activeCompletionIndex: number;

    /** Whether the pill list of every tag is open, which a click into the field opens. */
    pickerOpen: boolean;
}

/**
 * Renders a set of tags as badges. In its editable shape it adds an input field that commits tags from a completion
 * list or, if allowed, from the typed text, plus a close button and a colour picker per tag.
 */
export class TagInput extends UIComponent<ITagInputProperties, ITagInputState> {
    /** How many completions the input offers at once. */
    private static readonly maxCompletions = 5;

    private inputRef = createRef<HTMLInputElement | null>();
    private containerRef = createRef<HTMLDivElement | null>();
    private pickerRef = createRef<Popup | null>();

    /** Whether the picker popup was asked to open, which its own state reports only a render later. */
    private pickerShown = false;

    public constructor(props: ITagInputProperties) {
        super(props);

        this.state = {
            inputValue: "",
            activeCompletionIndex: -1,
            pickerOpen: false,
        };
    }

    public override componentDidUpdate(): void {
        this.syncPicker();
    }

    public render(): ComponentChild {
        const { tags, readOnly, id, style, wrap = ChildWrap.Wrap, inline = false, pickerOnly = false } = this.props;
        const className = this.generateFinalClassName(["tag-input", inline ? "tag-input-inline" : undefined]);

        const adder = this.renderPickerTrigger();

        const tagRows = tags.map((tag) => {
            return this.renderTag(tag);
        });

        let entry: ComponentChild = undefined;
        if (!readOnly && !pickerOnly) {
            entry = this.renderEntry();
        }

        const picker = this.renderPicker();

        // A list without a text field grows at its end, so the button follows the last tag instead of leading it.
        const leading = pickerOnly ? undefined : adder;
        const trailing = pickerOnly ? adder : entry;

        // The badges of such a list scroll on their own, so the button beside them stays in view however many tags the
        // line carries.
        let content: ComponentChild = tagRows;
        if (pickerOnly) {
            content = <div className="tag-input-list">{tagRows}</div>;
        }

        return (
            <Container
                id={id}
                innerRef={this.containerRef}
                className={className}
                mainAlignment={ChildAlignment.Start}
                crossAlignment={ChildAlignment.Center}
                wrap={wrap}
                gap="4px"
                style={style}
                onClick={this.handleContainerClick}
            >
                {leading}
                {content}
                {trailing}
                {picker}
            </Container>
        );
    }

    /**
     * @returns The round button that leads the field and opens the picker, or nothing when the field offers no
     * picker. The picker opens on this button alone, so a click into the field leaves it closed.
     */
    private renderPickerTrigger(): ComponentChild {
        const { picker = false, readOnly, pickerOnly = false } = this.props;

        if ((!picker && !pickerOnly) || readOnly) {
            return undefined;
        }

        // Without a tag left to offer the button has nothing to show, so it says so instead of opening an empty list.
        const offered = this.availableCompletions().length > 0;
        const emptyTitle = pickerOnly
            ? Messages.text("tagInput.allOnScore")
            : Messages.text("tagInput.allInFilter");

        return (
            <Button
                className="tag-input-add-button"
                imageOnly
                round
                isDefault
                title={offered ? Messages.text("tagInput.add") : emptyTitle}
                disabled={!offered}
                onClick={this.handlePickerTrigger}
            >
                <Icon src={UIIcon.Add} />
            </Button>
        );
    }

    private renderTag(tag: ITag): ComponentChild {
        const { readOnly, removable, onBadgeColourChange, onRemove } = this.props;

        // The colour is data, so it reaches the stylesheet as a variable instead of a handful of inline styles.
        const tagStyle: CSSProperties = {};
        const colourIndex = tag.colorIndex;
        if (colourIndex !== undefined) {
            tagStyle["--tag-color"] = TagPalette.colourAt(colourIndex).color;
        }

        const className = cx(
            "du-badge", "du-badge-soft", "tag-input-tag",
            colourIndex === undefined ? undefined : "tag-input-tag-colored",
            tag.startsGroup ? "tag-input-tag-group-start" : undefined,
        );

        let colourPicker: ComponentChild = undefined;
        if (!readOnly && onBadgeColourChange) {
            const colourOptions = TagPalette.colours.map((entry, index) => {
                return <option key={entry.name} value={index}>{entry.name}</option>;
            });

            colourPicker = (
                <select
                    className="tag-input-colour-picker"
                    title={Messages.text("tagInput.colour")}
                    value={colourIndex}
                    onChange={(e) => {
                        onBadgeColourChange(tag.id, Number((e.target as HTMLSelectElement).value));
                    }}
                >
                    {colourOptions}
                </select>
            );
        }

        let closeButton: ComponentChild = undefined;
        if (!readOnly && removable && !tag.locked) {
            closeButton = (
                <Button
                    imageOnly
                    className="du-btn-ghost du-btn-xs tag-input-close-button"
                    onClick={(e) => {
                        e.stopPropagation();
                        onRemove?.(tag.id);
                    }}
                >
                    <Icon src={UIIcon.Close} />
                </Button>
            );
        }

        return (
            <span key={tag.id} className={className} style={tagStyle}>
                {colourPicker}
                {tag.caption}
                {closeButton}
            </span>
        );
    }

    private renderEntry(): ComponentChild {
        const { placeholder = "Add…", inline = false, searchText = "" } = this.props;
        const { inputValue } = this.state;

        // The inline field only holds a text beside the tags, so it offers no completion list while typing.
        if (inline) {
            return (
                <input
                    ref={this.inputRef}
                    className="tag-input-field tag-input-field-inline"
                    value={searchText}
                    placeholder={placeholder}
                    onInput={this.handleSearchInput}
                    onKeyDown={this.handleKeyDown}
                    onFocus={this.handleFocus}
                    onBlur={this.handleBlur}
                />
            );
        }

        const matches = this.matchingCompletions();
        const completionRows = matches.map((completion, index) => {
            return this.renderCompletion(completion, index);
        });

        let completionList: ComponentChild = undefined;
        if (completionRows.length > 0) {
            completionList = (
                <ul className="du-dropdown du-menu rounded-box bg-base-100 shadow-sm tag-input-completions">
                    {completionRows}
                </ul>
            );
        }

        return (
            <div className="tag-input-entry">
                <input
                    ref={this.inputRef}
                    className="du-input du-input-bordered du-input-xs tag-input-field"
                    value={inputValue}
                    placeholder={placeholder}
                    onInput={this.handleInput}
                    onKeyDown={this.handleKeyDown}
                    onFocus={this.handleFocus}
                    onBlur={this.handleBlur}
                />
                {completionList}
            </div>
        );
    }

    /**
     * @returns The popup with the pill list of every tag the field can still take, or undefined without a picker.
     */
    private renderPicker(): ComponentChild {
        const { picker = false, pickerOnly = false, inline = false, searchText = "" } = this.props;

        if (!picker && !pickerOnly) {
            return undefined;
        }

        // The text of the inline field narrows the pills, so a long list stays usable while typing.
        const filter = inline ? searchText.trim().toLowerCase() : "";
        const available = this.availableCompletions().filter((completion) => {
            return filter.length === 0 || completion.caption.toLowerCase().includes(filter);
        });
        const pills = available.map((completion) => {
            const key = `${completion.tagId ?? "new"}-${completion.caption}-${completion.owner ?? ""}`;

            // The owner only tells same-named tags apart, so it is shown only where it matters.
            let owner: ComponentChild = undefined;
            if (completion.owner && this.isAmbiguousName(completion)) {
                owner = <span className="tag-input-picker-owner">{completion.owner}</span>;
            }

            // A pill wears the colour of its tag, so the picker reads like the badges the field shows.
            const pillStyle: CSSProperties = {};
            const colourIndex = completion.colorIndex;
            if (colourIndex !== undefined) {
                pillStyle["--tag-color"] = TagPalette.colourAt(colourIndex).color;
            }

            const className = cx(
                "tag-input-picker-pill",
                this.classFromProperty(colourIndex !== undefined, "tag-input-picker-pill-colored"),
            );

            return (
                <button
                    key={key}
                    type="button"
                    className={className}
                    style={pillStyle}
                    title={completion.owner ? `${completion.caption} — ${completion.owner}` : completion.caption}
                    // Keep the focus in the field, so the picker stays open for the next tag.
                    onMouseDown={(e) => {
                        e.preventDefault();
                        this.commit(completion);
                    }}
                >
                    {completion.caption}
                    {owner}
                </button>
            );
        });

        // A text that matches no tag still leaves the picker open: an empty state keeps its size instead of letting
        // the popup shrink to the frames of its padding.
        let content: ComponentChild;
        if (pills.length === 0) {
            content = <span className="tag-input-picker-empty">{Messages.text("tagInput.noMatch")}</span>;
        } else {
            content = pills;
        }

        // The pills lie in a popup below the field, so opening them does not push the layout around. A field without
        // a text line is opened at its button alone, so the list centres on that button and its arrow points at it.
        const placement = pickerOnly ? ComponentPlacement.BottomCenter : ComponentPlacement.BottomLeft;

        return (
            <Popup
                ref={this.pickerRef}
                className="tag-input-picker-popup"
                placement={placement}
                showArrow={true}
                offset={4}
                restoreFocusOnClose={false}
                boundsProvider={this.pickerBounds}
                onClose={this.handlePickerClose}
            >
                <div className="tag-input-picker" role="listbox" aria-label={Messages.text("tagInput.available")}>
                    {content}
                </div>
            </Popup>
        );
    }

    private renderCompletion(completion: ITagCompletion, index: number): ComponentChild {
        const { activeCompletionIndex } = this.state;

        const className = cx(
            "tag-input-completion",
            this.classFromProperty(index === activeCompletionIndex, "du-active"),
        );

        let owner: ComponentChild = undefined;
        if (completion.owner && this.isAmbiguousName(completion)) {
            owner = <span className="tag-input-completion-owner">{completion.owner}</span>;
        }

        const key = `${completion.tagId ?? "new"}-${completion.caption}-${completion.owner ?? ""}`;

        return (
            <li key={key} className={className}>
                <a
                    onMouseDown={(e) => {
                        e.preventDefault();
                        this.commit(completion);
                    }}
                >
                    {completion.caption}
                    {owner}
                </a>
            </li>
        );
    }

    /**
     * @returns The completions that are not on the entity yet.
     */
    private availableCompletions(): ITagCompletion[] {
        const { completions = [], tags } = this.props;

        const assignedIds = new Set(tags.map((tag) => {
            return tag.id;
        }));
        const assignedCaptions = new Set(tags.map((tag) => {
            return tag.caption;
        }));

        return completions.filter((completion) => {
            if (completion.tagId !== undefined) {
                return !assignedIds.has(completion.tagId);
            }

            return !assignedCaptions.has(completion.caption);
        });
    }

    /**
     * @returns The completions whose name starts with the typed text. The inline field holds a search text, so it
     * offers no completion list at all.
     */
    private matchingCompletions(): ITagCompletion[] {
        const { inline = false } = this.props;

        if (inline) {
            return [];
        }

        const typed = NameText.normalize(this.state.inputValue);

        if (!typed) {
            return [];
        }

        const prefix = typed.toLowerCase();

        return this.availableCompletions().filter((completion) => {
            return completion.caption.toLowerCase().startsWith(prefix) && !NameText.equals(completion.caption, typed);
        }).slice(0, TagInput.maxCompletions);
    }

    /**
     * @param completion The completion to inspect.
     *
     * @returns Whether another tag carries the same name, which makes the owner worth showing next to it.
     */
    private isAmbiguousName(completion: ITagCompletion): boolean {
        const { completions = [], tags } = this.props;

        const offeredTwice = completions.some((other) => {
            return other !== completion && NameText.equals(other.caption, completion.caption);
        });

        return offeredTwice || tags.some((tag) => {
            return NameText.equals(tag.caption, completion.caption);
        });
    }

    private commit(completion: ITagCompletion): void {
        const { onAdd, inline = false } = this.props;

        onAdd?.(completion);

        // The inline field keeps the text it holds: it searches titles, which adding a tag does not finish.
        if (inline) {
            this.focusInput();

            return;
        }

        this.setState({ inputValue: "", activeCompletionIndex: -1 }, () => {
            this.focusInput();
        });
    }

    /** Opens the picker popup while the field wants it and there is a tag left to offer, and closes it otherwise. */
    private syncPicker(): void {
        const { pickerOpen } = this.state;
        const popup = this.pickerRef.current;
        const anchor = this.containerRef.current;

        if (!popup || !anchor) {
            return;
        }

        const show = pickerOpen && this.availableCompletions().length > 0;
        if (show) {
            if (!this.pickerShown) {
                this.pickerShown = true;
                popup.open(anchor);
            } else {
                popup.updatePosition(anchor);
            }

            return;
        }

        if (this.pickerShown) {
            this.pickerShown = false;
            popup.close(true);
        }

        // A picker with nothing left to offer is no longer wanted, so the next tag has to be asked for again.
        if (pickerOpen && this.availableCompletions().length === 0) {
            this.setState({ pickerOpen: false });
        }
    }

    private pickerBounds = (): DOMRect | undefined => {
        const { inline = false, pickerOnly = false } = this.props;

        // The button is the only thing the field offers to press, so its list unfolds right below that button.
        if (pickerOnly) {
            const adder = this.containerRef.current?.querySelector<HTMLElement>(".tag-input-add-button");

            return adder?.getBoundingClientRect();
        }

        const element = inline ? this.containerRef.current : this.inputRef.current;

        return element?.getBoundingClientRect();
    };

    /** The popup closes on its own after a press beside it or Escape; the field then no longer wants it either. */
    private handlePickerClose = (): void => {
        const { pickerOpen } = this.state;

        this.pickerShown = false;
        if (pickerOpen) {
            this.setState({ pickerOpen: false });
        }
    };

    /**
     * Opens the picker, or closes it when it is already open. The button that leads the field is the only trigger:
     * a click into the field itself leaves the picker closed.
     */
    private handlePickerTrigger = (): void => {
        const { pickerOpen } = this.state;

        this.setState({ pickerOpen: !pickerOpen }, () => {
            this.focusInput();
        });
    };

    /**
     * Puts the cursor back into the text. A phone keeps the focus where it is, since the focus alone would raise its
     * on-screen keyboard although the user tapped a tag button or a completion rather than the field.
     */
    private focusInput(): void {
        const input = this.inputRef.current;

        if (input !== null && Device.allowsAutomaticFocus(input)) {
            input.focus();
        }
    }

    private handleFocus = (): void => {
        const { picker = false, inline = false } = this.props;

        // The picker belongs to its button in the inline field, which is what keeps a click into the text a search.
        if (picker && !inline) {
            this.setState({ pickerOpen: true });
        }
    };

    private handleBlur = (): void => {
        const { pickerOpen } = this.state;

        if (pickerOpen) {
            this.setState({ pickerOpen: false });
        }
    };

    private handleInput = (e: Event): void => {
        const target = e.target as HTMLInputElement;
        this.setState({ inputValue: target.value, activeCompletionIndex: -1 });
    };

    private handleSearchInput = (e: Event): void => {
        const { onSearchTextChange } = this.props;
        const target = e.target as HTMLInputElement;

        onSearchTextChange?.(target.value);
    };

    private handleKeyDown = (e: KeyboardEvent): void => {
        const { inline = false } = this.props;

        if (inline) {
            this.handleInlineKeyDown(e);

            return;
        }

        const { allowNew } = this.props;
        const { inputValue, activeCompletionIndex, pickerOpen } = this.state;
        const matches = this.matchingCompletions();

        // Escape closes this entry, not the layer it sits in, while text, a completion list or the picker is open.
        if (e.key === "Escape" && (inputValue.length > 0 || activeCompletionIndex >= 0 || pickerOpen)) {
            e.preventDefault();
            e.stopPropagation();
            this.setState({ inputValue: "", activeCompletionIndex: -1, pickerOpen: false });

            return;
        }

        if (e.key === "ArrowDown" && matches.length > 0) {
            e.preventDefault();
            const next = activeCompletionIndex + 1 >= matches.length ? 0 : activeCompletionIndex + 1;
            this.setState({ activeCompletionIndex: next });

            return;
        }

        if (e.key === "ArrowUp" && matches.length > 0) {
            e.preventDefault();
            const next = activeCompletionIndex - 1 < 0 ? matches.length - 1 : activeCompletionIndex - 1;
            this.setState({ activeCompletionIndex: next });

            return;
        }

        if (e.key !== "Enter") {
            return;
        }

        e.preventDefault();

        if (activeCompletionIndex >= 0 && activeCompletionIndex < matches.length) {
            this.commit(matches[activeCompletionIndex]);

            return;
        }

        const caption = NameText.normalize(inputValue);
        if (!caption) {
            return;
        }

        // Typed text that names exactly one existing tag selects that tag, whatever its case or accents.
        const exactMatches = this.availableCompletions().filter((completion) => {
            return NameText.equals(completion.caption, caption);
        });

        if (exactMatches.length === 1) {
            this.commit(exactMatches[0]);

            return;
        }

        // Several tags share the name, so only the owner in the completion list tells them apart.
        if (exactMatches.length > 1) {
            return;
        }

        if (allowNew) {
            this.commit({ caption });
        }
    };

    /**
     * Handles a key of the inline field: the text only searches, so no key turns it into a tag, and the delete keys
     * take the last tag off while the text is empty.
     *
     * @param e The key event of the field.
     */
    private handleInlineKeyDown(e: KeyboardEvent): void {
        const { tags, removable, onRemove } = this.props;
        const { pickerOpen } = this.state;
        const field = e.target as HTMLInputElement;

        if (e.key === "Escape" && pickerOpen) {
            e.preventDefault();
            e.stopPropagation();
            this.setState({ pickerOpen: false });

            return;
        }

        if (e.key === "Enter") {
            e.preventDefault();

            return;
        }

        if (e.key !== "Backspace" && e.key !== "Delete") {
            return;
        }

        if (field.value.length > 0 || tags.length === 0) {
            return;
        }

        const last = tags[tags.length - 1];
        if (!removable || last.locked) {
            return;
        }

        e.preventDefault();
        onRemove?.(last.id);
    }

    /**
     * A press into the field beside the tags puts the cursor back into the text, as a text field behaves.
     *
     * @param e The click event of the field.
     */
    private handleContainerClick = (e: MouseEvent | KeyboardEvent): void => {
        const { inline = false } = this.props;
        const container = this.containerRef.current;

        if (!inline || container === null || e.target !== container) {
            return;
        }

        this.inputRef.current?.focus();
    };
}
