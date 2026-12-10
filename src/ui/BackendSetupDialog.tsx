/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { ComponentChild, createRef } from "preact";

import { Semaphore } from "../supplement/Semaphore.js";
import { Button } from "../components/ui/framework/Button.js";
import { UIIcon } from "../components/ui/framework/UIIcon.js";
import { Container } from "../components/ui/framework/Container.js";
import { Dialog } from "../components/ui/framework/Dialog.js";
import { Icon } from "../components/ui/framework/Icon.js";
import { Label } from "../components/ui/framework/Label.js";
import { ProgressIndicator } from "../components/ui/framework/ProgressIndicator.js";
import { ChildAlignment, Orientation } from "../components/ui/framework/ui-types.js";
import { UIComponent, type ICommonUIProperties } from "../components/ui/framework/UIComponent.js";
import { Messages } from "../i18n/Messages.js";
import { DatabaseEngine, isValidDatabaseEngine } from "../server/database.js";

const engineLabels: Record<DatabaseEngine, string> = {
    [DatabaseEngine.MySQL]: "MySQL",
    [DatabaseEngine.MariaDB]: "MariaDB",
};

enum BackendSetupState {
    /** Waiting for the state of the backend. */
    Loading,

    /** Waiting for the user. */
    Ready,

    /** Creating the schema. */
    Initialising,

    /** The schema exists. */
    Done,

    /** The last request failed. */
    Error,
}

/** Why the backend setup dialog was opened, which decides what it offers. */
export enum BackendSetupMode {
    /** The backend has no usable configuration, so the dialog only states why. */
    Fatal,

    /** The configuration is usable but the schema is missing. */
    Initialize,

    /** The schema is broken, so the dialog offers to rebuild it. */
    Reset,
}

interface IBackendSetupDialogState {
    mode: BackendSetupMode;
    phase: BackendSetupState;
    engine: DatabaseEngine;
    host: string;
    port: string;
    database: string;
    errorMessage: string;
}

/** The part of the health response the dialog reads. */
interface IHealthResponse {
    status: string;
    configLoaded: boolean;
    configErrorCode?: string;
    configErrorParams?: Record<string, string | number>;
    initialized: boolean;
    dbErrorCode?: string;
    engine: string;
    host: string;
    port: number;
    database: string;
}

interface IBackendSetupDialogProperties extends ICommonUIProperties {
}

export class BackendSetupDialog extends UIComponent<IBackendSetupDialogProperties, IBackendSetupDialogState> {
    private dialogRef = createRef<Dialog | null>();
    private signal?: Semaphore<"done" | "reset">;

    public constructor(props: IBackendSetupDialogProperties) {
        super(props);

        this.state = {
            mode: BackendSetupMode.Initialize,
            phase: BackendSetupState.Loading,
            engine: DatabaseEngine.MySQL,
            host: "",
            port: "",
            database: "",
            errorMessage: "",
        };
    }

    /**
     * Opens the dialog and returns a promise that resolves when the user takes action.
     *
     * @param options The dialog configuration.
     * @param options.mode The job the dialog has to do.
     * @param options.configErrorCode Why the configuration is unusable.
     * @param options.configErrorParams The values the message of that code interpolates.
     * @param options.dbErrorCode The database problem to show.
     *
     * @returns "reset" when the user asks for a database reset, "done" otherwise.
     */
    public async show(options: {
        mode: BackendSetupMode;
        configErrorCode?: string;
        configErrorParams?: Record<string, string | number>;
        dbErrorCode?: string;
    }): Promise<"done" | "reset"> {
        const message = BackendSetupDialog.messageOf(options.configErrorCode, options.configErrorParams)
            ?? BackendSetupDialog.messageOf(options.dbErrorCode);

        this.signal = new Semaphore<"done" | "reset">();
        this.setState({
            mode: options.mode,
            phase: BackendSetupState.Loading,
            errorMessage: message ?? "",
        }, () => {
            this.dialogRef.current?.open();
            void this.checkBackendStatus();
        });

        return this.signal.wait();
    }

    public render(): ComponentChild {
        const content = this.renderContent();
        const actions = this.renderActions();

        return (
            <Dialog
                ref={this.dialogRef}
                id="backendSetupDialog"
                caption={Messages.text("setup.title")}
                icon={<Icon src={UIIcon.Database} />}
                onClose={this.handleClose}
                actions={actions}
            >
                <Container
                    mainAlignment={ChildAlignment.Stretch}
                    crossAlignment={ChildAlignment.Center}
                    style={{ gap: "12px" }}
                >
                    {content}
                </Container>
            </Dialog>
        );
    }

    /**
     * @param code The reason a health answer stated, if it stated one.
     * @param params The values its message interpolates.
     *
     * @returns The text of that reason, or undefined when the answer named none.
     */
    private static messageOf(code?: string, params?: Record<string, string | number>): string | undefined {
        return code === undefined ? undefined : Messages.apiError(code, params);
    }

    private renderContent(): ComponentChild {
        const { mode, phase, errorMessage } = this.state;

        switch (phase) {
            case BackendSetupState.Loading: {
                return <Label caption={Messages.text("setup.checkingConnection")} />;
            }

            case BackendSetupState.Initialising: {
                return (
                    <>
                        <Label caption={Messages.text("setup.settingUpTables")} />
                        <ProgressIndicator linear />
                    </>
                );
            }

            case BackendSetupState.Done: {
                return (
                    <>
                        <Label caption={Messages.text("setup.databaseComplete")} />
                        <Icon
                            src={UIIcon.Check}
                            style={{ fontSize: "24px", fontWeight: 800, color: "var(--color-success)" }}
                        />
                    </>
                );
            }

            case BackendSetupState.Error: {
                return this.renderErrorBox(errorMessage);
            }

            case BackendSetupState.Ready:
            default: {
                if (mode === BackendSetupMode.Fatal) {
                    return this.renderConfigMissing();
                }

                return this.renderConfigSummary();
            }
        }
    }

    private renderActions(): ComponentChild[] {
        const { mode, phase } = this.state;

        switch (phase) {
            case BackendSetupState.Loading:
            case BackendSetupState.Initialising: {
                return [];
            }

            case BackendSetupState.Done: {
                return [
                    <Button id="backend-setup-close" value="close" caption={Messages.text("action.close")} />,
                ];
            }

            case BackendSetupState.Error: {
                return [
                    <Button id="backend-setup-retry" caption={Messages.text("setup.tryAgain")} isDefault
                        onClick={this.handleRetry} />,
                ];
            }

            case BackendSetupState.Ready:
            default: {
                if (mode === BackendSetupMode.Fatal) {
                    return [];
                }

                if (mode === BackendSetupMode.Reset) {
                    return [
                        <Button
                            id="backend-setup-reset"
                            caption={Messages.text("setup.resetDatabase")}
                            onClick={(e) => {
                                e.preventDefault();
                                this.signal?.notify("reset");
                                this.dialogRef.current?.close(true);
                            }}
                        />,
                        <Button id="backend-setup-cancel" value="cancel" caption={Messages.text("action.close")} />,
                    ];
                }

                return [
                    <Button
                        id="backend-setup-init"
                        caption={Messages.text("setup.initializeDatabase")}
                        isDefault
                        onClick={(e) => {
                            e.preventDefault();
                            void this.submitSetup();
                        }}
                    />,
                ];
            }
        }
    }

    private renderConfigSummary(): ComponentChild {
        const { engine, host, port, database, errorMessage } = this.state;

        const rows = [
            { label: Messages.text("setup.engine"), value: engineLabels[engine] },
            { label: Messages.text("setup.host"), value: host },
            { label: Messages.text("setup.port"), value: port },
            { label: Messages.text("setup.database"), value: database },
        ];

        const rowItems = rows.map((row) => {
            return (
                <Container
                    key={row.label}
                    className="form-row"
                    orientation={Orientation.LeftToRight}
                    mainAlignment={ChildAlignment.SpaceBetween}
                    crossAlignment={ChildAlignment.Center}
                >
                    <Label className="backend-setup-row-label" caption={row.label} />
                    <Label className="backend-setup-row-value" caption={row.value} />
                </Container>
            );
        });

        const errorBox = errorMessage.length > 0 ? this.renderErrorBox(errorMessage) : undefined;

        return (
            <Container className="form-card" orientation={Orientation.TopDown}>
                {errorBox}
                {rowItems}
            </Container>
        );
    }

    private renderConfigMissing(): ComponentChild {
        const { errorMessage } = this.state;

        const detail = errorMessage.length > 0 ? this.renderErrorBox(errorMessage) : undefined;

        return (
            <Container orientation={Orientation.TopDown} crossAlignment={ChildAlignment.Center}>
                <Icon
                    src={UIIcon.Error}
                    style={{ fontSize: "48px", color: "var(--color-error)", marginBottom: "12px" }}
                />
                <Label caption={Messages.text("setup.configMissing")} heading wrap />
                {detail}
                <Label
                    caption={Messages.text("setup.configMissingHint")}
                    style={{ marginTop: "8px" }}
                    wrap
                />
            </Container>
        );
    }

    private renderErrorBox(message: string): ComponentChild {
        return (
            <Container
                className="text-error bg-error/10 rounded p-2"
                orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}
                style={{ marginBottom: "12px" }}
            >
                <Icon src={UIIcon.Error} style={{ fontSize: "16px", marginRight: "8px" }} />
                <Label caption={message} wrap />
            </Container>
        );
    }

    private handleClose = (): void => {
        this.signal?.notify("done");
    };

    private async checkBackendStatus(): Promise<void> {
        try {
            const res = await fetch("/api?action=health");

            if (!res.ok) {
                this.setState({
                    phase: BackendSetupState.Error,
                    errorMessage: Messages.text("setup.backendUnreachable"),
                });

                return;
            }

            const data = await res.json() as IHealthResponse;
            const engine = isValidDatabaseEngine(data.engine) ? data.engine : DatabaseEngine.MySQL;

            this.setState({
                phase: BackendSetupState.Ready,
                engine,
                host: data.host,
                port: data.port > 0 ? String(data.port) : "",
                database: data.database,
                errorMessage: BackendSetupDialog.messageOf(data.configErrorCode, data.configErrorParams)
                    ?? BackendSetupDialog.messageOf(data.dbErrorCode)
                    ?? "",
            });
        } catch {
            this.setState({ phase: BackendSetupState.Error, errorMessage: Messages.text("setup.backendUnreachable") });
        }
    }

    private async submitSetup(): Promise<void> {
        this.setState({ phase: BackendSetupState.Initialising, errorMessage: "" });

        try {
            const res = await fetch("/api?action=setup", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "initialize" }),
            });

            if (!res.ok) {
                const data = await res.json() as {
                    error?: string; code?: string; params?: Record<string, string | number>;
                };
                const failure = data.code === undefined ? data.error : Messages.apiError(data.code, data.params);

                this.setState({
                    phase: BackendSetupState.Ready,
                    errorMessage: failure ?? Messages.text("setup.initFailed"),
                });

                return;
            }

            this.setState({ phase: BackendSetupState.Done });
        } catch {
            this.setState({ phase: BackendSetupState.Ready, errorMessage: Messages.text("setup.backendUnreachable") });
        }
    }

    private handleRetry = (): void => {
        this.setState({ phase: BackendSetupState.Loading }, () => {
            void this.checkBackendStatus();
        });
    };
}
