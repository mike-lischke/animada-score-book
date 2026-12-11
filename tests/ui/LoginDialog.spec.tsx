/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { cleanup, render, type RenderResult } from "@testing-library/preact";
import { createRef } from "preact";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiErrorCode } from "../../src/core/types/api.js";
import type { ILoginResult, ScoreBookDataModel } from "../../src/core/ScoreBookDataModel.js";
import { LoginDialog } from "../../src/ui/LoginDialog.js";
import { requireCurrent } from "../unit-test-helpers.js";

/** Exposes the sign-in attempt a click on the login button starts. */
class TestableLoginDialog extends LoginDialog {
    public testAttemptLogin(): Promise<void> {
        // @ts-expect-error, because we are accessing a private method.
        return this.attemptLogin();
    }
}

/**
 * Builds the part of the data model the dialog uses.
 *
 * @param login The sign-in the test expects the dialog to attempt.
 *
 * @returns The model stub.
 */
const createModel = (login: () => Promise<ILoginResult>): ScoreBookDataModel => {
    return {
        login,
        groupLogin: () => {
            return Promise.resolve<ILoginResult>({ ok: false, answered: true });
        },
        listPublicGroups: () => {
            return Promise.resolve<string[]>([]);
        },
    } as unknown as ScoreBookDataModel;
};

describe("LoginDialog", () => {
    let renderResult: RenderResult | null = null;

    /**
     * Renders the dialog and gives it the credentials a test enters.
     *
     * @param model The data model stub the dialog signs in with.
     * @param email The address in the email field.
     * @param password The password in the password field.
     *
     * @returns The mounted dialog.
     */
    const createDialog = (model: ScoreBookDataModel, email = "someone@example.com",
        password = "secret"): TestableLoginDialog => {
        const dialogRef = createRef<TestableLoginDialog>();
        renderResult = render(<TestableLoginDialog ref={dialogRef} dataModel={model} />);

        const dialog = requireCurrent(dialogRef);
        dialog.state = { ...dialog.state, email, password };

        return dialog;
    };

    afterEach(() => {
        renderResult?.unmount();
        cleanup();
        renderResult = null;
        vi.restoreAllMocks();
    });

    it("requires an email address and a password before it asks the backend", async () => {
        const login = vi.fn<() => Promise<ILoginResult>>();
        const dialog = createDialog(createModel(login), "", "");

        await dialog.testAttemptLogin();

        expect(dialog.state.errorMessage).toBe("Email address and password are required.");
        expect(login).not.toHaveBeenCalled();
    });

    it("shows the catalog text for the reason the backend stated", async () => {
        const login = vi.fn<() => Promise<ILoginResult>>().mockResolvedValue({
            ok: false,
            answered: true,
            code: ApiErrorCode.InvalidCredentials,
        });
        const dialog = createDialog(createModel(login));

        await dialog.testAttemptLogin();

        expect(dialog.state.errorMessage).toBe("The email address or the password is not correct.");
    });

    it("falls back to the generic text when the backend states no reason", async () => {
        const login = vi.fn<() => Promise<ILoginResult>>().mockResolvedValue({ ok: false, answered: true });
        const dialog = createDialog(createModel(login));

        await dialog.testAttemptLogin();

        expect(dialog.state.errorMessage).toBe("The request could not be completed. Please try again.");
    });

    it("reports an unreachable backend as such, not as wrong credentials", async () => {
        const login = vi.fn<() => Promise<ILoginResult>>().mockResolvedValue({ ok: false, answered: false });
        const dialog = createDialog(createModel(login));

        await dialog.testAttemptLogin();

        expect(dialog.state.errorMessage).toBe("The server is not reachable. Try again later.");
    });
});
