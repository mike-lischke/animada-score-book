/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { act, fireEvent, render, screen, within } from "@testing-library/preact";
import { createRef } from "preact";
import { describe, expect, it } from "vitest";

import { ReleaseNotesDialog } from "../../src/components/ui/composites/ReleaseNotesDialog.js";
import { Messages } from "../../src/i18n/Messages.js";

describe("ReleaseNotesDialog", () => {
    it("opens on the release notes and shows licenses on the second page", async () => {
        const dialogRef = createRef<ReleaseNotesDialog | null>();
        render(<ReleaseNotesDialog ref={dialogRef} />);

        await act(() => {
            dialogRef.current?.open();
        });

        const notesLabel = Messages.text("footer.releaseNotes");
        const licensesLabel = Messages.text("footer.licensesAndCredits");
        const dialog = within(screen.getByRole("dialog", { name: notesLabel }));
        expect(dialog.getByRole("button", { name: notesLabel }).getAttribute("aria-pressed")).toBe("true");
        expect(dialog.queryByText(/Permission is hereby granted/)).toBeNull();

        fireEvent.click(dialog.getByRole("button", { name: licensesLabel }));

        const credits = within(screen.getByRole("dialog", { name: licensesLabel }));
        expect(credits.getByText(/Permission is hereby granted/)).toBeDefined();
        expect(credits.getByRole("link", { name: "BananaDrum" })).toBeDefined();

        fireEvent.click(credits.getByRole("button", { name: Messages.text("action.close") }));
        await act(() => {
            dialogRef.current?.open();
        });

        expect(screen.getByRole("dialog", { name: notesLabel })).toBeDefined();
    });
});
