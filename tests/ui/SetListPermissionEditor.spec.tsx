/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { cleanup, render, waitFor, type RenderResult } from "@testing-library/preact";
import { createRef } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ISetListInfo } from "../../src/core/DatabaseTypes.js";
import type { IGroupRow, ScoreBookDataModel } from "../../src/core/ScoreBookDataModel.js";
import { SetListPermissionEditor } from "../../src/ui/SetListPermissionEditor.js";
import { testPortableId } from "../portable-id.js";

const id = testPortableId;

const sampleGroups: IGroupRow[] = [
    {
        id: id(1), name: "World", description: "Public access", colorIndex: 0,
        adminId: null, hasPassword: false, lastLogin: null, createdAt: "2024-01-01",
    },
    {
        id: id(2), name: "Admins", description: "System administrators", colorIndex: 1,
        adminId: id(1), hasPassword: true, lastLogin: null, createdAt: "2024-01-01",
    },
    {
        id: id(3), name: "Percussion", description: "", colorIndex: 2,
        adminId: id(1), hasPassword: false, lastLogin: null, createdAt: "2024-02-01",
    },
    {
        id: id(4), name: "Vocals", description: "", colorIndex: 3,
        adminId: null, hasPassword: false, lastLogin: null, createdAt: "2024-03-01",
    },
];

const shareGroups = [
    { id: id(3), name: "Percussion" },
    { id: id(4), name: "Vocals" },
];

const createList = (): ISetListInfo => {
    return {
        id: id(10), name: "Auftritt", tagId: id(40), revision: 1, memberCount: 2,
        groups: [{ groupId: id(3), writable: false }],
        ownerId: id(1), ownerName: "Administrator", editable: true, managesAccess: true,
    };
};

describe("SetListPermissionEditor", { concurrent: false }, () => {
    let renderResult: RenderResult | null = null;
    let changeSetListAccess: ReturnType<typeof vi.fn>;

    const openEditor = async (): Promise<{ current: SetListPermissionEditor | null }> => {
        const dataModel = {
            listGroups: vi.fn().mockResolvedValue(sampleGroups),
            listShareGroups: vi.fn().mockResolvedValue(shareGroups),
            changeSetListAccess,
        } as unknown as ScoreBookDataModel;

        const ref = createRef<SetListPermissionEditor | null>();
        renderResult = render(
            <SetListPermissionEditor ref={ref} dataModel={dataModel} />,
        );

        const target = document.createElement("div");
        document.body.appendChild(target);
        ref.current!.open(target.getBoundingClientRect(), createList());
        target.remove();

        await waitFor(() => {
            expect(document.querySelectorAll(".perm-chip").length).toBeGreaterThan(0);
        });

        return ref;
    };

    beforeEach(() => {
        changeSetListAccess = vi.fn().mockResolvedValue({ success: true, revision: 2 });
    });

    afterEach(() => {
        renderResult?.unmount();
        cleanup();
        renderResult = null;
        vi.restoreAllMocks();
    });

    it("shows the owner and only the groups a list can be shared with", async () => {
        await openEditor();

        expect(document.querySelector("#setListPermissionEditorHeader")?.textContent).toContain("Administrator");

        const names = Array.from(document.querySelectorAll(".perm-chip")).map((chip) => {
            return chip.textContent.trim();
        });

        expect(names).toContain("Percussion");
        expect(names).toContain("Vocals");
        expect(names).not.toContain("World");
        expect(names).not.toContain("Admins");
    });

    it("grants and revokes groups read-only with the current revision", async () => {
        const ref = await openEditor();
        const editor = ref.current as unknown as {
            addGroup: (groupId: ReturnType<typeof id>) => void;
            removeGroup: (groupId: ReturnType<typeof id>) => void;
        };

        editor.addGroup(id(4));

        await waitFor(() => {
            expect(changeSetListAccess).toHaveBeenCalledWith(
                id(10), 1, [{ groupId: id(4), writable: false }], [],
            );
        });

        editor.removeGroup(id(3));

        await waitFor(() => {
            expect(changeSetListAccess).toHaveBeenLastCalledWith(id(10), 2, [], [id(3)]);
        });
    });

    it("reports a refused change and hides the editor", async () => {
        changeSetListAccess = vi.fn().mockResolvedValue({ success: false, error: "Permission denied." });

        const ref = await openEditor();
        const editor = ref.current as unknown as {
            addGroup: (groupId: ReturnType<typeof id>) => void;
        };

        editor.addGroup(id(4));

        await waitFor(() => {
            expect(document.querySelector("#setListPermissionEditor")?.textContent).toContain("Permission denied.");
            expect(document.querySelector("#setListPermissionEditor .perm-editor-layout")).toBeNull();
        });
    });
});
