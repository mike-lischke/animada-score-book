/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/preact";
import { createRef } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import { NotificationCenter } from "../../src/components/ui/NotificationCenter/NotificationCenter.js";
import type { IGroupRow, ISbDmScore, ScoreBookDataModel } from "../../src/core/ScoreBookDataModel.js";
import { SbDmEntityType } from "../../src/core/ScoreBookDataModel.js";
import { BulkPermissionDialog } from "../../src/ui/BulkPermissionDialog.js";
import { testPortableId } from "../portable-id.js";

const id = testPortableId;

const sampleGroups: IGroupRow[] = [
    {
        id: id(1), name: "World", description: "Public access", colorIndex: 0,
        adminId: null, hasPassword: false, lastLogin: null, createdAt: "2024-01-01"
    },
    {
        id: id(2), name: "Admins", description: "System administrators", colorIndex: 1,
        adminId: id(1), hasPassword: true, lastLogin: null, createdAt: "2024-01-01"
    },
    {
        id: id(3), name: "Percussion", description: "", colorIndex: 2,
        adminId: id(1), hasPassword: false, lastLogin: null, createdAt: "2024-02-01"
    },
    {
        id: id(4), name: "Vocals", description: "", colorIndex: 3,
        adminId: null, hasPassword: false, lastLogin: null, createdAt: "2024-03-01"
    },
];

const createScoreEntry = (scoreId: number, name: string): ISbDmScore => {
    return {
        type: SbDmEntityType.Score, id: id(scoreId), name, content: "{}", tagIds: [],
        state: { initialized: true, isLeaf: true, expanded: true, expandedOnce: true },
    };
};

describe("BulkPermissionDialog", { concurrent: false }, () => {
    let renderResult: RenderResult | null = null;
    let setPermissions: ReturnType<typeof vi.fn>;
    let showInfo: ReturnType<typeof vi.spyOn>;
    let onApplied: Mock<() => void>;

    const openDialog = async (scores: ISbDmScore[]): Promise<{ current: BulkPermissionDialog | null }> => {
        const dataModel = {
            listGroups: vi.fn().mockResolvedValue(sampleGroups),
            setPermissions,
        } as unknown as ScoreBookDataModel;

        const ref = createRef<BulkPermissionDialog | null>();
        renderResult = render(
            <BulkPermissionDialog ref={ref} dataModel={dataModel} onApplied={onApplied} />,
        );

        ref.current!.open(scores);

        await waitFor(() => {
            expect(document.querySelectorAll(".perm-chip").length).toBeGreaterThan(0);
        });

        return ref;
    };

    beforeEach(() => {
        setPermissions = vi.fn().mockResolvedValue(undefined);
        onApplied = vi.fn();
        showInfo = vi.spyOn(NotificationCenter, "showInfo").mockResolvedValue(undefined);
    });

    afterEach(() => {
        renderResult?.unmount();
        cleanup();
        renderResult = null;
        vi.restoreAllMocks();
    });

    it("applies the read, write and remove changes to every selected score", async () => {
        const ref = await openDialog([createScoreEntry(100, "Surdo"), createScoreEntry(101, "Caixa")]);

        const dialog = ref.current as unknown as {
            moveGroup: (groupId: ReturnType<typeof id>, zone: string) => void;
        };

        dialog.moveGroup(id(3), "read");
        dialog.moveGroup(id(4), "write");
        dialog.moveGroup(id(1), "remove");

        await waitFor(() => {
            expect(document.querySelector<HTMLButtonElement>("#bulkPermissionApply")!.disabled).toBe(false);
        });

        fireEvent.click(document.querySelector("#bulkPermissionApply")!);

        const addGroups = [
            { groupId: id(3), writable: false },
            { groupId: id(4), writable: true },
        ];
        const removeGroups = [{ groupId: id(1) }];

        await waitFor(() => {
            expect(setPermissions).toHaveBeenCalledWith("score", id(100), undefined, addGroups, removeGroups);
            expect(setPermissions).toHaveBeenCalledWith("score", id(101), undefined, addGroups, removeGroups);
            expect(onApplied).toHaveBeenCalledOnce();
            expect(showInfo).toHaveBeenCalledWith({ key: "library.bulkPermissionDone", params: { count: 2 } });
        });
    });

    it("never grants write access to the World group", async () => {
        const ref = await openDialog([createScoreEntry(100, "Surdo")]);

        const dialog = ref.current as unknown as {
            moveGroup: (groupId: ReturnType<typeof id>, zone: string) => void;
        };

        dialog.moveGroup(id(1), "write");

        await waitFor(() => {
            const writeZone = document.querySelectorAll(".perm-drop-zone")[1];
            expect(writeZone.querySelector(".perm-chip")).toBeNull();
            expect(document.querySelector<HTMLButtonElement>("#bulkPermissionApply")!.disabled).toBe(true);
        });
    });

    it("reports a failed score and keeps the dialog open", async () => {
        setPermissions = vi.fn()
            .mockResolvedValueOnce(undefined)
            .mockRejectedValueOnce(new Error("Permission denied."));

        const ref = await openDialog([createScoreEntry(100, "Surdo"), createScoreEntry(101, "Caixa")]);

        const dialog = ref.current as unknown as {
            moveGroup: (groupId: ReturnType<typeof id>, zone: string) => void;
        };

        dialog.moveGroup(id(3), "read");

        await waitFor(() => {
            expect(document.querySelector<HTMLButtonElement>("#bulkPermissionApply")!.disabled).toBe(false);
        });

        fireEvent.click(document.querySelector("#bulkPermissionApply")!);

        await waitFor(() => {
            expect(document.body.textContent).toContain("1 of 2 scores could not be updated: Permission denied.");
            expect(document.querySelector("#bulkPermissionDialog")).not.toBeNull();
            expect(onApplied).toHaveBeenCalledOnce();
        });
    });
});
