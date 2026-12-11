/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { createRef, type ComponentChild, type RefObject } from "preact";

import { escapeStack } from "../../../supplement/EscapeStack.js";
import { requisitions } from "../../../supplement/Requisitions.js";
import { Messages, type INotice } from "../../../i18n/Messages.js";
import { Button } from "../framework/Button.js";
import { UIIcon } from "../framework/UIIcon.js";
import { Container } from "../framework/Container.js";
import { Icon } from "../framework/Icon.js";
import { Label } from "../framework/Label.js";
import { ChildAlignment, Orientation } from "../framework/ui-types.js";
import { UIComponent, type ICommonUIProperties } from "../framework/UIComponent.js";

export enum NotificationType {
    Information,
    Warning,
    Error,
}

/** A collection of values to show as a message. */
export interface INotification {
    /** The type of message to show. */
    type: NotificationType;

    /** The message to show, kept as a key so it follows a language switch. */
    notice: INotice;

    /**
     * A value in milliseconds after which the message toast is removed. Only valid for message types other than
     * error and warning.
     */
    timeout?: number;

    /** Values to show as buttons below the text. */
    items?: string[];
}

/** The base interface for all toasts. There are extended variants for the main list and the history. */
interface INotificationToast {
    /** Used to uniquely identify the toast for rendering and among lists. */
    id: number;

    details: INotification;

    /** Used when removing the toast. First it is hidden and in a second step it is removed from the list. */
    state: "normal" | "adding" | "removing";

    ref: RefObject<HTMLDivElement | null>;

    /** The resolver to call when the toast is closed. */
    resolve: (value: string | undefined) => void;
}

interface IHistoryToast extends INotificationToast {
    /** True if the toast has never been acted upon (no user action, not displayed in the history yet). */
    isNew: boolean;
}

/** Only used in the main list for auto-closing a toast. */
interface ITimedToast extends INotificationToast {
    /** Used to auto-hide the toast. */
    timer?: ReturnType<typeof setTimeout>;
}

interface INotificationCenterState {
    mainList: ITimedToast[];

    /**
     * A list of toasts that were automatically hidden because the user did not act on them. The user can later show
     * missed messages and act on them, if needed.
     *
     * Previous messages remain in this list until the list is cleared or the user took action on them.
     */
    history: IHistoryToast[];

    /** Show the history list instead of the live list. */
    showHistory: boolean;

    /** Don't show notifications other than in the history list and errors. */
    silent: boolean;
}

const singleton = createRef<NotificationCenter | null>();

/**
 * A class for displaying unobtrusive messages to the user. It also allows the user to dismiss the message
 * and to ask simple yes/no questions. Use this whenever you need to inform the user about something that is not
 * critical to the current task.
 *
 * For critical messages use the (modal) `Dialog` class.
 */
export class NotificationCenter extends UIComponent<ICommonUIProperties, INotificationCenterState> {
    private static typeToIconMap = new Map<NotificationType, UIIcon>([
        [NotificationType.Error, UIIcon.Error],
        [NotificationType.Information, UIIcon.Info],
        [NotificationType.Warning, UIIcon.Warning],
    ]);
    private static nextToastId = 0;

    private autoHideTimeout = 15000; // 15 seconds to hide any unhandled message.
    private containerRef = createRef<HTMLDivElement | null>();

    /** Toast timers outlive the component (e.g. when the app leaves the running phase), so re-renders are guarded. */
    private isMounted = false;

    public constructor(props: ICommonUIProperties) {
        super(props);
        this.state = {
            mainList: [],
            history: [],
            showHistory: false,
            silent: false,
        };
    }

    public static showInfo(notice: INotice): Promise<string | undefined> {
        return singleton.current!.showNotification({
            type: NotificationType.Information,
            notice,
        });
    }

    public static showWarning(notice: INotice): Promise<string | undefined> {
        return singleton.current!.showNotification({
            type: NotificationType.Warning,
            notice,
        });
    }

    public static showError(notice: INotice): Promise<string | undefined> {
        return singleton.current!.showNotification({
            type: NotificationType.Error,
            notice,
        });
    }

    /** Toggles the history list, the action the footer's notification button triggers. */
    public static toggleHistory(): void {
        singleton.current?.toggleHistory();
    }

    public override componentDidMount(): void {
        this.isMounted = true;

        requisitions.register("showInfo", this.handleShowInfo);
        requisitions.register("showWarning", this.handleShowWarning);
        requisitions.register("showError", this.handleShowError);

        this.updateEscapeRegistration();
        this.publishState();
    }

    public override componentDidUpdate(): void {
        this.updateEscapeRegistration();
    }

    public override componentWillUnmount(): void {
        this.isMounted = false;

        // Auto-hide timers would otherwise fire into an unmounted component.
        for (const toast of this.state.mainList) {
            clearTimeout(toast.timer);
        }

        escapeStack.remove(this.handleEscape);
        requisitions.unregister("showInfo", this.handleShowInfo);
        requisitions.unregister("showWarning", this.handleShowWarning);
        requisitions.unregister("showError", this.handleShowError);
    }

    public render(): ComponentChild {
        const { showHistory } = this.state;

        const className = this.generateFinalClassName([
            "notification-center",
            this.classFromProperty(showHistory, "history"),
        ]);

        let content;
        if (showHistory) {
            content = this.renderHistory();
        } else {
            content = this.renderMainToasts();
        }

        return (
            <Container
                innerRef={this.containerRef}
                className={className}
                orientation={Orientation.TopDown}
            >
                {content}
            </Container>
        );
    }

    public showNotification(details: INotification): Promise<string | undefined> {
        return new Promise((resolve) => {
            this.addToast(details, resolve);
        });
    }

    public toggleHistory = (): void => {
        const { history, showHistory } = this.state;

        if (!showHistory) {
            for (const toast of history) {
                toast.isNew = false;
            }
        }

        this.setState({ history, showHistory: !showHistory }, () => {
            this.publishState();
        });
    };

    /**
     * Resolves and removes all stored messages.
     */
    public clearHistory = (): void => {
        const { history, mainList } = this.state;
        const historyIds = new Set(history.map((toast) => {
            return toast.id;
        }));

        for (const toast of history) {
            toast.resolve(undefined);
        }

        // Also remove corresponding entries from the main list, clearing any pending timers.
        const newMainList = mainList.filter((toast) => {
            if (historyIds.has(toast.id)) {
                if (toast.timer) {
                    clearTimeout(toast.timer);
                }

                return false;
            }

            return true;
        });

        this.setState({ history: [], mainList: newMainList }, () => {
            this.publishState();
        });
    };

    private renderMainToasts(): ComponentChild {
        const { mainList } = this.state;

        return mainList.map((toast) => {
            const details = toast.details;
            const toastClassName = this.generateFinalClassName([
                "toast",
                this.classFromProperty(details.type, [
                    "info", "warning", "error",
                ]),
                toast.state,
            ]);

            let margin: number | undefined;
            if (toast.state === "removing" && toast.ref.current) {
                margin = -toast.ref.current.offsetHeight;
            }

            const buttons = details.items?.map((item, index) => {
                return (
                    <Button
                        key={index}
                        className="itemButton"
                        caption={item}
                        isDefault={index === 0}
                        onClick={this.closeToast.bind(this, toast, item)}
                    />
                );
            }) ?? [];

            const text = Messages.format(details.notice.key, details.notice.params ?? {});

            return (
                <Container
                    key={toast.id}
                    innerRef={toast.ref}
                    className={toastClassName}
                    orientation={Orientation.TopDown}
                    style={{ marginBottom: margin }}
                >
                    <Container
                        orientation={Orientation.LeftToRight}
                        crossAlignment={ChildAlignment.Center}
                    >
                        <Icon src={NotificationCenter.typeToIconMap.get(details.type)} />
                        <Label caption={text} wrap />
                        <Button
                            className="close-button"
                            imageOnly
                            onClick={this.closeToast.bind(this, toast, undefined)}
                        >
                            <Icon src={UIIcon.Close} />
                        </Button>
                    </Container>
                    {buttons.length > 0 && (
                        <Container
                            orientation={Orientation.LeftToRight}
                            mainAlignment={ChildAlignment.End}
                        >
                            {buttons}
                        </Container>
                    )}
                </Container>
            );
        });
    }

    private renderHistory(): ComponentChild {
        const { history } = this.state;

        const newlyAdded = history.filter((toast) => {
            return toast.isNew;
        }).length;
        let caption: string;
        if (history.length === 0) {
            caption = Messages.text("notifications.none");
        } else if (newlyAdded === 0) {
            caption = Messages.text("notifications.noneNew");
        } else {
            caption = Messages.format("notifications.newCount", { count: newlyAdded });
        }

        const header = (
            <Container
                id="historyHeader"
                orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}
            >
                <Label caption={caption} />
                <Button
                    imageOnly
                    title={Messages.text("notifications.clearAll")}
                    onClick={this.clearHistory}
                >
                    <Icon className="actionIcon" src={UIIcon.ClearAll} />
                </Button>
                <Button
                    imageOnly
                    title={Messages.text("notifications.toggleDnd")}
                    onClick={this.toggleSilentMode}
                >
                    <Icon className="actionIcon" src={UIIcon.BellSlash} />
                </Button>
                <Button
                    imageOnly
                    onClick={this.toggleHistory}
                    title={Messages.text("notifications.hide")}
                >
                    <Icon className="actionIcon" src={UIIcon.ChevronDown} />
                </Button>
            </Container>
        );

        const content = history.map((toast) => {
            const details = toast.details;
            const toastClassName = this.generateFinalClassName([
                "toast",
                this.classFromProperty(details.type, [
                    "info", "warning", "error",
                ]),
                toast.state,
            ]);

            const buttons = details.items?.map((item, index) => {
                return (
                    <Button
                        key={index}
                        className="itemButton"
                        caption={item}
                        isDefault={index === 0}
                        onClick={this.closeToast.bind(this, toast, item)}
                    />
                );
            }) ?? [];

            const text = Messages.format(details.notice.key, details.notice.params ?? {});

            return (
                <Container
                    key={toast.id}
                    innerRef={toast.ref}
                    className={toastClassName}
                    orientation={Orientation.TopDown}
                >
                    <Container
                        orientation={Orientation.LeftToRight}
                    >
                        <Icon src={NotificationCenter.typeToIconMap.get(details.type)} />
                        <Label caption={text} wrap />
                        <Button
                            className="close-button"
                            imageOnly
                            onClick={this.closeToast.bind(this, toast, undefined)}
                        >
                            <Icon src={UIIcon.Close} />
                        </Button>
                    </Container>
                    {buttons.length > 0 && (
                        <Container
                            orientation={Orientation.LeftToRight}
                            mainAlignment={ChildAlignment.End}
                        >
                            {buttons}
                        </Container>
                    )}
                </Container>
            );
        });

        return [
            header,
            <Container
                id="historyContainer"
                orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}
            >
                {content}
            </Container>,
        ];
    }

    private toggleSilentMode = (): void => {
        const { silent } = this.state;
        this.setState({ silent: !silent }, () => {
            this.publishState();
        });
    };

    /**
     * Adding a toast not only involves adding it to the lists, but also animating it into view.
     *
     * @param details The details of the toast to add.
     * @param resolve The resolver to call when the toast is closed.
     */
    private addToast(details: INotification, resolve: (value: string | undefined) => void): void {
        const { mainList, history, showHistory, silent } = this.state;

        // We need two separate toasts, linked by the same id.
        const historyToast: IHistoryToast = {
            id: NotificationCenter.nextToastId++,
            isNew: true,
            details,
            state: "normal",
            ref: createRef<HTMLDivElement | null>(),
            resolve,
        };
        history.unshift(historyToast);

        // Error messages are always shown, even in silent mode.
        if (!silent || details.type === NotificationType.Error) {
            const timedToast: ITimedToast = {
                id: historyToast.id,
                details,
                state: "adding",
                ref: createRef<HTMLDivElement | null>(),
                resolve,
            };

            // Toasts with items or warnings and errors have a longer auto-hide timeout.
            if (details.type !== NotificationType.Error && details.type !== NotificationType.Warning
                && details.items === undefined) {
                timedToast.timer = setTimeout(() => {
                    this.closeToast(timedToast, undefined);
                }, details.timeout ?? 5000);
            } else {
                timedToast.timer = setTimeout(() => {
                    this.hideToast(timedToast);
                }, this.autoHideTimeout);
            }

            mainList.unshift(timedToast);
            if (mainList.length > 3) {
                const toast = mainList.pop();
                if (toast?.timer) {
                    clearTimeout(toast.timer);
                }
            }

            // Add the new toast to the list and trigger a re-render to bring the toast to the screen,
            // but in a hidden state so we can get its height.
            this.setState({ mainList }, () => {
                this.publishState();

                // Rendering of the new toast is done. Now we can animate it.
                const toast = mainList[0];

                if (toast.ref.current) {
                    // Make the toast part of the normal rendering flow and set its start position.
                    toast.ref.current.style.marginBottom = `-${toast.ref.current.offsetHeight}px`;
                    toast.ref.current.classList.remove("adding");

                    setTimeout(() => {
                        // Need a timeout to let the browser render the toast in its new position.
                        // Once done remove the manual margin and let it render normally, which will
                        // animate the toast to its final position.
                        if (toast.ref.current) {
                            toast.ref.current.style.marginBottom = "";
                            toast.state = "normal";
                            this.updateIfMounted();
                        }
                    }, 0);
                }
            });
        } else {
            this.publishState();
            if (showHistory) {
                this.updateIfMounted();
            }
        }
    }

    /**
     * Called when the user did not act on the toast and its timeout has expired. The toasts are removed
     * from the main list but kept in the history list.
     *
     * @param toast The toast to hide.
     */
    private hideToast(toast: ITimedToast): void {
        clearTimeout(toast.timer);
        toast.timer = undefined;

        toast.state = "removing";
        toast.ref.current?.addEventListener("animationend", () => {
            const { mainList } = this.state;

            const index = mainList.indexOf(toast);
            mainList.splice(index, 1);

            toast.state = "normal";

            this.setState({ mainList });
        }, { once: true });

        this.updateIfMounted();
    }

    /**
     * Resolves the promise of the toast and removes the toast from the main list and the history.
     *
     * @param toast The toast to close.
     * @param value The value to resolve the promise with.
     */
    private closeToast(toast: INotificationToast, value: string | undefined): void {
        const { showHistory, mainList } = this.state;

        const hasTimer = "timer" in toast;
        if (hasTimer) {
            clearTimeout((toast as ITimedToast).timer);
        }

        // Remove the item from the lists, either directly (if the history is shown) or after the animation.
        const remove = (): void => {
            const { mainList: ml, history } = this.state;

            let index = history.findIndex((item) => {
                return item.id === toast.id;
            });
            if (index > -1) {
                history.splice(index, 1);
            }

            index = ml.findIndex((item) => {
                return item.id === toast.id;
            });
            if (index > -1) {
                ml.splice(index, 1);
            }

            toast.resolve(value);

            this.setState({ mainList: ml, history }, () => {
                this.publishState();
            });
        };

        toast.state = "removing";

        if (showHistory) {
            remove();
        } else {
            toast.ref.current?.addEventListener("animationend", () => {
                remove();
            }, { once: true });
            this.setState({ mainList });
        }
    }

    /**
     * Closes the history panel, or hides the first open toast.
     */
    private handleEscape = (): void => {
        const { mainList, showHistory } = this.state;
        if (showHistory) {
            this.setState({ showHistory: false });
        } else if (mainList.length > 0) {
            this.hideToast(mainList[0]);
        }
    };

    /** Registers for Escape only while there is something the key can close. */
    private updateEscapeRegistration(): void {
        const { mainList, showHistory } = this.state;

        if (showHistory || mainList.length > 0) {
            escapeStack.register(this.handleEscape);
        } else {
            escapeStack.remove(this.handleEscape);
        }
    }

    /** Re-renders only while the component is mounted, since timers and animation handlers outlive it. */
    private updateIfMounted(): void {
        if (this.isMounted) {
            this.forceUpdate();
        }
    }

    private publishState(): void {
        const { history, silent, showHistory } = this.state;
        const newCount = history.filter((toast) => {
            return toast.isNew;
        }).length;

        void requisitions.execute("notificationStateChanged", {
            newCount,
            totalCount: history.length,
            silent,
            showHistory,
        });
    }

    private handleShowInfo = (notice: INotice): Promise<boolean> => {
        void this.showNotification({
            type: NotificationType.Information,
            notice,
        });

        return Promise.resolve(true);
    };

    private handleShowWarning = (notice: INotice): Promise<boolean> => {
        void this.showNotification({
            type: NotificationType.Warning,
            notice,
        });

        return Promise.resolve(true);
    };

    private handleShowError = (notice: INotice): Promise<boolean> => {
        void this.showNotification({
            type: NotificationType.Error,
            notice,
        });

        return Promise.resolve(true);
    };
}

/**
 * Renders the NotificationCenter component and assigns the singleton ref.
 *
 * @returns The NotificationCenter component.
 */
export const renderNotificationCenter = (): ComponentChild => {
    return <NotificationCenter ref={singleton} />;
};
