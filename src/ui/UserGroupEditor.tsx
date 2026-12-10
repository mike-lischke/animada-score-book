/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { ComponentChild, createRef } from "preact";

import { Button } from "../components/ui/framework/Button.js";
import { UIIcon } from "../components/ui/framework/UIIcon.js";
import { ComboBox, type IComboBoxOption } from "../components/ui/framework/ComboBox.js";
import { Container } from "../components/ui/framework/Container.js";
import { Dialog, DialogResponseClosure } from "../components/ui/framework/Dialog.js";
import { Icon } from "../components/ui/framework/Icon.js";
import { Input } from "../components/ui/framework/Input.js";
import { Label } from "../components/ui/framework/Label.js";
import { TagInput } from "../components/ui/framework/TagInput.js";
import { ChildAlignment, Orientation } from "../components/ui/framework/ui-types.js";
import { UIComponent, type ICommonUIProperties } from "../components/ui/framework/UIComponent.js";
import { ConfirmDialog } from "../components/ui/composites/ConfirmDialog.js";
import { NotificationCenter } from "../components/ui/NotificationCenter/NotificationCenter.js";
import type { IGroupMember, IGroupRow, IUserRow, ScoreBookDataModel } from "../core/ScoreBookDataModel.js";
import { Messages } from "../i18n/Messages.js";
import type { PortableId } from "../supplement/PortableIds.js";

enum EditorMode {
    None,
    Create,
    Edit,
    ResetPassword,
    ManageGroup,
    CreateGroup,
}

/** The group every score and instrument is shared with. Nobody administers it and it cannot be edited. */
const worldGroupName = "World";

/** The group that may manage the installation. Its members hold every right anyway, so it carries no administrator. */
const adminsGroupName = "Admins";

/** The groups the installation owns itself. Neither carries an administrator, and nobody can give it one. */
const builtInGroupNames = [adminsGroupName, worldGroupName];

const isBuiltInGroup = (name: string): boolean => {
    return builtInGroupNames.includes(name);
};

interface IUserGroupEditorProperties extends ICommonUIProperties {
    dataModel: ScoreBookDataModel;

    /** When false, only shows the groups the current user belongs to. Hides the Users section. Default true. */
    showUsers?: boolean;
}

interface IUserGroupEditorState {
    users: IUserRow[];
    groups: IGroupRow[];

    /** Which editor mode is active. */
    editorMode: EditorMode;

    /** The user being edited / reset, if any. */
    editingUserId?: PortableId;

    /** The group being edited, if any. */
    editingGroupId?: PortableId;

    /** Form fields for group management. */
    formGroupName: string;
    formGroupPassword: string;
    formGroupAdminId?: PortableId;
    formAddMemberId?: PortableId;

    /** Members of the group currently being edited. */
    editingGroupMembers: IGroupMember[];

    /** Error message shown inside the group form. */
    formErrorMessage: string;

    errorMessage: string;
    loading: boolean;

    /** Form fields. */
    formEmail: string;
    formDisplayName: string;
    formPassword: string;

    /** Group IDs the edited/created user should belong to. */
    formGroupIds: Set<PortableId>;

    /** The text the membership field holds beside its group pills, which narrows the picker. */
    formGroupText: string;
}

export class UserGroupEditor extends UIComponent<IUserGroupEditorProperties, IUserGroupEditorState> {
    private dialogRef = createRef<Dialog | null>();

    /** The form that creates, edits or resets an account, which is a dialog of its own over the list. */
    private userDialogRef = createRef<Dialog | null>();

    /** The form that creates a group or manages the active one, also a dialog of its own over the list. */
    private groupDialogRef = createRef<Dialog | null>();
    private confirmDialogRef = createRef<ConfirmDialog | null>();

    public constructor(props: IUserGroupEditorProperties) {
        super(props);

        this.state = {
            users: [],
            groups: [],
            editorMode: EditorMode.None,
            editingUserId: undefined,
            editingGroupId: undefined,
            formGroupName: "",
            formGroupPassword: "",
            formGroupAdminId: undefined,
            formAddMemberId: undefined,
            editingGroupMembers: [],
            formErrorMessage: "",
            errorMessage: "",
            loading: false,
            formEmail: "",
            formDisplayName: "",
            formPassword: "",
            formGroupIds: new Set(),
            formGroupText: "",
        };
    }

    public open(): void {
        this.setState({
            editorMode: EditorMode.None,
            editingUserId: undefined,
            editingGroupId: undefined,
            formGroupName: "",
            formGroupPassword: "",
            formGroupAdminId: undefined,
            formAddMemberId: undefined,
            editingGroupMembers: [],
            errorMessage: "",
            formEmail: "",
            formDisplayName: "",
            formPassword: "",
            formGroupIds: new Set(),
            formGroupText: "",
        }, () => {
            this.dialogRef.current?.open();
            void this.loadData();
        });
    }

    public render(): ComponentChild {
        const { errorMessage, loading } = this.state;
        const { showUsers } = this.props;
        const isFullAdmin = showUsers !== false;

        // Both editors are dialogs of their own, which the rows and the add buttons open by reference.
        const actions: ComponentChild[] = [
            <Button key="close" caption={Messages.text("action.close")} onClick={this.handleCloseDialog} />,
        ];

        const usersCard = this.renderUsersCard();
        const groupsCard = this.renderGroupsCard();

        let content: ComponentChild;
        if (loading) {
            content = <Label className="users-groups-loading" caption={Messages.text("common.loading")} />;
        } else {
            content = (
                <>
                    {usersCard}
                    {groupsCard}
                </>
            );
        }

        return (
            <>
                <ConfirmDialog ref={this.confirmDialogRef} />
                {this.renderGroupEditor()}
                <Dialog
                    ref={this.dialogRef}
                    id="userGroupEditorDialog"
                    className="users-groups-dialog"
                    ariaLabel={isFullAdmin
                        ? Messages.text("admin.usersAndGroups")
                        : Messages.text("admin.myGroups")}
                    header={this.renderHeader()}
                    closeOnBackdropClick={true}
                    onClose={this.handleClose}
                    actions={actions}
                >
                    <Container
                        className="users-groups-body"
                        orientation={Orientation.TopDown}
                        crossAlignment={ChildAlignment.Stretch}
                    >
                        {this.renderError(errorMessage)}
                        {content}
                    </Container>
                </Dialog>
                {this.renderUserEditor()}
            </>
        );
    }

    /**
     * @param user The account whose initials the avatar shows.
     *
     * @returns Up to two initials of the display name, or of the address when the name has none.
     */
    /**
     * @param user The account whose initials a row or an avatar shows.
     *
     * @returns The initials of the first two words of the name, or of the address when it has none.
     */
    private static initialsOf(user: Pick<IUserRow, "displayName" | "email">): string {
        const words = user.displayName.split(/\s+/).filter((word) => {
            return word.length > 0;
        });

        if (words.length === 0) {
            return user.email.slice(0, 2).toUpperCase();
        }

        return words.slice(0, 2).map((word) => {
            return word[0];
        }).join("").toUpperCase();
    }

    /**
     * @returns The header of the dialog frame: the mark, the title with its subtitle and the close button.
     */
    private renderHeader(): ComponentChild {
        const { showUsers } = this.props;
        const isFullAdmin = showUsers !== false;
        const title = isFullAdmin
            ? Messages.text("admin.usersAndGroups")
            : Messages.text("admin.myGroups");
        const subtitle = isFullAdmin
            ? Messages.text("admin.usersSubtitle")
            : Messages.text("admin.groupsSubtitle");

        return (
            <Container className="users-groups-header" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Container className="dialog-mark" orientation={Orientation.LeftToRight}
                    mainAlignment={ChildAlignment.Center} crossAlignment={ChildAlignment.Center}>
                    <Icon src={UIIcon.Organization} />
                </Container>
                <Container className="users-groups-header-text" orientation={Orientation.TopDown}>
                    <Label className="users-groups-title" caption={title} />
                    <Label className="users-groups-subtitle" caption={subtitle} />
                </Container>
                <Container className="users-groups-header-close" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Button className="dialog-close" imageOnly={true} title={Messages.text("action.close")}
                        onClick={this.handleCloseDialog}>
                        <Icon src={UIIcon.Close} />
                    </Button>
                </Container>
            </Container>
        );
    }

    /**
     * @param message The message a failed load left behind.
     *
     * @returns The message as the alert a dialog body carries, or nothing while there is no message.
     */
    private renderError(message: string): ComponentChild {
        if (message === "") {
            return undefined;
        }

        return (
            <Container className="users-groups-alert" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Icon src={UIIcon.Error} />
                <Label className="users-groups-alert-text" caption={message} wrap={true} />
            </Container>
        );
    }

    /**
     * @returns The card that lists the accounts of the installation, or nothing in the My Groups view, which has no
     * business with accounts.
     */
    private renderUsersCard(): ComponentChild {
        const { users } = this.state;
        const { showUsers } = this.props;

        if (showUsers === false) {
            return undefined;
        }

        let rows: ComponentChild;
        if (users.length === 0) {
            rows = <Label className="users-groups-empty" caption={Messages.text("admin.noUsers")} />;
        } else {
            rows = users.map((user) => {
                return this.renderUserRow(user);
            });
        }

        const addButton = (
            <Button id="ug-add-user" className="users-groups-add" title={Messages.text("admin.addUser")}
                onClick={this.handleAddClick}>
                <Icon src={UIIcon.PersonAdd} />
                <span>{Messages.text("admin.addUser")}</span>
            </Button>
        );

        return (
            <Container className="dialog-section users-groups-card" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                {this.renderCardHeader(UIIcon.Account, Messages.text("admin.users"), String(users.length),
                    addButton)}
                {rows}
            </Container>
        );
    }

    /**
     * @returns The card that lists the groups. It is the whole dialog in the My Groups view.
     */
    private renderGroupsCard(): ComponentChild {
        const { groups } = this.state;
        const { showUsers } = this.props;

        let rows: ComponentChild;
        if (groups.length === 0) {
            rows = <Label className="users-groups-empty" caption={Messages.text("admin.noGroups")} />;
        } else {
            rows = groups.map((group) => {
                return this.renderGroupRow(group);
            });
        }

        const addButton = showUsers === false
            ? undefined
            : (
                <Button id="ug-add-group" className="users-groups-add users-groups-add-quiet"
                    title={Messages.text("admin.addGroup")}
                    onClick={this.handleAddGroupClick}>
                    <Icon src={UIIcon.GroupAdd} />
                    <span>{Messages.text("admin.addGroup")}</span>
                </Button>
            );

        return (
            <Container className="dialog-section users-groups-card" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                {this.renderCardHeader(UIIcon.Organization, Messages.text("admin.groups"), String(groups.length),
                    addButton)}
                {rows}
            </Container>
        );
    }

    /**
     * @param icon The glyph that names the section.
     * @param title The name of the section.
     * @param count How many entries the section lists, as the badge behind its title.
     * @param action The button that adds an entry, if the caller may add one.
     *
     * @returns The header row of a section card.
     */
    private renderCardHeader(icon: UIIcon, title: string, count: string, action: ComponentChild): ComponentChild {
        return (
            <Container className="users-groups-card-header" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Container className="users-groups-card-heading" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Icon src={icon} className="users-groups-card-icon" />
                    <Label className="users-groups-card-title" caption={title} />
                    <Label className="users-groups-count" caption={count} />
                </Container>
                {action}
            </Container>
        );
    }

    /**
     * A pending account shows an open avatar ring, the pending badge instead of nothing, and the way to send its
     * confirmation link again in place of the password reset a usable account gets.
     *
     * @param user The account the row shows.
     *
     * @returns The row of one account.
     */
    private renderUserRow(user: IUserRow): ComponentChild {
        // Only an explicit "not confirmed" is pending. A backend from before the state existed answers without the
        // field, and the row must not invent a pending account from what it does not know.
        const pending = user.emailVerified === false;
        const name = user.displayName || user.email;

        const avatar = this.generateFinalClassName(["users-groups-avatar",
            this.classFromProperty(pending, "users-groups-avatar-pending")]);

        const badges: ComponentChild[] = [];
        if (pending) {
            badges.push(this.renderPill("pending", "users-groups-pill-pending", UIIcon.MailUnread,
                Messages.text("admin.pendingVerification")));
        }

        if (user.isAdmin) {
            badges.push(this.renderPill("admin", "users-groups-pill-admin", UIIcon.VerifiedUser, "admin"));
        }

        let accountAction: ComponentChild;
        if (pending) {
            accountAction = this.renderRowButton(Messages.text("admin.resendVerification"), UIIcon.MailResend, () => {
                void this.handleResendVerification(user);
            });
        } else {
            accountAction = this.renderRowButton(Messages.text("admin.resetPassword"), UIIcon.Key, () => {
                this.handleResetPasswordClick(user);
            });
        }

        const editButton = this.renderRowButton(Messages.text("admin.editUser"), UIIcon.Edit, () => {
            void this.handleEditClick(user);
        });

        const deleteButton = this.renderRowButton(Messages.text("admin.deleteUser"), UIIcon.Trash, () => {
            void this.handleDeleteUser(user);
        }, true);

        return (
            <Container key={user.id} className="users-groups-row" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center} data-user-id={user.id}>
                <Container className="users-groups-lead" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Container className={avatar} orientation={Orientation.LeftToRight}
                        mainAlignment={ChildAlignment.Center} crossAlignment={ChildAlignment.Center}>
                        <Label caption={UserGroupEditor.initialsOf(user)} />
                    </Container>
                    <Container className="users-groups-text" orientation={Orientation.TopDown}>
                        <Label className="users-groups-name" caption={name} />
                        <Label className="users-groups-address" caption={user.email} />
                    </Container>
                </Container>
                <Container className="users-groups-row-end" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    {badges}
                    <Container className="users-groups-row-actions" orientation={Orientation.LeftToRight}
                        crossAlignment={ChildAlignment.Center}>
                        {editButton}
                        {accountAction}
                        {deleteButton}
                    </Container>
                </Container>
            </Container>
        );
    }

    /**
     * @param group The group the row shows.
     *
     * @returns The row of one group, with the administrator it carries and the actions the caller may run on it.
     */
    private renderGroupRow(group: IGroupRow): ComponentChild {
        const { dataModel, showUsers } = this.props;
        const isFullAdmin = showUsers !== false;
        const hasAdmin = group.adminName !== undefined && group.adminId !== null;

        let mark: UIIcon = UIIcon.Organization;
        if (group.name === adminsGroupName) {
            mark = UIIcon.Shield;
        } else if (group.name === worldGroupName) {
            mark = UIIcon.Globe;
        }

        // The World group belongs to everybody and the Admins group is the administration itself: neither carries an
        // administrator, and neither can be given one.
        let adminPill: ComponentChild;
        if (!isBuiltInGroup(group.name)) {
            adminPill = hasAdmin
                ? this.renderPill("admin", "users-groups-pill-admin", UIIcon.VerifiedUser, group.adminName ?? "")
                : this.renderPill("admin", "users-groups-pill-quiet", UIIcon.AccountOff,
                    Messages.text("admin.noAdmin"));
        }

        const lockIcon = group.hasPassword
            ? <Icon key="password" src={UIIcon.Lock} className="users-groups-lock"
                title={Messages.text("admin.sharedPasswordSet")} />
            : undefined;

        // A group administrator may manage that group without being an administrator of the installation.
        const canEdit = isFullAdmin || group.adminId === dataModel.user?.id;

        const editButton = canEdit && group.name !== worldGroupName
            ? this.renderRowButton(Messages.text("admin.editGroup"), UIIcon.Edit, () => {
                void this.handleEditGroupClick(group);
            })
            : undefined;

        const deleteButton = isFullAdmin && group.name !== "Admins"
            ? this.renderRowButton(Messages.text("admin.deleteGroup"), UIIcon.Trash, () => {
                void this.handleDeleteGroup(group);
            }, true)
            : undefined;

        return (
            <Container key={group.id} className="users-groups-row" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center} data-group-id={group.id}>
                <Container className="users-groups-lead" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Container className="dialog-mark users-groups-group-mark" orientation={Orientation.LeftToRight}
                        mainAlignment={ChildAlignment.Center} crossAlignment={ChildAlignment.Center}>
                        <Icon src={mark} />
                    </Container>
                    <Container className="users-groups-group-line" orientation={Orientation.LeftToRight}
                        crossAlignment={ChildAlignment.Center}>
                        <Label className="users-groups-name" caption={group.name} />
                        {lockIcon}
                    </Container>
                </Container>
                <Container className="users-groups-row-end" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    {adminPill}
                    <Container className="users-groups-row-actions" orientation={Orientation.LeftToRight}
                        crossAlignment={ChildAlignment.Center}>
                        {editButton}
                        {deleteButton}
                    </Container>
                </Container>
            </Container>
        );
    }

    /**
     * @param key The key of the pill inside the row's element list.
     * @param className The pill's own class, which carries its colours.
     * @param icon The glyph that leads the pill.
     * @param caption The text of the pill.
     *
     * @returns A status pill as the rows of both cards show them.
     */
    private renderPill(key: string, className: string, icon: UIIcon, caption: string): ComponentChild {
        return (
            <Container key={key} className={this.generateFinalClassName(["users-groups-pill", className])}
                orientation={Orientation.LeftToRight} crossAlignment={ChildAlignment.Center}>
                <Icon src={icon} className="users-groups-pill-icon" />
                <Label caption={caption} />
            </Container>
        );
    }

    /**
     * @param title The tooltip, which is also the accessible name of the button.
     * @param icon The glyph the button shows.
     * @param action What the click runs; the callback receives the button, which a popup is placed on.
     * @param danger Whether the button is the one that removes the row's object, which shows in red on hover.
     *
     * @returns One of the square icon buttons a row ends with.
     */
    private renderRowButton(title: string, icon: UIIcon, action: (trigger: HTMLElement) => void,
        danger = false): ComponentChild {
        const className = this.generateFinalClassName(["users-groups-icon-button",
            this.classFromProperty(danger, "users-groups-icon-button-danger")]);

        return (
            <Button
                className={className}
                plain={true}
                imageOnly={true}
                ariaLabel={title}
                title={title}
                onClick={(e) => {
                    action(e.currentTarget as HTMLElement);
                }}
            >
                <Icon src={icon} />
            </Button>
        );
    }

    /**
     * @returns The dialog that creates a group or manages the active one. It stays mounted for the whole life of the
     * list, so a row opens it by reference and a close resets what it held.
     */
    private renderGroupEditor(): ComponentChild {
        const { editorMode, formErrorMessage, users, groups, editingGroupId, editingGroupMembers } = this.state;

        const isCreate = editorMode === EditorMode.CreateGroup;
        const group = groups.find((candidate) => {
            return candidate.id === editingGroupId;
        });
        const title = isCreate
            ? Messages.text("admin.createGroup")
            : Messages.format("admin.manageGroup", { name: group?.name ?? Messages.text("admin.group") });
        const subtitle = isCreate
            ? Messages.text("admin.createGroupSubtitle")
            : Messages.text("admin.editGroupSubtitle");

        let mark = UIIcon.Organization;
        if (group?.name === adminsGroupName) {
            mark = UIIcon.Shield;
        } else if (group?.name === worldGroupName) {
            mark = UIIcon.Globe;
        }

        // A built-in group is administered by its members as a whole, so there is nobody to name here.
        const offersAdmin = isCreate || group === undefined || !isBuiltInGroup(group.name);

        let nameField: ComponentChild;
        if (isCreate) {
            nameField = this.renderField(Messages.text("admin.name"), UIIcon.Edit,
                <Input className="dialog-field-input" placeholder={Messages.text("admin.groupNamePlaceholder")}
                    value={this.state.formGroupName}
                    style={{ paddingLeft: "34px", paddingRight: "10px" }} onChange={this.handleFormGroupNameChange} />);
        }

        const settings = (
            <Container className="dialog-section group-editor-card" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                {nameField}
                {offersAdmin ? this.renderGroupAdminField() : undefined}
                {this.renderField(Messages.text("admin.password"), UIIcon.Lock, this.renderGroupPasswordInput(),
                    Messages.text("admin.optionalSharedAccess"))}
            </Container>
        );

        let error: ComponentChild;
        if (formErrorMessage !== "") {
            error = (
                <Container className="dialog-alert" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Icon src={UIIcon.Error} />
                    <Label className="dialog-alert-text" caption={formErrorMessage} wrap={true} />
                </Container>
            );
        }

        const actions: ComponentChild[] = [
            <Button key="cancel" type="button" caption={Messages.text("action.cancel")}
                onClick={this.handleGroupCancel} />,
            this.renderSubmitButton(isCreate ? "Create" : "Save", () => {
                void (isCreate ? this.handleCreateGroup() : this.handleSaveGroup());
            }),
        ];

        return (
            <Dialog
                ref={this.groupDialogRef}
                id="groupEditorDialog"
                className="group-editor-dialog"
                ariaLabel={title}
                header={this.renderDialogHeader(mark, title, subtitle, this.handleGroupCancel)}
                closeOnBackdropClick={true}
                onClose={this.handleGroupEditorClosed}
                actions={actions}
            >
                <Container className="group-editor-body" orientation={Orientation.TopDown}
                    crossAlignment={ChildAlignment.Stretch}>
                    {error}
                    {settings}
                    {this.renderMembersCard(users, editingGroupMembers)}
                </Container>
            </Dialog>
        );
    }

    /**
     * @returns The field that names the administrator of the group, with the picker that changes it.
     */
    private renderGroupAdminField(): ComponentChild {
        const { users, formGroupAdminId } = this.state;

        const admin = users.find((user) => {
            return user.id === formGroupAdminId;
        });

        const status = admin === undefined
            ? this.renderBadge(UIIcon.AccountOff, Messages.text("admin.noneAssigned"), false)
            : this.renderBadge(UIIcon.VerifiedUser, admin.displayName || admin.email, true);

        const options: IComboBoxOption[] = [{
            id: "", caption: Messages.text("admin.noneNoAdmin"), icon: UIIcon.AccountOff,
        }, ...users.map((user) => {
            return { id: String(user.id), caption: user.displayName || user.email, description: user.email };
        })];

        return (
            <Container className="dialog-field" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                <Container className="dialog-field-head" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Label className="dialog-field-label" caption={Messages.text("admin.admin")} />
                    {status}
                </Container>
                <ComboBox label={Messages.text("admin.admin")} placeholder={Messages.text("admin.searchAdmin")}
                    icon={UIIcon.Search}
                    options={options} onClear={admin === undefined ? undefined : this.handleClearGroupAdmin}
                    onSelect={(option) => {
                        const picked = users.find((user) => {
                            return String(user.id) === option.id;
                        });

                        this.setState({ formGroupAdminId: picked?.id });
                    }} />
            </Container>
        );
    }

    /**
     * @param users The users the picker offers; those already in the group are left out of it.
     * @param members The members of the group.
     *
     * @returns The card that holds the picker and the list of members.
     */
    private renderMembersCard(users: IUserRow[], members: IGroupMember[]): ComponentChild {
        const memberIds = new Set(members.map((member) => {
            return String(member.id);
        }));

        const options: IComboBoxOption[] = users.filter((user) => {
            return !memberIds.has(String(user.id));
        }).map((user) => {
            return { id: String(user.id), caption: user.displayName || user.email, description: user.email };
        });

        let rows: ComponentChild;
        if (members.length === 0) {
            rows = <Label className="group-editor-empty" caption={Messages.text("admin.noMembers")} />;
        } else {
            rows = members.map((member) => {
                return this.renderMemberRow(member);
            });
        }

        return (
            <Container className="dialog-section group-editor-card group-editor-members"
                orientation={Orientation.TopDown} crossAlignment={ChildAlignment.Stretch}>
                <Container className="group-editor-card-head" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Icon src={UIIcon.Organization} className="group-editor-card-icon" />
                    <Label className="group-editor-card-title" caption={Messages.text("admin.members")} />
                    <Container className="dialog-badge" orientation={Orientation.LeftToRight}
                        mainAlignment={ChildAlignment.Center} crossAlignment={ChildAlignment.Center}>
                        <Label caption={String(members.length)} />
                    </Container>
                </Container>
                <Container className="group-editor-picker" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <ComboBox label={Messages.text("admin.addMember")}
                        placeholder={Messages.text("admin.searchMember")} icon={UIIcon.PersonAdd}
                        optionIcon={UIIcon.Add} options={options}
                        onSelect={(option) => {
                            const picked = users.find((user) => {
                                return String(user.id) === option.id;
                            });

                            if (picked !== undefined) {
                                this.handleAddMember(picked.id);
                            }
                        }} />
                </Container>
                {rows}
            </Container>
        );
    }

    /**
     * @param member The member the row shows.
     *
     * @returns One member, with their initials, their address and the button that takes them off the group.
     */
    private renderMemberRow(member: IGroupMember): ComponentChild {
        const name = member.displayName || member.email;

        return (
            <Container key={member.id} className="group-editor-member" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Container className="group-editor-avatar" orientation={Orientation.LeftToRight}
                    mainAlignment={ChildAlignment.Center} crossAlignment={ChildAlignment.Center}>
                    <Label caption={UserGroupEditor.initialsOf(member)} />
                </Container>
                <Container className="group-editor-member-text" orientation={Orientation.TopDown}>
                    <Label className="group-editor-member-name" caption={name} />
                    <Label className="group-editor-member-address" caption={member.email} />
                </Container>
                <Button className="dialog-icon-button dialog-icon-button-danger" imageOnly
                    title={Messages.format("admin.removeMember", { name })}
                    onClick={() => {
                        this.handleRemoveMember(member.id);
                    }}>
                    <Icon src={UIIcon.Close} />
                </Button>
            </Container>
        );
    }

    private renderGroupPasswordInput(): ComponentChild {
        return (
            <Input className="dialog-field-input" placeholder={Messages.text("admin.setSharedPassword")}
                password showPasswordToggle
                value={this.state.formGroupPassword} style={{ paddingLeft: "34px" }}
                onChange={this.handleFormGroupPasswordChange} />
        );
    }

    /**
     * @returns The dialog that creates, edits or resets an account and assigns its memberships. It stays mounted for
     * the whole life of the list, so a row opens it by reference and a close resets what it held.
     */
    private renderUserEditor(): ComponentChild {
        const { editorMode, formErrorMessage } = this.state;
        const isReset = editorMode === EditorMode.ResetPassword;
        const isEdit = editorMode === EditorMode.Edit;

        let header: ComponentChild;
        let fields: ComponentChild;
        let submit: ComponentChild;
        if (isReset) {
            header = this.renderDialogHeader(UIIcon.Key, Messages.text("admin.resetPasswordTitle"),
                Messages.text("admin.resetPasswordSubtitle"), this.handleUserEditorCancel);
            fields = this.renderField(Messages.text("admin.newPassword"), UIIcon.Lock,
                this.renderPasswordInput(Messages.text("admin.minSixCharacters")),
                Messages.text("admin.minSixCharacters"));
            submit = this.renderSubmitButton(Messages.text("admin.setPassword"), () => {
                void this.handleSave();
            });
        } else {
            const title = isEdit
                ? Messages.text("admin.editUserTitle")
                : Messages.text("admin.addUserTitle");
            const subtitle = isEdit
                ? Messages.text("admin.editUserSubtitle")
                : Messages.text("admin.addUserSubtitle");

            header = this.renderDialogHeader(isEdit ? UIIcon.Edit : UIIcon.PersonAdd, title, subtitle,
                this.handleUserEditorCancel);

            const email = this.renderField(Messages.text("admin.email"), UIIcon.Mail,
                <Input className="dialog-field-input" placeholder="name@example.com" value={this.state.formEmail}
                    style={{ paddingLeft: "34px", paddingRight: "10px" }} onChange={this.handleFormEmailChange} />);

            const name = this.renderField(Messages.text("admin.displayName"), UIIcon.Account,
                <Input className="dialog-field-input" placeholder={Messages.text("admin.displayName")}
                    value={this.state.formDisplayName}
                    style={{ paddingLeft: "34px", paddingRight: "10px" }}
                    onChange={this.handleFormDisplayNameChange} />);

            // A new account carries no password at all: the invitation mail asks its owner to choose one. An existing
            // account keeps its password unless a new one is typed here.
            let password: ComponentChild;
            let hint: ComponentChild;
            if (isEdit) {
                password = this.renderField(Messages.text("admin.newPassword"), UIIcon.Lock,
                    this.renderPasswordInput(Messages.text("admin.newPasswordPlaceholder")),
                    Messages.text("admin.keepPasswordHint"));
            } else {
                hint = (
                    <Label className="dialog-field-hint"
                        caption={Messages.text("admin.invitationNote")} />
                );
            }

            fields = (
                <>
                    {email}
                    {name}
                    {password}
                    {this.renderMembershipField()}
                    {hint}
                </>
            );

            const submitCaption = isEdit
                ? Messages.text("action.save")
                : Messages.text("action.create");
            submit = this.renderSubmitButton(submitCaption, () => {
                void this.handleSave();
            });
        }

        const actions: ComponentChild[] = [
            <Button key="cancel" type="button" caption={Messages.text("action.cancel")}
                onClick={this.handleUserEditorCancel} />,
            submit,
        ];

        let error: ComponentChild;
        if (formErrorMessage !== "") {
            error = (
                <Container className="dialog-alert" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Icon src={UIIcon.Error} />
                    <Label className="dialog-alert-text" caption={formErrorMessage} wrap={true} />
                </Container>
            );
        }

        return (
            <Dialog
                ref={this.userDialogRef}
                id="userEditorDialog"
                className="user-editor-dialog"
                ariaLabel={isReset
                    ? Messages.text("admin.resetPasswordTitle")
                    : (isEdit ? Messages.text("admin.editUserTitle") : Messages.text("admin.addUserTitle"))}
                header={header}
                closeOnBackdropClick={true}
                onClose={this.handleUserEditorClosed}
                actions={actions}
            >
                <Container className="user-editor-body" orientation={Orientation.TopDown}
                    crossAlignment={ChildAlignment.Stretch}>
                    {error}
                    <Container className="dialog-section user-editor-card" orientation={Orientation.TopDown}
                        crossAlignment={ChildAlignment.Stretch}>
                        {fields}
                    </Container>
                </Container>
            </Dialog>
        );
    }

    /**
     * @param icon The glyph the header mark shows.
     * @param title The title of the form.
     * @param subtitle The line below the title, which says what the form is for.
     * @param onClose What the close button of the header runs.
     *
     * @returns The header of a dialog form: mark, title with its subtitle and the close button.
     */
    private renderDialogHeader(icon: UIIcon, title: string, subtitle: string,
        onClose: () => void): ComponentChild {
        return (
            <Container className="dialog-header" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Container className="dialog-mark" orientation={Orientation.LeftToRight}
                    mainAlignment={ChildAlignment.Center} crossAlignment={ChildAlignment.Center}>
                    <Icon src={icon} />
                </Container>
                <Container className="dialog-header-text" orientation={Orientation.TopDown}>
                    <Label className="dialog-title" caption={title} />
                    <Label className="dialog-subtitle" caption={subtitle} />
                </Container>
                <Container className="dialog-header-close" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Button className="dialog-close" imageOnly={true} title={Messages.text("action.close")}
                        onClick={onClose}>
                        <Icon src={UIIcon.Close} />
                    </Button>
                </Container>
            </Container>
        );
    }

    /**
     * @param label The name of the field.
     * @param icon The glyph that leads the control.
     * @param control The input the field carries.
     * @param hint A note beside the label, which explains a rule the input enforces.
     *
     * @returns One labelled field of the form, with its glyph inside the control.
     */
    private renderField(label: string, icon: UIIcon, control: ComponentChild,
        hint?: string): ComponentChild {
        const hintLabel = hint === undefined
            ? undefined
            : <Label className="dialog-field-hint" caption={hint} />;

        return (
            <Container className="dialog-field" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                <Container className="dialog-field-head" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Label className="dialog-field-label" caption={label} />
                    {hintLabel}
                </Container>
                <Container className="dialog-field-control" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Icon src={icon} className="dialog-field-icon" />
                    {control}
                </Container>
            </Container>
        );
    }

    /**
     * @param icon The glyph the badge leads with.
     * @param caption The state the badge names.
     * @param accent Whether the badge names a value that is set rather than an empty one.
     *
     * @returns The small pill a dialog shows beside the name of a field.
     */
    private renderBadge(icon: UIIcon, caption: string, accent: boolean): ComponentChild {
        return (
            <Container className={this.generateFinalClassName([
                "dialog-badge", accent ? "dialog-badge-accent" : undefined,
            ])} orientation={Orientation.LeftToRight} crossAlignment={ChildAlignment.Center}>
                <Icon src={icon} />
                <Label caption={caption} />
            </Container>
        );
    }

    private renderPasswordInput(placeholder: string): ComponentChild {
        return (
            <Input className="dialog-field-input" placeholder={placeholder} password showPasswordToggle
                value={this.state.formPassword} style={{ paddingLeft: "34px" }}
                onChange={this.handleFormPasswordChange} />
        );
    }

    /**
     * @param caption The label of the button, which names what it does.
     * @param action What the click runs.
     *
     * @returns The button that submits a dialog form, which is also the one Enter presses.
     */
    private renderSubmitButton(caption: string, action: () => void): ComponentChild {
        return (
            <Button key="submit" type="button" isDefault={true} onClick={action}>
                <Icon src={UIIcon.Check} />
                <span>{caption}</span>
            </Button>
        );
    }

    /**
     * @returns The membership section: the groups the account carries as pills, a field that narrows the picker and
     * the picker itself, as the score filter offers its tags.
     */
    private renderMembershipField(): ComponentChild {
        const { groups, formGroupIds, formGroupText } = this.state;

        const selected = groups.filter((group) => {
            return formGroupIds.has(group.id);
        });

        const tags = selected.map((group) => {
            return { id: group.id, caption: group.name, colorIndex: group.colorIndex };
        });

        const completions = groups.filter((group) => {
            return !formGroupIds.has(group.id);
        }).map((group) => {
            return { caption: group.name, tagId: group.id };
        });

        const count = Messages.format("admin.selectedCount", { count: formGroupIds.size });

        return (
            <Container className="dialog-field user-editor-membership" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                <Container className="dialog-field-head" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Label className="dialog-field-label" caption={Messages.text("admin.groupMembership")} />
                    <Label className="dialog-field-count" caption={count} />
                </Container>
                <TagInput
                    id="userEditorGroups"
                    className="user-editor-groups"
                    tags={tags}
                    completions={completions}
                    removable
                    picker
                    inline
                    searchText={formGroupText}
                    placeholder={Messages.text("admin.findGroup")}
                    onAdd={(completion) => {
                        const tagId = completion.tagId;
                        if (tagId === undefined) {
                            return;
                        }

                        // The text only narrows the picker, so it goes once the group joined the field.
                        const next = new Set(formGroupIds);
                        next.add(tagId);
                        this.setState({ formGroupIds: next, formGroupText: "" });
                    }}
                    onRemove={(tagId) => {
                        const next = new Set(formGroupIds);
                        next.delete(tagId);
                        this.setState({ formGroupIds: next });
                    }}
                    onSearchTextChange={this.handleFormGroupTextChange}
                />
            </Container>
        );
    }

    private handleFormGroupTextChange = (text: string): void => {
        this.setState({ formGroupText: text });
    };

    private handleUserEditorCancel = (): void => {
        this.userDialogRef.current?.close(true);
    };

    /**
     * Drops what the form held, however it was left: the Cancel button, Escape, a click beside it or a finished save.
     */
    private handleUserEditorClosed = (): void => {
        this.setState({
            editorMode: EditorMode.None,
            editingUserId: undefined,
            formEmail: "",
            formDisplayName: "",
            formPassword: "",
            formGroupIds: new Set(),
            formGroupText: "",
            formErrorMessage: "",
        });
    };

    private async loadData(): Promise<void> {
        this.setState({ loading: true, errorMessage: "" });
        await Promise.all([this.loadUsers(), this.loadGroups()]);
        this.setState({ loading: false });
    }

    private async loadUsers(): Promise<void> {
        const { dataModel } = this.props;

        try {
            // The backend leaves the anonymous system account out: it is a permission reference, not a person.
            this.setState({ users: await dataModel.listUsers() });
        } catch (e) {
            this.setState({ errorMessage: (e as Error).message });
        }
    }

    private async loadGroups(): Promise<void> {
        const { dataModel, showUsers } = this.props;

        try {
            const groups = await dataModel.listGroups();

            // My Groups lists the memberships the backend reports with the session, not the administered groups.
            const memberIds = dataModel.user?.groupIds ?? [];
            const visibleGroups = showUsers === false
                ? groups.filter((group) => {
                    return memberIds.includes(group.id);
                })
                : groups;

            this.setState({ groups: visibleGroups });
        } catch (e) {
            this.setState({ errorMessage: (e as Error).message });
        }
    }

    private async loadUserGroupIds(userId: PortableId): Promise<Set<PortableId>> {
        const { dataModel } = this.props;
        const { groups } = this.state;
        const groupIds = new Set<PortableId>();

        for (const g of groups) {
            try {
                const members = await dataModel.listGroupMembers(g.id);

                if (members.some((m) => {
                    return m.id === userId;
                })) {
                    groupIds.add(g.id);
                }
            } catch {
                // Skip groups whose members cannot be loaded.
            }
        }

        return groupIds;
    }

    private handleAddClick = (): void => {
        this.setState({
            editorMode: EditorMode.Create,
            editingUserId: undefined,
            formEmail: "",
            formDisplayName: "",
            formPassword: "",
            formGroupIds: new Set(),
            formGroupText: "",
            formErrorMessage: "",
            errorMessage: "",
        }, () => {
            this.userDialogRef.current?.open();
        });
    };

    private handleEditClick = async (user: IUserRow): Promise<void> => {
        const groupIds = await this.loadUserGroupIds(user.id);

        this.setState({
            editorMode: EditorMode.Edit,
            editingUserId: user.id,
            formEmail: user.email,
            formDisplayName: user.displayName,
            formPassword: "",
            formGroupIds: groupIds,
            formGroupText: "",
            formErrorMessage: "",
            errorMessage: "",
        }, () => {
            this.userDialogRef.current?.open();
        });
    };

    private handleResetPasswordClick = (user: IUserRow): void => {
        this.setState({
            editorMode: EditorMode.ResetPassword,
            editingUserId: user.id,
            formEmail: user.email,
            formDisplayName: user.displayName,
            formPassword: "",
            formGroupText: "",
            formErrorMessage: "",
            errorMessage: "",
        }, () => {
            this.userDialogRef.current?.open();
        });
    };

    /**
     * Mails a fresh confirmation link to an account that has not confirmed its address yet. The link replaces any
     * earlier one, and the account stays pending until its owner opens it.
     *
     * @param user The account to send the link to.
     */
    private async handleResendVerification(user: IUserRow): Promise<void> {
        const { dataModel } = this.props;

        try {
            await dataModel.resendVerification(user.id);
            void NotificationCenter.showInfo({ key: "notice.confirmationMailSent", params: { email: user.email } });
        } catch (e) {
            void NotificationCenter.showError({
                key: "notice.unexpectedError",
                params: { detail: (e as Error).message },
            });
        }
    }

    private handleCloseDialog = (): void => {
        this.dialogRef.current?.close(true);
    };

    private handleEditGroupClick = async (group: IGroupRow): Promise<void> => {
        const { dataModel } = this.props;
        let members: IGroupMember[] = [];

        try {
            members = await dataModel.listGroupMembers(group.id);
        } catch {
            // Ignore — proceed without member info.
        }

        this.setState({
            editorMode: EditorMode.ManageGroup,
            editingGroupId: group.id,
            formGroupPassword: "",
            formGroupAdminId: group.adminId ?? undefined,
            formAddMemberId: undefined,
            editingGroupMembers: members,
            formErrorMessage: "",
            errorMessage: "",
        }, () => {
            this.groupDialogRef.current?.open();
        });
    };

    private handleAddGroupClick = (): void => {
        const { dataModel } = this.props;

        this.setState({
            editorMode: EditorMode.CreateGroup,
            formGroupName: "",
            formGroupPassword: "",
            formGroupAdminId: dataModel.user?.id,
            editingGroupMembers: [],
            formErrorMessage: "",
            errorMessage: "",
        }, () => {
            this.groupDialogRef.current?.open();
        });
    };

    private handleGroupCancel = (): void => {
        this.groupDialogRef.current?.close(true);
    };

    private handleClearGroupAdmin = (): void => {
        this.setState({ formGroupAdminId: undefined });
    };

    /**
     * Drops what the group form held, however it was left: the Cancel button, Escape, a click beside it or a save.
     */
    private handleGroupEditorClosed = (): void => {
        this.setState({
            editorMode: EditorMode.None,
            editingGroupId: undefined,
            formGroupName: "",
            formGroupPassword: "",
            formGroupAdminId: undefined,
            formAddMemberId: undefined,
            editingGroupMembers: [],
            formErrorMessage: "",
        });
    };

    private async handleDeleteGroup(group: IGroupRow): Promise<void> {
        const { dataModel } = this.props;

        let memberCount = 0;

        try {
            const members = await dataModel.listGroupMembers(group.id);
            memberCount = members.length;
        } catch {
            // Ignore — proceed without member info.
        }

        const description: string[] = [];

        if (group.hasPassword) {
            description.push(Messages.text("admin.passwordRemovalWarning"));
        }

        if (memberCount > 0) {
            description.push(Messages.format("admin.membersRemoved", { count: memberCount }));
        }

        const closure = await this.confirmDialogRef.current?.show(
            Messages.format("admin.deleteGroupQuestion", { name: group.name }),
            { accept: Messages.text("action.delete") },
            Messages.text("admin.deleteGroup"),
            description.length > 0 ? description : undefined,
            undefined,
            true,
        );

        if (closure !== DialogResponseClosure.Accept) {
            return;
        }

        try {
            await dataModel.deleteGroup(group.id);
            void NotificationCenter.showInfo({ key: "notice.groupDeleted", params: { group: group.name } });
        } catch (e) {
            this.setState({ errorMessage: (e as Error).message });

            return;
        }

        await this.loadGroups();
    }

    private handleFormGroupPasswordChange = (e: Event, props: { value?: string; }): void => {
        this.setState({ formGroupPassword: props.value ?? "" });
    };

    private handleFormGroupNameChange = (e: Event, props: { value?: string; }): void => {
        this.setState({ formGroupName: props.value ?? "" });
    };

    private handleAddMember = (userId: PortableId): void => {
        const { editingGroupMembers, users } = this.state;
        const user = users.find((u) => {
            return u.id === userId;
        });

        if (!user || editingGroupMembers.some((m) => {
            return m.id === userId;
        })) {
            return;
        }

        this.setState({
            editingGroupMembers: [...editingGroupMembers, {
                id: user.id,
                email: user.email,
                displayName: user.displayName,
            }],
        });
    };

    private handleRemoveMember = (userId: PortableId): void => {
        const { editingGroupMembers } = this.state;

        this.setState({
            editingGroupMembers: editingGroupMembers.filter((m) => {
                return m.id !== userId;
            }),
        });
    };

    private async handleCreateGroup(): Promise<void> {
        const { formGroupName, formGroupPassword, formGroupAdminId, editingGroupMembers } = this.state;
        const { dataModel } = this.props;

        const name = formGroupName.trim();

        if (!name) {
            this.setState({ formErrorMessage: Messages.text("admin.groupNameRequired") });

            return;
        }

        try {
            const result = await dataModel.createGroup(name, "", undefined, formGroupPassword || undefined,
                formGroupAdminId);

            for (const m of editingGroupMembers) {
                await dataModel.addUserToGroup(m.id, result.id);
            }
        } catch (e) {
            this.setState({ formErrorMessage: (e as Error).message });

            return;
        }

        this.groupDialogRef.current?.close(false);
        this.setState({
            editorMode: EditorMode.None,
            formGroupName: "",
            formGroupPassword: "",
            formGroupAdminId: undefined,
            formErrorMessage: "",
        });

        await this.loadGroups();
        void NotificationCenter.showInfo({ key: "notice.groupCreated", params: { group: name } });
    }

    private async handleSaveGroup(): Promise<void> {
        const { editingGroupId, formGroupPassword, formGroupAdminId, editingGroupMembers, groups } = this.state;
        const { dataModel } = this.props;
        if (editingGroupId === undefined) {
            this.setState({ formErrorMessage: Messages.text("admin.noGroupSelected") });

            return;
        }

        const group = groups.find((g) => {
            return g.id === editingGroupId;
        });

        try {
            await dataModel.updateGroup(editingGroupId, {
                password: formGroupPassword || null,
                adminId: formGroupAdminId ?? null,
            });

            // Sync members: load current members, compute diff, apply changes.
            const currentMembers = await dataModel.listGroupMembers(editingGroupId);
            const currentIds = new Set(currentMembers.map((m) => {
                return m.id;
            }));
            const newIds = new Set(editingGroupMembers.map((m) => {
                return m.id;
            }));

            for (const m of currentMembers) {
                if (!newIds.has(m.id)) {
                    await dataModel.removeUserFromGroup(m.id, editingGroupId);
                }
            }

            for (const m of editingGroupMembers) {
                if (!currentIds.has(m.id)) {
                    await dataModel.addUserToGroup(m.id, editingGroupId);
                }
            }
        } catch (e) {
            this.setState({ formErrorMessage: (e as Error).message });

            return;
        }

        this.groupDialogRef.current?.close(false);
        this.setState({
            editorMode: EditorMode.None,
            editingGroupId: undefined,
            formGroupPassword: "",
            formGroupAdminId: undefined,
            formErrorMessage: "",
            errorMessage: ""
        });
        await this.loadGroups();
        void NotificationCenter.showInfo({
            key: "notice.groupUpdated",
            params: { group: group?.name ?? editingGroupId },
        });
    }

    private async handleSave(): Promise<void> {
        const {
            users, editorMode, editingUserId, formEmail, formDisplayName, formPassword, formGroupIds
        } = this.state;

        const email = formEmail.trim().toLowerCase();
        const displayName = formDisplayName.trim();

        const { dataModel } = this.props;

        if (editorMode === EditorMode.ResetPassword) {
            if (editingUserId === undefined) {
                this.setState({ formErrorMessage: Messages.text("admin.noUserSelected") });

                return;
            }

            if (!formPassword || formPassword.length < 6) {
                this.setState({ formErrorMessage: Messages.text("admin.passwordTooShort") });

                return;
            }

            try {
                await dataModel.updateUser(editingUserId, { password: formPassword });
                const targetUser = users.find((u) => {
                    return u.id === editingUserId;
                });
                void NotificationCenter.showInfo({
                    key: "notice.passwordReset",
                    params: { email: targetUser?.email ?? editingUserId },
                });
                this.userDialogRef.current?.close(false);
            } catch (e) {
                this.setState({ formErrorMessage: (e as Error).message });
            }

            return;
        }

        if (!email) {
            this.setState({ formErrorMessage: Messages.text("admin.emailRequired") });

            return;
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            this.setState({ formErrorMessage: Messages.text("admin.invalidEmail") });

            return;
        }

        if (editorMode === EditorMode.Create) {
            try {
                const newId = await dataModel.createUser(email, displayName || email);

                for (const groupId of formGroupIds) {
                    await dataModel.addUserToGroup(newId, groupId);
                }

                void NotificationCenter.showInfo({ key: "notice.activationMailSent", params: { email } });
                this.userDialogRef.current?.close(false);
            } catch (e) {
                this.setState({ formErrorMessage: (e as Error).message });

                return;
            }
        } else {
            if (editingUserId === undefined) {
                this.setState({ formErrorMessage: Messages.text("admin.noUserSelected") });

                return;
            }

            // An empty field keeps the password the account already has.
            if (formPassword !== "" && formPassword.length < 6) {
                this.setState({ formErrorMessage: Messages.format("error.passwordTooShort", { min: 6 }) });

                return;
            }

            try {
                await dataModel.updateUser(editingUserId, {
                    displayName: displayName || email,
                    password: formPassword === "" ? undefined : formPassword,
                });

                const currentIds = await this.loadUserGroupIds(editingUserId);

                for (const gid of currentIds) {
                    if (!formGroupIds.has(gid)) {
                        await dataModel.removeUserFromGroup(editingUserId, gid);
                    }
                }

                for (const gid of formGroupIds) {
                    if (!currentIds.has(gid)) {
                        await dataModel.addUserToGroup(editingUserId, gid);
                    }
                }

                void NotificationCenter.showInfo({
                    key: "notice.userUpdated",
                    params: { user: displayName || email },
                });
                this.userDialogRef.current?.close(false);
            } catch (e) {
                this.setState({ formErrorMessage: (e as Error).message });

                return;
            }
        }

        await this.loadUsers();
        await this.loadGroups();
    }

    private async handleDeleteUser(user: IUserRow): Promise<void> {
        const { dataModel } = this.props;
        const currentUser = dataModel.user;
        const isSelf = currentUser?.id === user.id;

        const description: string[] = [];

        if (isSelf) {
            description.push(Messages.text("admin.ownAccountWarning"));
        }

        const closure = await this.confirmDialogRef.current?.show(
            Messages.format("admin.deleteUserQuestion", { name: user.displayName || user.email }),
            { accept: Messages.text("action.delete") },
            Messages.text("admin.deleteUserTitle"),
            description.length > 0 ? description : undefined,
            undefined,
            true,
        );

        if (closure !== DialogResponseClosure.Accept) {
            return;
        }

        try {
            await dataModel.deleteUser(user.id);
            void NotificationCenter.showInfo({
                key: "notice.userDeleted",
                params: { user: user.displayName || user.email },
            });
        } catch (e) {
            this.setState({ errorMessage: (e as Error).message });

            return;
        }

        if (isSelf) {
            this.dialogRef.current?.close(true);
            await new Promise((resolve) => {
                setTimeout(resolve, 0);
            });
            dataModel.reset();

            return;
        }

        await this.loadUsers();
    }

    private handleFormEmailChange = (e: InputEvent): void => {
        const target = e.target as HTMLInputElement;
        this.setState({ formEmail: target.value });
    };

    private handleFormDisplayNameChange = (e: InputEvent): void => {
        const target = e.target as HTMLInputElement;
        this.setState({ formDisplayName: target.value });
    };

    private handleFormPasswordChange = (e: InputEvent): void => {
        const target = e.target as HTMLInputElement;
        this.setState({ formPassword: target.value });
    };

    private handleClose = (): void => {
        // Nothing special on close.
    };
}
