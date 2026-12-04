/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { ComponentChild, createRef } from "preact";

import { Button } from "../components/ui/framework/Button.js";
import { UIIcon } from "../components/ui/framework/UIIcon.js";
import { Container } from "../components/ui/framework/Container.js";
import { Dialog, DialogResponseClosure } from "../components/ui/framework/Dialog.js";
import { Dropdown, type IDropdownItem } from "../components/ui/framework/Dropdown.js";
import { Icon } from "../components/ui/framework/Icon.js";
import { Input } from "../components/ui/framework/Input.js";
import { Label } from "../components/ui/framework/Label.js";
import { TagInput } from "../components/ui/framework/TagInput.js";
import { ChildAlignment, Orientation } from "../components/ui/framework/ui-types.js";
import { UIComponent, ComponentPlacement, type ICommonUIProperties } from "../components/ui/framework/UIComponent.js";
import { ConfirmDialog } from "../components/ui/composites/ConfirmDialog.js";
import { Popup } from "../components/ui/framework/Popup.js";
import { NotificationCenter } from "../components/ui/NotificationCenter/NotificationCenter.js";
import type { IGroupMember, IGroupRow, IUserRow, ScoreBookDataModel } from "../core/ScoreBookDataModel.js";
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
    formMemberFilter: string;

    /** Members of the group currently being edited. */
    editingGroupMembers: IGroupMember[];

    /** Error message shown inside the editor popup. */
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
    private confirmDialogRef = createRef<ConfirmDialog | null>();
    private popupRef = createRef<Popup | null>();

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
            formMemberFilter: "",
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
            formMemberFilter: "",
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
        const { editorMode, errorMessage, loading } = this.state;
        const { showUsers } = this.props;
        const isFullAdmin = showUsers !== false;

        // The group forms stay with the button that opened them; the account form is a dialog of its own.
        const groupEditing = editorMode === EditorMode.ManageGroup || editorMode === EditorMode.CreateGroup;

        const actions: ComponentChild[] = [
            <Button key="close" caption="Close" onClick={this.handleCloseDialog} />,
        ];

        const usersCard = this.renderUsersCard();
        const groupsCard = this.renderGroupsCard();

        let content: ComponentChild;
        if (loading) {
            content = <Label className="users-groups-loading" caption="Loading…" />;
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
                <Popup
                    ref={this.popupRef}
                    showArrow={true}
                    focusOnOpen
                    placement={ComponentPlacement.TopCenter}
                >
                    {groupEditing && this.renderGroupEditorForm()}
                </Popup>
                <Dialog
                    ref={this.dialogRef}
                    id="userGroupEditorDialog"
                    className="users-groups-dialog"
                    ariaLabel={isFullAdmin ? "Users & Groups" : "My Groups"}
                    caption={this.renderHeader()}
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
    private static initialsOf(user: IUserRow): string {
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
        const title = isFullAdmin ? "Users & Groups" : "My Groups";
        const subtitle = isFullAdmin
            ? "Manage accounts, roles, and access groups"
            : "The groups you belong to";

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
                    <Button className="dialog-close" imageOnly={true} title="Close" onClick={this.handleCloseDialog}>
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
            rows = <Label className="users-groups-empty" caption="No users found." />;
        } else {
            rows = users.map((user) => {
                return this.renderUserRow(user);
            });
        }

        const addButton = (
            <Button id="ug-add-user" className="users-groups-add" title="Add user" onClick={this.handleAddClick}>
                <Icon src={UIIcon.PersonAdd} />
                <span>Add user</span>
            </Button>
        );

        return (
            <Container className="dialog-section users-groups-card" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                {this.renderCardHeader(UIIcon.Account, "Users", String(users.length), addButton)}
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
            rows = <Label className="users-groups-empty" caption="No groups found." />;
        } else {
            rows = groups.map((group) => {
                return this.renderGroupRow(group);
            });
        }

        const addButton = showUsers === false
            ? undefined
            : (
                <Button id="ug-add-group" className="users-groups-add users-groups-add-quiet" title="Add group"
                    onClick={this.handleAddGroupClick}>
                    <Icon src={UIIcon.GroupAdd} />
                    <span>Add group</span>
                </Button>
            );

        return (
            <Container className="dialog-section users-groups-card" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                {this.renderCardHeader(UIIcon.Organization, "Groups", String(groups.length), addButton)}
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
                "Pending verification"));
        }

        if (user.isAdmin) {
            badges.push(this.renderPill("admin", "users-groups-pill-admin", UIIcon.VerifiedUser, "admin"));
        }

        let accountAction: ComponentChild;
        if (pending) {
            accountAction = this.renderRowButton("Resend verification email", UIIcon.MailResend, () => {
                void this.handleResendVerification(user);
            });
        } else {
            accountAction = this.renderRowButton("Reset password", UIIcon.Key, () => {
                this.handleResetPasswordClick(user);
            });
        }

        const editButton = this.renderRowButton("Edit user", UIIcon.Edit, () => {
            void this.handleEditClick(user);
        });

        const deleteButton = this.renderRowButton("Delete user", UIIcon.Trash, () => {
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
                : this.renderPill("admin", "users-groups-pill-quiet", UIIcon.AccountOff, "No admin");
        }

        const lockIcon = group.hasPassword
            ? <Icon key="password" src={UIIcon.Lock} className="users-groups-lock" title="Shared password set" />
            : undefined;

        // A group administrator may manage that group without being an administrator of the installation.
        const canEdit = isFullAdmin || group.adminId === dataModel.user?.id;

        const editButton = canEdit && group.name !== worldGroupName
            ? this.renderRowButton("Edit Group", UIIcon.Edit, (trigger) => {
                void this.handleEditGroupClick(group, trigger);
            })
            : undefined;

        const deleteButton = isFullAdmin && group.name !== "Admins"
            ? this.renderRowButton("Delete Group", UIIcon.Trash, () => {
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
     * @returns The popup content that creates a group or manages the active one, with its members.
     */
    private renderGroupEditorForm(): ComponentChild {
        const { editorMode, formGroupName, formGroupPassword, formGroupAdminId, formMemberFilter, formErrorMessage,
            users, groups, editingGroupId, editingGroupMembers } = this.state;

        if (editorMode === EditorMode.ManageGroup || editorMode === EditorMode.CreateGroup) {
            const isCreate = editorMode === EditorMode.CreateGroup;
            const group = groups.find((g) => {
                return g.id === editingGroupId;
            });
            const title = isCreate ? "Create Group" : `Manage ${group?.name ?? "Group"}`;

            const adminItems: IDropdownItem[] = [
                {
                    label: "None",
                    onClick: () => {
                        this.setState({ formGroupAdminId: undefined });
                    },
                },
            ];

            for (const u of users) {
                adminItems.push({
                    label: `${u.displayName || u.email} <${u.email}>`,
                    onClick: () => {
                        this.setState({ formGroupAdminId: u.id });
                    },
                });
            }

            const selectedAdmin = formGroupAdminId
                ? users.find((u) => {
                    return u.id === formGroupAdminId;
                })
                : undefined;
            const adminCaption = selectedAdmin
                ? `${selectedAdmin.displayName || selectedAdmin.email} <${selectedAdmin.email}>`
                : "None";

            const existingIds = new Set(editingGroupMembers.map((m) => {
                return m.id;
            }));
            const filter = formMemberFilter.toLowerCase();
            const availableUsers = users.filter((u) => {
                if (existingIds.has(u.id)) {
                    return false;
                }

                if (!filter) {
                    return true;
                }

                return u.email.toLowerCase().includes(filter)
                    || u.displayName.toLowerCase().includes(filter);
            });
            const addMemberItems: IDropdownItem[] = availableUsers.map((u) => {
                return {
                    label: `${u.displayName || u.email} <${u.email}>`,
                    onClick: () => {
                        this.handleAddMember(u.id);
                    },
                };
            });
            const addCaption = addMemberItems.length > 0 ? "+" : "No users available";

            // A built-in group is administered by its members as a whole, so there is nobody to name here.
            let adminRow: ComponentChild;
            if (isCreate || group === undefined || !isBuiltInGroup(group.name)) {
                adminRow = (
                    <Container
                        className="form-row"
                        orientation={Orientation.LeftToRight}
                        mainAlignment={ChildAlignment.SpaceBetween}
                        crossAlignment={ChildAlignment.Center}
                    >
                        <Label className="form-row-label" caption="Admin" />
                        <div style={{ flex: 1 }}>
                            <Dropdown
                                caption={adminCaption}
                                items={adminItems}
                                selectedItem={adminCaption}
                                closeOnSelect
                                style={{ width: "100%" }}
                            />
                        </div>
                    </Container>
                );
            }

            return (
                <>
                    <Container
                        className="font-bold text-lg"
                        orientation={Orientation.LeftToRight}
                        crossAlignment={ChildAlignment.Center}
                    >
                        <Icon src={UIIcon.Organization} style={{ fontSize: "24px", marginRight: "8px" }} />
                        {title}
                    </Container>

                    {formErrorMessage && (
                        <Container className="form-row">
                            <Label
                                caption={formErrorMessage}
                                className="text-error text-sm"
                            />
                        </Container>
                    )}

                    <Container className="form-card" orientation={Orientation.TopDown}>
                        {isCreate && (
                            <Container
                                className="form-row"
                                orientation={Orientation.LeftToRight}
                                mainAlignment={ChildAlignment.SpaceBetween}
                                crossAlignment={ChildAlignment.Center}
                            >
                                <Label className="form-row-label" caption="Name" />
                                <Input
                                    placeholder="Group name"
                                    value={formGroupName}
                                    onChange={this.handleFormGroupNameChange}
                                />
                            </Container>
                        )}

                        {adminRow}

                        <Container
                            className="form-row"
                            orientation={Orientation.LeftToRight}
                            mainAlignment={ChildAlignment.SpaceBetween}
                            crossAlignment={ChildAlignment.Center}
                        >
                            <Label className="form-row-label" caption="Password" />
                            <Input
                                placeholder={isCreate ? "Optional shared password" : "Set shared password"}
                                password
                                showPasswordToggle
                                value={formGroupPassword}
                                onChange={this.handleFormGroupPasswordChange}
                            />
                        </Container>
                    </Container>

                    <Container className="form-card" orientation={Orientation.TopDown}>
                        <>
                            <Container
                                className="form-row"
                                orientation={Orientation.LeftToRight}
                                mainAlignment={ChildAlignment.SpaceBetween}
                                crossAlignment={ChildAlignment.Center}
                            >
                                <Label className="form-row-heading" caption="Members" />
                                {addMemberItems.length > 0 && (
                                    <Dropdown
                                        caption={addCaption}
                                        items={addMemberItems}
                                        selectedItem={addCaption}
                                        closeOnSelect
                                    />
                                )}
                            </Container>

                            <Container
                                className="form-row"
                                orientation={Orientation.LeftToRight}
                                crossAlignment={ChildAlignment.Center}
                            >
                                <Input
                                    placeholder="Filter users…"
                                    value={formMemberFilter}
                                    onChange={this.handleFormMemberFilterChange}
                                />
                            </Container>

                            {editingGroupMembers.length === 0 ? (
                                <Container className="form-row">
                                    <Label className="text-xs text-base-content/50" caption="No members." />
                                </Container>
                            ) : (
                                editingGroupMembers
                                    .filter((m) => {
                                        if (!formMemberFilter) {
                                            return true;
                                        }

                                        const f = formMemberFilter.toLowerCase();

                                        return m.email.toLowerCase().includes(f)
                                            || m.displayName.toLowerCase().includes(f);
                                    })
                                    .map((m) => {
                                        return (
                                            <Container
                                                key={m.id}
                                                className="form-row"
                                                orientation={Orientation.LeftToRight}
                                                crossAlignment={ChildAlignment.Center}
                                            >
                                                <Container
                                                    orientation={Orientation.TopDown}
                                                    style={{ flex: 1, minWidth: 0 }}
                                                >
                                                    <Label caption={m.displayName || m.email} />
                                                    <Label
                                                        className="text-xs text-base-content/50"
                                                        caption={m.email}
                                                    />
                                                </Container>
                                                <Button
                                                    imageOnly
                                                    className="du-btn-xs du-btn-ghost"
                                                    title="Remove"
                                                    onClick={() => {
                                                        this.handleRemoveMember(m.id);
                                                    }}
                                                >
                                                    <Icon src={UIIcon.Close} style={{ fontSize: "10px" }} />
                                                </Button>
                                            </Container>
                                        );
                                    })
                            )}
                        </>
                    </Container>

                    <Container
                        className="form-row"
                        orientation={Orientation.LeftToRight}
                        mainAlignment={ChildAlignment.SpaceBetween}
                        crossAlignment={ChildAlignment.Center}
                    >
                        <span></span>
                        <Container orientation={Orientation.LeftToRight} className="form-row-actions">
                            <Button
                                caption={isCreate ? "Create" : "Save"}
                                onClick={() => {
                                    void (isCreate ? this.handleCreateGroup() : this.handleSaveGroup());
                                }}
                            />
                        </Container>
                    </Container>
                </>
            );
        }

        return undefined;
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
            header = this.renderUserEditorHeader(UIIcon.Key, "Reset Password",
                "Choose a new password for this account");
            fields = this.renderField("New Password", UIIcon.Lock, this.renderPasswordInput("Min 6 characters"),
                "Min 6 characters");
            submit = this.renderSubmitButton("Set Password");
        } else {
            const title = isEdit ? "Edit User" : "Add User";
            const subtitle = isEdit
                ? "Change the account and its group memberships"
                : "Create an account and assign group memberships";

            header = this.renderUserEditorHeader(isEdit ? UIIcon.Edit : UIIcon.PersonAdd, title, subtitle);

            const email = this.renderField("Email", UIIcon.Mail,
                <Input className="user-editor-input" placeholder="name@example.com" value={this.state.formEmail}
                    style={{ paddingLeft: "34px", paddingRight: "10px" }} onChange={this.handleFormEmailChange} />);

            const name = this.renderField("Display Name", UIIcon.Account,
                <Input className="user-editor-input" placeholder="Display Name"
                    value={this.state.formDisplayName}
                    style={{ paddingLeft: "34px", paddingRight: "10px" }}
                    onChange={this.handleFormDisplayNameChange} />);

            // A new account carries no password at all: the invitation mail asks its owner to choose one. An existing
            // account keeps its password unless a new one is typed here.
            let password: ComponentChild;
            let hint: ComponentChild;
            if (isEdit) {
                password = this.renderField("New Password", UIIcon.Lock, this.renderPasswordInput("New password"),
                    "Leave empty to keep the current password");
            } else {
                hint = (
                    <Label className="user-editor-hint"
                        caption="The invitation mail asks the new user to choose a password." />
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

            submit = this.renderSubmitButton(isEdit ? "Save" : "Create");
        }

        const actions: ComponentChild[] = [
            <Button key="cancel" type="button" className="user-editor-cancel" caption="Cancel"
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
                ariaLabel={isReset ? "Reset Password" : (isEdit ? "Edit User" : "Add User")}
                caption={header}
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
     *
     * @returns The header of the account form: mark, title with its subtitle and the close button.
     */
    private renderUserEditorHeader(icon: UIIcon, title: string, subtitle: string): ComponentChild {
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
                    <Button className="dialog-close" imageOnly={true} title="Close"
                        onClick={this.handleUserEditorCancel}>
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
            : <Label className="user-editor-hint" caption={hint} />;

        return (
            <Container className="user-editor-field" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                <Container className="user-editor-field-head" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Label className="user-editor-label" caption={label} />
                    {hintLabel}
                </Container>
                <Container className="user-editor-control" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Icon src={icon} className="user-editor-control-icon" />
                    {control}
                </Container>
            </Container>
        );
    }

    private renderPasswordInput(placeholder: string): ComponentChild {
        return (
            <Input className="user-editor-input" placeholder={placeholder} password showPasswordToggle
                value={this.state.formPassword} style={{ paddingLeft: "34px" }}
                onChange={this.handleFormPasswordChange} />
        );
    }

    private renderSubmitButton(caption: string): ComponentChild {
        return (
            <Button key="submit" type="button" isDefault={true}
                onClick={() => {
                    void this.handleSave();
                }}>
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

        const count = `${formGroupIds.size} selected`;

        return (
            <Container className="user-editor-field user-editor-membership" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                <Container className="user-editor-field-head" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Label className="user-editor-label" caption="Group Membership" />
                    <Label className="user-editor-count" caption={count} />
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
                    placeholder="Find a group"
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
            void NotificationCenter.showInfo(`Confirmation email sent to ${user.email}.`);
        } catch (e) {
            void NotificationCenter.showError((e as Error).message);
        }
    }

    private handleCloseDialog = (): void => {
        this.dialogRef.current?.close(true);
    };

    private handleEditGroupClick = async (group: IGroupRow, trigger: HTMLElement): Promise<void> => {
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
            formMemberFilter: "",
            editingGroupMembers: members,
            formErrorMessage: "",
            errorMessage: "",
        }, () => {
            this.openEditorPopup(trigger);
        });
    };

    private handleAddGroupClick = (e: MouseEvent | KeyboardEvent): void => {
        const trigger = e.currentTarget as HTMLElement;
        const { dataModel } = this.props;

        this.setState({
            editorMode: EditorMode.CreateGroup,
            formGroupName: "",
            formGroupPassword: "",
            formGroupAdminId: dataModel.user?.id,
            formMemberFilter: "",
            editingGroupMembers: [],
            formErrorMessage: "",
            errorMessage: "",
        }, () => {
            this.openEditorPopup(trigger);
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
            description.push(
                "This group has a shared password set. Group members will no longer be able to log in with it.",
            );
        }

        if (memberCount > 0) {
            description.push(
                `${memberCount} user${memberCount === 1 ? "" : "s"} will be removed from this group.`,
            );
        }

        const closure = await this.confirmDialogRef.current?.show(
            `Delete group "${group.name}"?`,
            { accept: "Delete" },
            "Delete Group",
            description.length > 0 ? description : undefined,
            undefined,
            true,
        );

        if (closure !== DialogResponseClosure.Accept) {
            return;
        }

        try {
            await dataModel.deleteGroup(group.id);
            void NotificationCenter.showInfo(`Group "${group.name}" deleted.`);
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

    private handleFormMemberFilterChange = (e: Event, props: { value?: string; }): void => {
        this.setState({ formMemberFilter: props.value ?? "" });
    };

    private async handleCreateGroup(): Promise<void> {
        const { formGroupName, formGroupPassword, formGroupAdminId, editingGroupMembers } = this.state;
        const { dataModel } = this.props;

        const name = formGroupName.trim();

        if (!name) {
            this.setState({ formErrorMessage: "Group name is required." });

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

        this.popupRef.current?.close(false);
        this.setState({ editorMode: EditorMode.None, formGroupName: "", formGroupPassword: "", formErrorMessage: "" });

        await this.loadGroups();
        void NotificationCenter.showInfo(`Group "${name}" created.`);
    }

    private async handleSaveGroup(): Promise<void> {
        const { editingGroupId, formGroupPassword, formGroupAdminId, editingGroupMembers, groups } = this.state;
        const { dataModel } = this.props;
        if (editingGroupId === undefined) {
            this.setState({ formErrorMessage: "No group is selected." });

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

        this.popupRef.current?.close(false);
        this.setState({
            editorMode: EditorMode.None,
            editingGroupId: undefined,
            formErrorMessage: "",
            formGroupPassword: "",
            errorMessage: ""
        });
        await this.loadGroups();
        void NotificationCenter.showInfo(`Group "${group?.name ?? editingGroupId}" updated.`);
    }

    private openEditorPopup(target: HTMLElement): void {
        this.popupRef.current?.open(target);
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
                this.setState({ formErrorMessage: "No user is selected." });

                return;
            }

            if (!formPassword || formPassword.length < 6) {
                this.setState({ formErrorMessage: "Password must be at least 6 characters." });

                return;
            }

            try {
                await dataModel.updateUser(editingUserId, { password: formPassword });
                const targetUser = users.find((u) => {
                    return u.id === editingUserId;
                });
                void NotificationCenter.showInfo(`Password reset for ${targetUser?.email ?? editingUserId}.`);
                this.userDialogRef.current?.close(false);
            } catch (e) {
                this.setState({ formErrorMessage: (e as Error).message });
            }

            return;
        }

        if (!email) {
            this.setState({ formErrorMessage: "Email address is required." });

            return;
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            this.setState({ formErrorMessage: "Please enter a valid email address." });

            return;
        }

        if (editorMode === EditorMode.Create) {
            try {
                const newId = await dataModel.createUser(email, displayName || email);

                for (const groupId of formGroupIds) {
                    await dataModel.addUserToGroup(newId, groupId);
                }

                void NotificationCenter.showInfo(`Activation email sent to ${email}.`);
                this.userDialogRef.current?.close(false);
            } catch (e) {
                this.setState({ formErrorMessage: (e as Error).message });

                return;
            }
        } else {
            if (editingUserId === undefined) {
                this.setState({ formErrorMessage: "No user is selected." });

                return;
            }

            // An empty field keeps the password the account already has.
            if (formPassword !== "" && formPassword.length < 6) {
                this.setState({ formErrorMessage: "Password must be at least 6 characters." });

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

                void NotificationCenter.showInfo(`User "${displayName || email}" updated.`);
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
            description.push("You are about to delete your own account. You will be logged out immediately.");
        }

        const closure = await this.confirmDialogRef.current?.show(
            `Delete user "${user.displayName || user.email}"? This cannot be undone.`,
            { accept: "Delete" },
            "Delete User",
            description.length > 0 ? description : undefined,
            undefined,
            true,
        );

        if (closure !== DialogResponseClosure.Accept) {
            return;
        }

        try {
            await dataModel.deleteUser(user.id);
            void NotificationCenter.showInfo(`User "${user.displayName || user.email}" deleted.`);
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
