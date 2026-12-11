/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { type ComponentChild, type CSSProperties, createRef } from "preact";

import { ConfirmDialog } from "../components/ui/composites/ConfirmDialog.js";
import { Button } from "../components/ui/framework/Button.js";
import { Container } from "../components/ui/framework/Container.js";
import { Dialog, DialogResponseClosure } from "../components/ui/framework/Dialog.js";
import { Dropdown } from "../components/ui/framework/Dropdown.js";
import { Icon } from "../components/ui/framework/Icon.js";
import { Input } from "../components/ui/framework/Input.js";
import { Label } from "../components/ui/framework/Label.js";
import { TagInput, type ITagCompletion } from "../components/ui/framework/TagInput.js";
import { UIIcon } from "../components/ui/framework/UIIcon.js";
import { UIComponent, type ICommonUIProperties } from "../components/ui/framework/UIComponent.js";
import { ChildAlignment, Orientation } from "../components/ui/framework/ui-types.js";
import { builtInTagIds } from "../core/BuiltInIds.js";
import type { IGroupRow, ScoreBookDataModel } from "../core/ScoreBookDataModel.js";
import { TagPalette } from "../core/TagPalette.js";
import {
    tagOwnerCaption, type ITagInfo, type ITagOwnerChange, type ITagOwnerScope,
} from "../core/types/tags.js";
import { Messages } from "../i18n/Messages.js";
import { PortableIds, type PortableId } from "../supplement/PortableIds.js";

export interface ITagManagerDialogProperties extends ICommonUIProperties {
    dataModel: ScoreBookDataModel;
}

/** The owner field value that names the account editing the form. */
const userOwnerValue = "user";

interface ITagManagerDialogState {
    /** The tags the active account can see, with the rights it has on each. */
    tags: ITagInfo[];

    /** The groups a tag may be shared with. */
    groups: IGroupRow[];

    /** The owner scopes a new tag may be created in; empty when the account cannot create any. */
    scopes: ITagOwnerScope[];

    loading: boolean;

    /** Whether the list was ever loaded; a later reload keeps showing it instead of covering it with a label. */
    loaded: boolean;
    errorMessage: string;

    /** The tag whose form is open; absent while the form creates a new one. */
    editingTagId?: PortableId;

    formName: string;
    formColorIndex: number;

    /** The owner scope of the tag in the form: `global`, `user` for the editing account, or a group id. */
    formOwner: string;
    formShareIds: Set<PortableId>;
    formShareText: string;
    formMessage: string;
    busy: boolean;
}

/**
 * The dialog that manages the tag vocabulary: it lists the tags of the account with their owner, their audience and
 * how many scores carry them, and it creates, renames, recolours and deletes them. A tag is shared with groups
 * read-only, so sharing never hands out the right to change it.
 */
export class TagManagerDialog extends UIComponent<ITagManagerDialogProperties, ITagManagerDialogState> {
    private dialogRef = createRef<Dialog | null>();
    private formDialogRef = createRef<Dialog | null>();
    private confirmDialogRef = createRef<ConfirmDialog | null>();

    public constructor(props: ITagManagerDialogProperties) {
        super(props);

        this.state = {
            tags: [],
            groups: [],
            scopes: [],
            loading: false,
            loaded: false,
            errorMessage: "",
            editingTagId: undefined,
            formName: "",
            formColorIndex: 0,
            formOwner: "global",
            formShareIds: new Set(),
            formShareText: "",
            formMessage: "",
            busy: false,
        };
    }

    public open(): void {
        this.setState({
            editingTagId: undefined,
            formMessage: "",
            errorMessage: "",
        }, () => {
            this.dialogRef.current?.open();
        });

        void this.loadData();
    }

    public render(): ComponentChild {
        const { loading, errorMessage } = this.state;

        const actions: ComponentChild[] = [
            <Button key="close" caption={Messages.text("action.close")} onClick={this.handleCloseClick} />,
        ];

        let content: ComponentChild;
        if (loading) {
            content = <Label className="tag-manager-loading" caption={Messages.text("common.loading")} />;
        } else {
            content = this.renderSections();
        }

        return (
            <>
                <ConfirmDialog ref={this.confirmDialogRef} />
                {this.renderTagForm()}
                <Dialog
                    ref={this.dialogRef}
                    id="tagManagerDialog"
                    className="tag-manager-dialog"
                    ariaLabel={Messages.text("tags.title")}
                    header={this.renderHeader()}
                    closeOnBackdropClick={true}
                    actions={actions}
                >
                    <Container className="tag-manager-body" orientation={Orientation.TopDown}
                        crossAlignment={ChildAlignment.Stretch}>
                        {this.renderError(errorMessage)}
                        {content}
                    </Container>
                </Dialog>
            </>
        );
    }

    /**
     * @param tag The tag in question.
     *
     * @returns Whether the tag is one the installation maintains itself, which the list shows in its own section and
     * which the account cannot delete.
     */
    private static isSystemTag(tag: ITagInfo): boolean {
        return tag.instrumentId !== undefined || tag.id === builtInTagIds.demo;
    }

    /**
     * @param tag The tag in question.
     *
     * @returns Whether the tag's owner is out of the form's hands: instrument tags and the demo tag belong to the
     * administrators, and the tag of a set list to the account that created the list.
     */
    private static hasFixedOwner(tag: ITagInfo): boolean {
        return TagManagerDialog.isSystemTag(tag) || tag.setListId !== undefined;
    }

    /**
     * @param tag The tag whose owner the form shows.
     *
     * @returns The value of the owner field: the group id that owns the tag, or the marker for the account the tag
     * belongs to.
     */
    private static ownerValue(tag: ITagInfo): string {
        if (tag.userOwned === true) {
            return userOwnerValue;
        }

        return tag.groupId === undefined ? "" : String(tag.groupId);
    }

    /**
     * @param scope An owner scope the backend offers for the tag form.
     *
     * @returns The value of the owner field for that scope.
     */
    private static scopeValue(scope: ITagOwnerScope): string {
        return scope.userId !== undefined ? userOwnerValue : String(scope.groupId);
    }

    /**
     * @param tag The tag whose audience the row describes.
     * @param groups The known groups, from which the captions are resolved.
     *
     * @returns The share the row's detail line carries.
     */
    private static shareCaption(tag: ITagInfo, groups: readonly IGroupRow[]): string {
        const names = (tag.sharedGroupIds ?? []).map((groupId) => {
            return groups.find((group) => {
                return group.id === groupId;
            })?.name;
        }).filter((name): name is string => {
            return name !== undefined;
        });

        return names.length === 0
            ? Messages.text("tags.notShared")
            : Messages.format("tags.shared", { names: names.join(", ") });
    }

    /**
     * @returns The header of the dialog frame: the mark, the title with its subtitle and the close button.
     */
    private renderHeader(): ComponentChild {
        return (
            <Container className="dialog-header" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Container className="dialog-mark" orientation={Orientation.LeftToRight}
                    mainAlignment={ChildAlignment.Center} crossAlignment={ChildAlignment.Center}>
                    <Icon src={UIIcon.Tag} />
                </Container>
                <Container className="dialog-header-text" orientation={Orientation.TopDown}>
                    <Label className="dialog-title" caption={Messages.text("tags.title")} />
                    <Label className="dialog-subtitle" caption={Messages.text("tags.subtitle")} />
                </Container>
                <Container className="dialog-header-close" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Button className="dialog-close" imageOnly={true} title={Messages.text("action.close")}
                        onClick={this.handleCloseClick}>
                        <Icon src={UIIcon.Close} />
                    </Button>
                </Container>
            </Container>
        );
    }

    /**
     * @param message The message a failed load or change left behind.
     *
     * @returns The message as the alert the dialog body carries, or nothing while there is no message.
     */
    private renderError(message: string): ComponentChild {
        if (message === "") {
            return undefined;
        }

        return (
            <Container className="dialog-alert" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Icon src={UIIcon.Error} />
                <Label className="dialog-alert-text" caption={message} wrap={true} />
            </Container>
        );
    }

    /**
     * @returns The cards that hold the tags: the ordinary vocabulary of the installation first, the tags it
     * maintains itself below it.
     */
    private renderSections(): ComponentChild {
        const { tags } = this.state;

        const ordinary = tags.filter((tag) => {
            return !TagManagerDialog.isSystemTag(tag);
        });
        const system = tags.filter((tag) => {
            return TagManagerDialog.isSystemTag(tag);
        });

        const sections: ComponentChild[] = [
            this.renderTagsCard(Messages.text("tags.vocabulary"), UIIcon.Tag, ordinary, true),
        ];

        if (system.length > 0) {
            sections.push(this.renderTagsCard(Messages.text("tags.system"), UIIcon.Settings, system, false));
        }

        return (
            <Container className="tag-manager-sections" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                {sections}
            </Container>
        );
    }

    /**
     * @param title The caption of the card.
     * @param icon The glyph that marks the card.
     * @param tags The tags the card lists.
     * @param withAdd Whether the card carries the button that adds a tag.
     *
     * @returns The card that lists the given tags, with the button that adds one when the account may.
     */
    private renderTagsCard(title: string, icon: UIIcon, tags: readonly ITagInfo[],
        withAdd: boolean): ComponentChild {
        const { scopes } = this.state;

        let rows: ComponentChild;
        if (tags.length === 0) {
            rows = <Label className="tag-manager-empty" caption={Messages.text("tags.empty")} />;
        } else {
            rows = tags.map((tag) => {
                return this.renderTagRow(tag);
            });
        }

        const addButton = !withAdd || scopes.length === 0
            ? undefined
            : (
                <Button id="tagManagerAdd" className="tag-manager-add" title={Messages.text("tags.add")}
                    onClick={this.handleAddClick}>
                    <Icon src={UIIcon.Add} />
                    <span>{Messages.text("tags.add")}</span>
                </Button>
            );

        const count = <Label className="tag-manager-count" caption={String(tags.length)} />;

        return (
            <Container className="dialog-section tag-manager-card" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                <Container className="tag-manager-card-header" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Container className="tag-manager-card-heading" orientation={Orientation.LeftToRight}
                        crossAlignment={ChildAlignment.Center}>
                        <Icon src={icon} className="tag-manager-card-icon" />
                        <Label className="tag-manager-card-title" caption={title} />
                        {count}
                    </Container>
                    {addButton}
                </Container>
                {rows}
            </Container>
        );
    }

    /**
     * @param tag The tag the row shows.
     *
     * @returns The row of one tag: its colour, its name with its owner and audience, and the actions the account may
     * run on it.
     */
    private renderTagRow(tag: ITagInfo): ComponentChild {
        const { groups } = this.state;

        const colour = TagPalette.colourAt(tag.colorIndex).color;
        const swatchStyle: CSSProperties = {};
        swatchStyle["--tag-color"] = colour;

        const swatch = (
            <span className="tag-manager-swatch" style={swatchStyle}>
                <Icon src={UIIcon.Tag} />
            </span>
        );

        const owner = tagOwnerCaption(tag) ?? Messages.text("tags.private");

        const usage = Messages.format("tags.usage", { count: tag.usageCount });
        const details = [owner, usage];

        if (tag.sharedGroupIds !== undefined) {
            details.push(TagManagerDialog.shareCaption(tag, groups));
        }

        if (tag.setListId !== undefined) {
            details.push(Messages.text("tags.definesSetList"));
        }

        let editButton: ComponentChild = undefined;
        let deleteButton: ComponentChild = undefined;
        if (tag.editable) {
            editButton = this.renderRowButton(Messages.text("tags.editTag"), UIIcon.Edit, () => {
                this.openForm(tag);
            });
        }

        // An instrument tag follows the tracks of a score and is maintained by the backend, so it cannot be deleted.
        if (tag.editable && tag.instrumentId === undefined) {
            deleteButton = this.renderRowButton(Messages.text("tags.deleteTag"), UIIcon.Trash, () => {
                void this.handleDelete(tag);
            }, true);
        }

        return (
            <Container key={tag.id} className="tag-manager-row" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center} data-tag-id={tag.id}>
                <Container className="tag-manager-lead" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    {swatch}
                    <Container className="tag-manager-text" orientation={Orientation.TopDown}>
                        <Label className="tag-manager-name" caption={tag.name} />
                        <Label className="tag-manager-detail" caption={details.join(" · ")} />
                    </Container>
                </Container>
                <Container className="tag-manager-row-actions" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    {editButton}
                    {deleteButton}
                </Container>
            </Container>
        );
    }

    /**
     * @param title What the button does, for readers and for the tooltip.
     * @param icon The glyph that shows the action.
     * @param action The work the button starts.
     * @param danger Whether the action removes something, which tints the button on hover.
     *
     * @returns The square icon button of a row.
     */
    private renderRowButton(title: string, icon: UIIcon, action: () => void, danger = false): ComponentChild {
        const className = this.generateFinalClassName(["dialog-icon-button",
            this.classFromProperty(danger, "dialog-icon-button-danger")]);

        return (
            <Button className={className} plain={true} imageOnly={true} ariaLabel={title} title={title}
                onClick={action}>
                <Icon src={icon} />
            </Button>
        );
    }

    /**
     * @returns The form that creates a tag or edits the open one. It stays mounted for the whole life of the dialog,
     * so a row opens it by reference and a close resets what it held.
     */
    private renderTagForm(): ComponentChild {
        const { editingTagId, formOwner, formMessage, scopes, tags } = this.state;

        const edited = tags.find((tag) => {
            return tag.id === editingTagId;
        });
        const creating = editingTagId === undefined;
        const title = creating
            ? Messages.text("tags.addTitle")
            : Messages.format("tags.editTitle", { name: edited?.name ?? Messages.text("tags.tag") });
        const subtitle = creating
            ? Messages.text("tags.addHint")
            : Messages.text("tags.editHint");

        let error: ComponentChild = undefined;
        if (formMessage !== "") {
            error = (
                <Container className="dialog-alert" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Icon src={UIIcon.Error} />
                    <Label className="dialog-alert-text" caption={formMessage} wrap={true} />
                </Container>
            );
        }

        const actions: ComponentChild[] = [
            <Button key="cancel" type="button" caption={Messages.text("action.cancel")}
                onClick={this.handleFormCancel} />,
            <Button key="submit" id="tagManagerSubmit" type="button" isDefault={true} disabled={this.state.busy}
                onClick={() => {
                    void this.saveForm();
                }}>
                <Icon src={UIIcon.Check} />
                <span>{creating ? Messages.text("action.create") : Messages.text("action.save")}</span>
            </Button>,
        ];

        // The group that owns the tag already inherits its rights, so it is not offered as a share.
        const ownerGroupId = creating ? PortableIds.parsePortableId(formOwner) : edited?.groupId;

        // Only an administrator receives owner scopes, and a system or set-list tag keeps the owner it has.
        const ownerField = scopes.length > 0
            && (creating || (edited !== undefined && !TagManagerDialog.hasFixedOwner(edited)))
            ? this.renderOwnerField()
            : undefined;

        const fields: ComponentChild[] = [
            this.renderNameField(),
            this.renderColourField(),
            ownerField,
            this.renderShareField(ownerGroupId, edited?.setListId !== undefined),
        ];

        return (
            <Dialog
                ref={this.formDialogRef}
                id="tagManagerForm"
                className="tag-manager-form-dialog"
                ariaLabel={title}
                header={this.renderFormHeader(title, subtitle)}
                closeOnBackdropClick={true}
                onClose={this.handleFormClosed}
                actions={actions}
            >
                <Container className="tag-manager-form-body" orientation={Orientation.TopDown}
                    crossAlignment={ChildAlignment.Stretch}>
                    {error}
                    <Container className="dialog-section tag-manager-form-card" orientation={Orientation.TopDown}
                        crossAlignment={ChildAlignment.Stretch}>
                        {fields}
                    </Container>
                </Container>
            </Dialog>
        );
    }

    /**
     * @param title The name of the form.
     * @param subtitle What the form is for.
     *
     * @returns The header of the form frame: the mark, the title with its subtitle and the close button.
     */
    private renderFormHeader(title: string, subtitle: string): ComponentChild {
        return (
            <Container className="dialog-header" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Container className="dialog-mark" orientation={Orientation.LeftToRight}
                    mainAlignment={ChildAlignment.Center} crossAlignment={ChildAlignment.Center}>
                    <Icon src={UIIcon.Tag} />
                </Container>
                <Container className="dialog-header-text" orientation={Orientation.TopDown}>
                    <Label className="dialog-title" caption={title} />
                    <Label className="dialog-subtitle" caption={subtitle} />
                </Container>
                <Container className="dialog-header-close" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Button className="dialog-close" imageOnly={true} title={Messages.text("action.close")}
                        onClick={this.handleFormCancel}>
                        <Icon src={UIIcon.Close} />
                    </Button>
                </Container>
            </Container>
        );
    }

    /**
     * @returns The field that names the tag.
     */
    private renderNameField(): ComponentChild {
        const { formName } = this.state;

        return (
            <Container className="dialog-field" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                <Container className="dialog-field-head" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Label className="dialog-field-label" caption={Messages.text("tags.name")} />
                </Container>
                <Container className="dialog-field-control" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Icon src={UIIcon.Edit} className="dialog-field-icon" />
                    <Input className="dialog-field-input" placeholder={Messages.text("tags.namePlaceholder")}
                        value={formName}
                        style={{ paddingLeft: "34px", paddingRight: "10px" }} onChange={this.handleNameChange} />
                </Container>
            </Container>
        );
    }

    /**
     * @returns The field that picks the colour the tag's badges wear.
     */
    private renderColourField(): ComponentChild {
        const { formColorIndex } = this.state;

        const choices = TagPalette.colours.map((colour, index) => {
            const className = this.generateFinalClassName(["tag-manager-colour",
                this.classFromProperty(index === formColorIndex, "tag-manager-colour-selected")]);
            const choiceStyle: CSSProperties = {};
            choiceStyle["--tag-color"] = colour.color;

            return (
                <button
                    key={colour.name}
                    type="button"
                    className={className}
                    style={choiceStyle}
                    title={colour.name}
                    aria-label={colour.name}
                    aria-pressed={index === formColorIndex}
                    onClick={() => {
                        this.setState({ formColorIndex: index });
                    }}
                />
            );
        });

        return (
            <Container className="dialog-field" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                <Container className="dialog-field-head" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Label className="dialog-field-label" caption={Messages.text("tags.colour")} />
                </Container>
                <Container className="tag-manager-colours" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center} gap="6px">
                    {choices}
                </Container>
            </Container>
        );
    }

    /**
     * @returns The field that picks the owner of the tag: the account itself, the installation's shared vocabulary or
     * a group.
     */
    private renderOwnerField(): ComponentChild {
        const { scopes, formOwner } = this.state;

        const entries = scopes.map((scope) => {
            return {
                value: TagManagerDialog.scopeValue(scope),
                label: scope.userId === undefined ? scope.name : Messages.text("tags.privateScope"),
            };
        });

        const items = entries.map((entry) => {
            return {
                label: entry.label,
                onClick: () => {
                    this.setState({ formOwner: entry.value });
                },
            };
        });

        const ownerLabel = entries.find((entry) => {
            return entry.value === formOwner;
        })?.label ?? "";

        return (
            <Container className="dialog-field" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                <Container className="dialog-field-head" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Label className="dialog-field-label" caption={Messages.text("tags.owner")} />
                    <Label className="dialog-field-hint" caption={Messages.text("tags.ownerHint")} />
                </Container>
                <Container className="tag-manager-owner-field" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Dropdown id="tagManagerOwner" caption={ownerLabel} items={items} selectedItem={ownerLabel}
                        closeOnSelect />
                    <Icon className="tag-manager-owner-chevron" src={UIIcon.ChevronDown} />
                </Container>
            </Container>
        );
    }

    /**
     * @param ownerGroupId The group that owns the tag, which is not offered as a share.
     * @param setListTag Whether the tag defines a set list, whose grants decide who reaches it.
     *
     * @returns The field that holds the groups the tag is shared with, whose members may then use it.
     */
    private renderShareField(ownerGroupId: PortableId | undefined, setListTag: boolean): ComponentChild {
        const { groups, formShareIds, formShareText } = this.state;

        const selected = groups.filter((group) => {
            return formShareIds.has(group.id);
        });

        const tags = selected.map((group) => {
            return { id: group.id, caption: group.name, colorIndex: group.colorIndex };
        });

        const completions = groups.filter((group) => {
            return !formShareIds.has(group.id) && group.id !== ownerGroupId;
        }).map((group) => {
            return { caption: group.name, tagId: group.id };
        });

        const count = Messages.format("tags.groupCount", { count: formShareIds.size });

        // The grants of a set list are its audience, so the field says what they mean there.
        const hint = setListTag
            ? (
                <Label className="dialog-field-hint" wrap={true}
                    caption={Messages.text("tags.shareHint")} />
            )
            : undefined;

        return (
            <Container className="dialog-field tag-manager-shares" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                <Container className="dialog-field-head" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Label className="dialog-field-label" caption={Messages.text("tags.sharedWith")} />
                    <Label className="dialog-field-count" caption={count} />
                </Container>
                <TagInput
                    id="tagManagerShares"
                    className="tag-manager-share-field"
                    tags={tags}
                    completions={completions}
                    removable
                    picker
                    inline
                    searchText={formShareText}
                    placeholder={Messages.text("tags.findGroup")}
                    onAdd={this.handleShareAdd}
                    onRemove={this.handleShareRemove}
                    onSearchTextChange={this.handleShareTextChange}
                />
                {hint}
            </Container>
        );
    }

    /**
     * Reloads the tag catalogue, the known groups and the owner scopes, so the list and the form reflect the state the
     * backend holds.
     */
    private async loadData(): Promise<void> {
        const { dataModel } = this.props;
        const { loaded } = this.state;

        this.setState({ loading: !loaded, errorMessage: "" });

        try {
            await dataModel.reloadTags();
            const groups = await dataModel.listGroups();

            this.setState({
                loading: false,
                loaded: true,
                tags: [...dataModel.tags],
                groups,
                scopes: [...dataModel.tagOwnerScopes],
            });
        } catch (error) {
            this.setState({ loading: false, errorMessage: (error as Error).message });
        }
    }

    /**
     * @param tag The tag whose form is to be opened; absent while a new one is created.
     */
    private openForm(tag?: ITagInfo): void {
        const { scopes } = this.state;

        const shareIds = new Set<PortableId>(tag?.sharedGroupIds ?? []);
        const first = scopes.at(0);

        // A new tag starts in the account that creates it, which the backend lists as the first scope.
        const formOwner = tag === undefined
            ? (first === undefined ? userOwnerValue : TagManagerDialog.scopeValue(first))
            : TagManagerDialog.ownerValue(tag);

        this.setState({
            editingTagId: tag?.id,
            formName: tag?.name ?? "",
            formColorIndex: tag?.colorIndex ?? 0,
            formOwner,
            formShareIds: shareIds,
            formShareText: "",
            formMessage: "",
            busy: false,
        }, () => {
            this.formDialogRef.current?.open();
        });
    }

    /**
     * @param tag The tag the form edits.
     *
     * @returns The owner the form asks for, or undefined when it leaves the owner as it is. The owner of a system or
     * set-list tag is not the form's to change, and only an administrator sees the field at all.
     */
    private ownerChange(tag: ITagInfo): ITagOwnerChange | undefined {
        const { formOwner } = this.state;

        if (TagManagerDialog.hasFixedOwner(tag) || formOwner === TagManagerDialog.ownerValue(tag)) {
            return undefined;
        }

        return this.formOwnerChange();
    }

    /**
     * @returns The owner the form picks, or undefined when the account that owns the tag is not known.
     */
    private formOwnerChange(): ITagOwnerChange | undefined {
        const { formOwner } = this.state;

        if (formOwner === userOwnerValue) {
            const user = this.props.dataModel.user;

            return user === undefined ? undefined : { userId: user.id };
        }

        return { groupId: PortableIds.parsePortableId(formOwner) };
    }

    /**
     * Creates the tag the form names or saves the changes to the open one.
     */
    private async saveForm(): Promise<void> {
        const { dataModel } = this.props;
        const { editingTagId, formName, formColorIndex, formShareIds } = this.state;

        const name = formName.trim();
        if (name.length === 0) {
            this.setState({ formMessage: Messages.text("tags.nameRequired") });

            return;
        }

        this.setState({ busy: true, formMessage: "" });

        const edited = this.state.tags.find((tag) => {
            return tag.id === editingTagId;
        });

        // For a set-list tag these groups are the audience of its list, which is where the tag's rights come from.
        const sharedGroupIds = Array.from(formShareIds);

        try {
            if (editingTagId === undefined) {
                const owner = this.formOwnerChange();
                if (owner === undefined) {
                    this.setState({ busy: false, formMessage: Messages.text("tags.creatorUnknown") });

                    return;
                }

                await dataModel.createTag(name, owner, formColorIndex, sharedGroupIds);
            } else {
                const owner = edited === undefined ? undefined : this.ownerChange(edited);

                await dataModel.updateTag(editingTagId, name, formColorIndex, sharedGroupIds, owner);
            }

            this.setState({ busy: false });
            this.formDialogRef.current?.close(false);
            await this.loadData();
        } catch (error) {
            this.setState({ busy: false, formMessage: (error as Error).message });
        }
    }

    /**
     * @param tag The tag to delete.
     */
    private async handleDelete(tag: ITagInfo): Promise<void> {
        const { dataModel } = this.props;

        const description = tag.setListId === undefined
            ? undefined
            : [Messages.text("tags.deleteWithSetList")];
        const closure = await this.confirmDialogRef.current?.show(
            Messages.format("tags.deleteQuestion", { tag: tag.name }),
            { accept: Messages.text("action.delete") },
            Messages.text("tags.deleteTitle"),
            description,
            undefined,
            true,
        );

        if (closure !== DialogResponseClosure.Accept) {
            return;
        }

        try {
            await dataModel.deleteTag(tag.id);
            await this.loadData();
        } catch (error) {
            this.setState({ errorMessage: (error as Error).message });
        }
    }

    private handleAddClick = (): void => {
        this.openForm();
    };

    private handleCloseClick = (): void => {
        this.dialogRef.current?.close(true);
    };

    private handleFormCancel = (): void => {
        this.formDialogRef.current?.close(true);
    };

    /**
     * Runs when the form closed itself, which Escape and a press beside it do. It drops what the form held, so the
     * next tag starts from an empty state.
     */
    private handleFormClosed = (): void => {
        this.setState({
            editingTagId: undefined,
            formMessage: "",
            busy: false,
        });
    };

    private handleNameChange = (event: InputEvent): void => {
        this.setState({ formName: (event.currentTarget as HTMLInputElement).value, formMessage: "" });
    };

    private handleShareAdd = (completion: ITagCompletion): void => {
        const { formShareIds } = this.state;

        const tagId = completion.tagId;
        if (tagId === undefined) {
            return;
        }

        // The text only narrows the picker, so it goes once the group joined the field.
        const next = new Set(formShareIds);
        next.add(tagId);
        this.setState({ formShareIds: next, formShareText: "" });
    };

    private handleShareRemove = (tagId: PortableId): void => {
        const { formShareIds } = this.state;

        const next = new Set(formShareIds);
        next.delete(tagId);
        this.setState({ formShareIds: next });
    };

    private handleShareTextChange = (text: string): void => {
        this.setState({ formShareText: text });
    };
}
