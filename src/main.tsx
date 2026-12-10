/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { render } from "preact";

import { App } from "./App.js";
import { Container } from "./components/ui/framework/Container.js";
import { Icon } from "./components/ui/framework/Icon.js";
import { Label } from "./components/ui/framework/Label.js";
import { ChildAlignment, MessageType, Orientation } from "./components/ui/framework/ui-types.js";
import { LoadAudioError } from "./core/LoadAudioError.js";
import { Messages } from "./i18n/Messages.js";
import { requisitions } from "./supplement/Requisitions.js";

const root = document.getElementById("app")!;
interface ISerializedError {
    tag?: string;
    message: string;
    source?: string | EventTarget | null;
    lineno?: number;
    colno?: number;
    stack?: string;
}

const showFatalError = (error?: unknown) => {
    let text;

    if (error instanceof LoadAudioError) {
        text =
            `Failed to load audio file "${error.details.filename}".\n` +
            `Stage: ${error.details.stage}\n` +
            (error.details.responseUrl ? `Response URL: ${error.details.responseUrl}\n` : "") +
            (error.details.status != null ? `Status: ${error.details.status} ${error.details.statusText}\n` : "") +
            (error.details.contentType ? `Content-Type: ${error.details.contentType}\n` : "") +
            (error.details.contentLength ? `Content-Length: ${error.details.contentLength}\n` : "") +
            (error.cause instanceof Error
                ? `Cause: ${error.cause.name}: ${error.cause.message}` : "");
    } else if (error instanceof Error) {
        text = `${error.name}: ${error.message}\n${error.stack ?? ""}`;
    } else {
        const e = error as ISerializedError;
        text =
            `Message: ${e.message}\n` +
            (e.source ? `Source: ${e.source}\n` : "") +
            (e.lineno != null ? `Line: ${e.lineno}\n` : "") +
            (e.colno != null ? `Column: ${e.colno}\n` : "") +
            (e.stack ? `Stack: ${e.stack}\n` : "");
    }

    void requisitions.execute("showError", `Fatal error: ${text}`);

};

window.onerror = (message, source, lineno, colno, error) => {
    const txt = typeof message === "string" ? message : String(message);
    if (txt.includes("Script error") || txt.includes("ethereum")) {
        // Special handling for third‑party ethereum errors, which are common and not actionable for us.
        // Seen only on Brave browser so far, which injects a script for its built‑in crypto wallet.
        console.warn("Ignored third‑party ethereum error:", txt, source);

        return true;
    }

    if (error instanceof Error) {
        showFatalError(error);
    } else {
        showFatalError({
            message: String(message),
            source,
            lineno: lineno ?? undefined,
            colno: colno ?? undefined,
        });
    }

    return true;
};

window.onunhandledrejection = (event) => {
    showFatalError(event.reason);
};

try {
    // The first paint already uses the language the browser asks for, before any setting is read.
    Messages.setLanguage();

    render(<App />, root);

    if (navigator.webdriver) {
        window.__e2e = {
            requisitions: requisitions as unknown as Window["__e2e"] extends { requisitions: infer R; } ? R : never,
        };
    }
} catch (error) {
    console.error("Fatal error during initial render:", error);

    render(
        <Container
            orientation={Orientation.TopDown}
            crossAlignment={ChildAlignment.Center}
        >
            <Icon
                src={`${import.meta.env.BASE_URL}logo.svg`}
                alt="App Icon"
                style={{ width: "300px", height: "300px", marginBottom: "20px" }}
            />
            <Label messageType={MessageType.Info} wrap>
                <b>Animada Score Book</b> needs your permission to play sound on iOS devices.
                Without that permission, the app cannot function correctly.
            </Label>
        </Container>,
        root
    );
}
