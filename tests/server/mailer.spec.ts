/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { describe, expect, it } from "vitest";

import { ConfirmationReason, Mailer } from "../../src/server/Mailer.js";

const baseMail = {
    to: "someone@example.com",
    link: "https://scores.example.com/api?action=confirmRegistration&token=abc",
    validHours: 24,
};

describe("Mailer.senderOf", () => {
    const account = {
        host: "smtp.example.com",
        port: 587,
        secure: false,
        user: "info@example.com",
        password: "secret",
        from: "",
    };

    it("uses a configured address unchanged", () => {
        expect(Mailer.senderOf({ ...account, from: "no-reply@example.com" })).toBe("no-reply@example.com");
        expect(Mailer.senderOf({ ...account, from: "Animada <no-reply@example.com>" }))
            .toBe("Animada <no-reply@example.com>");
    });

    it("pairs a display name with the SMTP account", () => {
        expect(Mailer.senderOf({ ...account, from: "Animada Score Book Admin" }))
            .toEqual({ name: "Animada Score Book Admin", address: "info@example.com" });
    });

    it("sends from the SMTP account when no sender is configured", () => {
        expect(Mailer.senderOf(account)).toBe("info@example.com");
    });

    it("reports a configuration without any address", () => {
        expect(Mailer.senderOf({ ...account, user: "", from: "Animada Score Book Admin" })).toBeUndefined();
        expect(Mailer.senderOf({ ...account, user: "" })).toBeUndefined();
    });
});

describe("Mailer.composeConfirmation", () => {
    it("names the administrator who created the account", () => {
        const message = Mailer.composeConfirmation({
            ...baseMail, reason: ConfirmationReason.Activation, invitedBy: "Maria Souza",
        });

        expect(message.text).toContain("Maria Souza created an Animada Score Book account");
        expect(message.html).toContain("Maria Souza created an Animada Score Book account");
    });

    it("falls back to an unnamed administrator when the creator is unknown", () => {
        const message = Mailer.composeConfirmation({
            ...baseMail, reason: ConfirmationReason.Activation,
        });

        expect(message.text).toContain("An administrator created an Animada Score Book account");
    });

    it("keeps the creator out of the other mails", () => {
        const message = Mailer.composeConfirmation({
            ...baseMail, reason: ConfirmationReason.InitialAdmin, invitedBy: "Maria Souza",
        });

        expect(message.text).not.toContain("Maria Souza");
        expect(message.html).not.toContain("Maria Souza");
    });

    it("labels the button with what the link asks for", () => {
        const activation = Mailer.composeConfirmation({ ...baseMail, reason: ConfirmationReason.Activation });
        const registration = Mailer.composeConfirmation({ ...baseMail, reason: ConfirmationReason.Registration });

        expect(activation.html).toContain("Choose your password");
        expect(activation.text).toContain("choose your password");
        expect(registration.html).toContain("Confirm address");
    });

    it("places the illustration it names beside the text", () => {
        const message = Mailer.composeConfirmation({
            ...baseMail,
            reason: ConfirmationReason.Registration,
            illustrationUrl: "https://scores.example.com/mail/banjo-player.png",
        });

        expect(message.html).toContain("src=\"https://scores.example.com/mail/banjo-player.png\"");
        expect(message.text).not.toContain("banjo-player");
    });

    it("leaves the illustration out when the mail names none", () => {
        const message = Mailer.composeConfirmation({ ...baseMail, reason: ConfirmationReason.Registration });

        expect(message.html).not.toContain("<img");
    });

    it("escapes the markup-significant characters of the link", () => {
        const message = Mailer.composeConfirmation({
            ...baseMail, reason: ConfirmationReason.Registration, link: "https://example.com/?a=1&b=2",
        });

        expect(message.html).toContain("https://example.com/?a=1&amp;b=2");
        expect(message.text).toContain("https://example.com/?a=1&b=2");
    });
});
