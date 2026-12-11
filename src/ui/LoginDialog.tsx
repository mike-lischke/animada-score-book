/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { createRef, type ComponentChild } from "preact";

import { Semaphore } from "../supplement/Semaphore.js";
import { Button } from "../components/ui/framework/Button.js";
import { UIIcon } from "../components/ui/framework/UIIcon.js";
import { Container } from "../components/ui/framework/Container.js";
import { Dialog } from "../components/ui/framework/Dialog.js";
import { Dropdown, type IDropdownItem } from "../components/ui/framework/Dropdown.js";
import { Icon } from "../components/ui/framework/Icon.js";
import { Input } from "../components/ui/framework/Input.js";
import { Label } from "../components/ui/framework/Label.js";
import { ChildAlignment, Orientation } from "../components/ui/framework/ui-types.js";
import { UIComponent, type ICommonUIProperties } from "../components/ui/framework/UIComponent.js";
import { type ILoginResult, type ScoreBookDataModel } from "../core/ScoreBookDataModel.js";
import { Messages, type MessageKey } from "../i18n/Messages.js";

enum LoginMode {
    User,
    Group,
}

interface ILoginDialogProperties extends ICommonUIProperties {
    dataModel: ScoreBookDataModel;
}

interface ILoginDialogState {
    loginMode: LoginMode;
    email: string;
    password: string;

    /** Group login fields. */
    groupName: string;
    groupPassword: string;
    groupNames: string[];
    loadingGroups: boolean;

    errorMessage: string;

    /** When true, the demo and cancel options are hidden — login is mandatory. */
    requireLogin: boolean;
}

/**
 * A modal dialog for user authentication, styled like {@link SettingsDialog}.
 */
export class LoginDialog extends UIComponent<ILoginDialogProperties, ILoginDialogState> {
    private dialogRef = createRef<Dialog | null>();
    private passwordRef = createRef<HTMLElement | null>();
    private groupPasswordRef = createRef<HTMLElement | null>();
    private loginSucceeded = false;
    private signal?: Semaphore<boolean>;

    public constructor(props: ILoginDialogProperties) {
        super(props);

        this.state = {
            loginMode: LoginMode.User,
            email: "",
            password: "",
            groupName: "",
            groupPassword: "",
            groupNames: [],
            loadingGroups: false,
            errorMessage: "",
            requireLogin: false,
        };
    }

    /**
     * Opens the dialog and returns a promise that resolves with true when login succeeds,
     * or false when the visitor chooses the demo or cancels.
     *
     * @param requireLogin When true, the demo and cancel options are hidden.
     *
     * @returns A promise that resolves with the login result.
     */
    public async show(requireLogin = false): Promise<boolean> {
        this.signal = new Semaphore<boolean>();
        this.loginSucceeded = false;
        this.setState({
            loginMode: LoginMode.User,
            email: "",
            password: "",
            groupName: "",
            groupPassword: "",
            groupNames: [],
            loadingGroups: true,
            errorMessage: "",
            requireLogin,
        }, () => {
            this.dialogRef.current?.open();
            void this.loadGroupNames();
        });

        return this.signal.wait();
    }

    public render(): ComponentChild {
        const { loginMode, email, password, groupName, groupPassword, groupNames, loadingGroups,
            errorMessage, requireLogin } = this.state;

        let groupCaption = Messages.text("login.groupSelect");
        if (groupName) {
            groupCaption = groupName;
        } else if (loadingGroups) {
            groupCaption = Messages.text("login.groupLoading");
        } else if (groupNames.length === 0) {
            groupCaption = Messages.text("login.groupNone");
        }

        const groupDropdownItems: IDropdownItem[] = groupNames.map((name) => {
            return {
                label: name,
                onClick: () => {
                    this.setState({ groupName: name, errorMessage: "" }, () => {
                        this.groupPasswordRef.current?.focus();
                    });
                },
            };
        });

        const actions: ComponentChild[] = [];

        if (!requireLogin) {
            actions.push(
                <Button
                    id="login-button-demo"
                    caption={Messages.text("login.demo")}
                    onClick={this.handleDemoClick}
                />,
            );
        }

        actions.push(
            <Button
                id="login-button-login"
                type="button"
                caption={Messages.text("login.submit")}
                onClick={this.handleLoginClick}
            />,
        );

        return (
            <Dialog
                ref={this.dialogRef}
                id="loginDialog"
                caption={Messages.text("login.title")}
                icon={<Icon src={UIIcon.Account} />}
                onClose={this.handleClose}
                actions={actions}
            >
                {/* Tab switcher */}
                <Container
                    orientation={Orientation.LeftToRight}
                    style={{ marginTop: "12px", gap: "4px" }}
                >
                    <Button
                        caption={Messages.text("login.userTab")}
                        className={loginMode === LoginMode.User ? "du-btn-active" : "du-btn-ghost"}
                        onClick={() => {
                            this.setState({ loginMode: LoginMode.User, errorMessage: "" });
                        }}
                    />
                    <Button
                        caption={Messages.text("login.groupTab")}
                        className={loginMode === LoginMode.Group ? "du-btn-active" : "du-btn-ghost"}
                        onClick={() => {
                            this.setState({ loginMode: LoginMode.Group, errorMessage: "" });
                        }}
                    />
                </Container>

                <Container className="form-card" orientation={Orientation.TopDown}>
                    {loginMode === LoginMode.User ? (
                        <>
                            <Container
                                className="form-row"
                                orientation={Orientation.LeftToRight}
                                mainAlignment={ChildAlignment.SpaceBetween}
                                crossAlignment={ChildAlignment.Center}
                            >
                                <Label
                                    className="form-row-label"
                                    caption={Messages.text("login.email")}
                                    style={{ minWidth: "80px" }}
                                />
                                <Input
                                    id="login-email"
                                    value={email}
                                    placeholder={Messages.text("login.emailPlaceholder")}
                                    autoFocus
                                    autoComplete
                                    style={{ padding: "3px" }}
                                    onChange={this.handleEmailChange}
                                    onConfirm={this.handleEmailConfirm}
                                />
                            </Container>

                            <Container
                                className="form-row"
                                orientation={Orientation.LeftToRight}
                                mainAlignment={ChildAlignment.SpaceBetween}
                                crossAlignment={ChildAlignment.Center}
                            >
                                <Label
                                    className="form-row-label"
                                    caption={Messages.text("login.password")}
                                    style={{ minWidth: "80px" }}
                                />
                                <Input
                                    id="login-password"
                                    innerRef={this.passwordRef}
                                    value={password}
                                    placeholder={Messages.text("login.passwordPlaceholder")}
                                    password
                                    showPasswordToggle
                                    autoComplete
                                    style={{ padding: "3px" }}
                                    onChange={this.handlePasswordChange}
                                    onConfirm={this.handlePasswordConfirm}
                                />
                            </Container>
                        </>
                    ) : (
                        <>
                            <Container
                                className="form-row"
                                orientation={Orientation.LeftToRight}
                                mainAlignment={ChildAlignment.SpaceBetween}
                                crossAlignment={ChildAlignment.Center}
                            >
                                <Label
                                    className="form-row-label"
                                    caption={Messages.text("login.group")}
                                    style={{ minWidth: "80px" }}
                                />
                                <Dropdown
                                    caption={groupCaption}
                                    items={groupDropdownItems}
                                    selectedItem={groupName}
                                    closeOnSelect
                                    disabled={loadingGroups || groupNames.length === 0}
                                />
                            </Container>

                            <Container
                                className="form-row"
                                orientation={Orientation.LeftToRight}
                                mainAlignment={ChildAlignment.SpaceBetween}
                                crossAlignment={ChildAlignment.Center}
                            >
                                <Label
                                    className="form-row-label"
                                    caption={Messages.text("login.password")}
                                    style={{ minWidth: "80px" }}
                                />
                                <Input
                                    id="login-group-password"
                                    innerRef={this.groupPasswordRef}
                                    value={groupPassword}
                                    placeholder={Messages.text("login.groupPasswordPlaceholder")}
                                    password
                                    showPasswordToggle
                                    autoFocus
                                    disabled={groupNames.length === 0}
                                    style={{ padding: "3px" }}
                                    onChange={this.handleGroupPasswordChange}
                                    onConfirm={this.handleGroupPasswordConfirm}
                                />
                            </Container>
                        </>
                    )}

                    {errorMessage && (
                        <Container
                            className="form-row"
                            orientation={Orientation.LeftToRight}
                            crossAlignment={ChildAlignment.Center}
                        >
                            <Label
                                caption={errorMessage}
                                style={{ color: "var(--color-error)", fontSize: "13px" }}
                            />
                        </Container>
                    )}
                </Container>
            </Dialog>
        );
    }

    private async loadGroupNames(): Promise<void> {
        const { dataModel } = this.props;

        try {
            const names = await dataModel.listPublicGroups();
            this.setState({ groupNames: names, loadingGroups: false });
        } catch {
            this.setState({ loadingGroups: false });
        }
    }

    private handleEmailChange = (e: Event, props: { value?: string; }): void => {
        this.setState({ email: props.value ?? "", errorMessage: "" });
    };

    private handleEmailConfirm = (): void => {
        this.passwordRef.current?.focus();
    };

    private handlePasswordChange = (e: Event, props: { value?: string; }): void => {
        this.setState({ password: props.value ?? "", errorMessage: "" });
    };

    private handlePasswordConfirm = (): void => {
        void this.attemptLogin();
    };

    private handleGroupPasswordChange = (e: Event, props: { value?: string; }): void => {
        this.setState({ groupPassword: props.value ?? "", errorMessage: "" });
    };

    private handleGroupPasswordConfirm = (): void => {
        void this.attemptLogin();
    };

    private handleClose = (): void => {
        const { requireLogin } = this.state;

        if (this.loginSucceeded || requireLogin) {
            return;
        }

        this.signal?.notify(false);
    };

    private handleLoginClick = (): void => {
        void this.attemptLogin();
    };

    private handleDemoClick = (): void => {
        this.signal?.notify(false);
        this.dialogRef.current?.close(true);
    };

    private async attemptLogin(): Promise<void> {
        const { dataModel } = this.props;
        const { loginMode, email, password, groupName, groupPassword } = this.state;

        if (loginMode === LoginMode.Group) {
            if (!groupName.trim() || !groupPassword) {
                this.setState({ errorMessage: Messages.text("login.missingGroupCredentials") });

                return;
            }

            const result = await dataModel.groupLogin(groupName.trim(), groupPassword);

            if (result.ok) {
                this.loginSucceeded = true;
                this.dialogRef.current?.close(false);
                this.signal?.notify(true);

                return;
            }

            this.setState({ errorMessage: this.failureMessage(result, "login.invalidGroupCredentials") });

            return;
        }

        if (!email.trim() || !password) {
            this.setState({ errorMessage: Messages.text("login.missingCredentials") });

            return;
        }

        const result = await dataModel.login(email.trim(), password);

        if (result.ok) {
            this.loginSucceeded = true;
            this.dialogRef.current?.close(false);
            this.signal?.notify(true);

            return;
        }

        this.setState({ errorMessage: this.failureMessage(result) });
    }

    /**
     * @param result The refused sign-in attempt.
     * @param fallback The message to show when the backend refused without stating a reason.
     *
     * @returns The message the dialog shows for the refusal.
     */
    private failureMessage(result: ILoginResult, fallback: MessageKey = "error.generic"): string {
        if (!result.answered) {
            return Messages.text("login.backendUnreachable");
        }

        if (result.code !== undefined) {
            return Messages.apiError(result.code);
        }

        return Messages.text(fallback);
    }
}
