/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { createRef, type ComponentChild } from "preact";

import { NotificationCenter } from "../components/ui/NotificationCenter/NotificationCenter.js";
import { Button } from "../components/ui/framework/Button.js";
import { Container } from "../components/ui/framework/Container.js";
import { Dialog } from "../components/ui/framework/Dialog.js";
import { Icon } from "../components/ui/framework/Icon.js";
import { Label } from "../components/ui/framework/Label.js";
import { UIIcon } from "../components/ui/framework/UIIcon.js";
import { UIComponent, type ICommonUIProperties } from "../components/ui/framework/UIComponent.js";
import { ChildAlignment, MessageType, Orientation } from "../components/ui/framework/ui-types.js";
import type { IGroupRow, ISbDmScore, ScoreBookDataModel } from "../core/ScoreBookDataModel.js";
import { TagPalette } from "../core/TagPalette.js";
import { Messages, type MessageKey } from "../i18n/Messages.js";
import { PortableIds, type PortableId } from "../supplement/PortableIds.js";

/** The well-known name of the World group, matching the backend constant. */
const worldGroupName = "World";

/** The well-known name of the Admins group. Admins have full access — exclude from the pool. */
const adminGroupName = "Admins";

const dragType = "application/x-bulk-perm-group";

type PermissionZone = "pool" | "read" | "write" | "remove";

interface IBulkPermissionDialogProperties extends ICommonUIProperties {
    dataModel: ScoreBookDataModel;

    /** Called after permissions were written, so the library can show the current state. */
    onApplied: () => void;
}

interface IBulkPermissionDialogState {
    scores: ISbDmScore[];
    allGroups: IGroupRow[];
    readGroupIds: Set<PortableId>;
    writeGroupIds: Set<PortableId>;
    removeGroupIds: Set<PortableId>;
    loading: boolean;
    busy: boolean;
    errorMessage: string;
}

/**
 * The modal editor that changes the group access of several scores at once. The chips in the three drop zones are
 * changes that will be applied to every selected score; groups left in the pool stay untouched.
 */
export class BulkPermissionDialog extends UIComponent<IBulkPermissionDialogProperties, IBulkPermissionDialogState> {
    private dialogRef = createRef<Dialog | null>();
    private dragGroupId: PortableId | undefined;

    public constructor(props: IBulkPermissionDialogProperties) {
        super(props);

        this.state = {
            scores: [],
            allGroups: [],
            readGroupIds: new Set(),
            writeGroupIds: new Set(),
            removeGroupIds: new Set(),
            loading: false,
            busy: false,
            errorMessage: "",
        };
    }

    /**
     * Opens the editor for the given scores.
     *
     * @param scores The scores whose permissions are to be changed together.
     */
    public open(scores: readonly ISbDmScore[]): void {
        this.setState({
            scores: [...scores],
            readGroupIds: new Set(),
            writeGroupIds: new Set(),
            removeGroupIds: new Set(),
            loading: true,
            busy: false,
            errorMessage: "",
        }, () => {
            this.dialogRef.current?.open();
        });

        void this.loadGroups();
    }

    public override render(): ComponentChild {
        const { scores, loading, busy, errorMessage } = this.state;

        const title = Messages.format("library.bulkPermissionTitle", { count: scores.length });
        const actions = this.renderActions();

        let content: ComponentChild;
        if (loading) {
            content = <Label caption={Messages.text("common.loading")} />;
        } else {
            content = this.renderEditor();
        }

        return (
            <Dialog
                ref={this.dialogRef}
                id="bulkPermissionDialog"
                className="bulk-permission-dialog"
                caption={title}
                icon={<Icon src={UIIcon.Key} />}
                closeOnBackdropClick={!busy}
                actions={actions}
            >
                <Container className="bulk-permission-body" orientation={Orientation.TopDown}
                    crossAlignment={ChildAlignment.Stretch}>
                    {errorMessage && <Label messageType={MessageType.Error} caption={errorMessage} wrap />}
                    <Label className="bulk-permission-hint" caption={Messages.text("library.bulkPermissionHint")}
                        wrap />
                    {content}
                </Container>
            </Dialog>
        );
    }

    /**
     * @returns The buttons of the dialog.
     */
    private renderActions(): ComponentChild[] {
        const { busy, loading, readGroupIds, writeGroupIds, removeGroupIds } = this.state;
        const hasChanges = readGroupIds.size + writeGroupIds.size + removeGroupIds.size > 0;

        return [
            <Button key="cancel" type="button" caption={Messages.text("action.cancel")} disabled={busy}
                onClick={this.handleCancel} />,
            <Button key="apply" id="bulkPermissionApply" type="button" isDefault
                disabled={busy || loading || !hasChanges} onClick={this.handleApply}>
                <Icon src={UIIcon.Check} />
                <span>{Messages.text("action.save")}</span>
            </Button>,
        ];
    }

    /**
     * @returns The three permission zones and the group pool.
     */
    private renderEditor(): ComponentChild {
        const { allGroups, readGroupIds, writeGroupIds, removeGroupIds } = this.state;

        const poolGroups = allGroups.filter((group) => {
            return !readGroupIds.has(group.id) && !writeGroupIds.has(group.id) && !removeGroupIds.has(group.id);
        });
        const readGroups = allGroups.filter((group) => {
            return readGroupIds.has(group.id);
        });
        const writeGroups = allGroups.filter((group) => {
            return writeGroupIds.has(group.id);
        });
        const removeGroups = allGroups.filter((group) => {
            return removeGroupIds.has(group.id);
        });

        const hasAssignedGroups = readGroups.length + writeGroups.length + removeGroups.length > 0;

        let poolHint: ComponentChild = undefined;
        if (poolGroups.length === 0) {
            const hintKey: MessageKey = hasAssignedGroups ? "perm.allGroupsAssigned" : "library.bulkPermissionNoGroups";
            poolHint = <span class="perm-drop-hint">{Messages.text(hintKey)}</span>;
        }

        return (
            <Container className="perm-editor-layout" orientation={Orientation.LeftToRight} gap="12px">
                <Container className="perm-editor-left" orientation={Orientation.TopDown} gap="8px">
                    {this.renderZone("perm.read", "read", readGroups, this.handleDragOverRead, this.handleDropOnRead)}
                    {this.renderZone("perm.write", "write", writeGroups, this.handleDragOverWrite,
                        this.handleDropOnWrite)}
                    {this.renderZone("perm.remove", "remove", removeGroups, this.handleDragOverRemove,
                        this.handleDropOnRemove)}
                </Container>
                <Container className="perm-editor-right" orientation={Orientation.TopDown} gap="4px">
                    <Label caption={Messages.text("perm.groups")} className="perm-column-title" />
                    <div class="perm-group-pool" onDragOver={this.handleDragOverPool}
                        onDrop={this.handleDropOnPool}>
                        {poolGroups.map((group) => {
                            return this.renderGroupChip(group, "pool");
                        })}
                        {poolHint}
                    </div>
                </Container>
            </Container>
        );
    }

    /**
     * @param captionKey The catalog key of the zone caption.
     * @param zone The zone identifier.
     * @param groups The groups currently in the zone.
     * @param onDragOver The drag-over handler of the zone.
     * @param onDrop The drop handler of the zone.
     *
     * @returns One permission drop zone.
     */
    private renderZone(captionKey: MessageKey, zone: Exclude<PermissionZone, "pool">, groups: IGroupRow[],
        onDragOver: (e: DragEvent) => void, onDrop: (e: DragEvent) => void): ComponentChild {
        let hint: ComponentChild = undefined;
        if (groups.length === 0) {
            hint = <span class="perm-drop-hint">{Messages.text("perm.dropHere")}</span>;
        }

        const className = `perm-drop-zone perm-drop-zone-${zone}`;

        return (
            <Container orientation={Orientation.TopDown} gap="4px">
                <Label caption={Messages.text(captionKey)} className="perm-column-title" />
                <div class={className} onDragOver={onDragOver} onDrop={onDrop}>
                    {groups.map((group) => {
                        return this.renderGroupChip(group, zone);
                    })}
                    {hint}
                </div>
            </Container>
        );
    }

    /**
     * @param group The group the chip shows.
     * @param zone The zone the chip sits in.
     *
     * @returns One draggable group chip.
     */
    private renderGroupChip(group: IGroupRow, zone: PermissionZone): ComponentChild {
        const colour = TagPalette.colourAt(group.colorIndex).color;

        let removeButton: ComponentChild = undefined;
        if (zone !== "pool") {
            removeButton = (
                <Button
                    imageOnly
                    className="perm-chip-remove"
                    onClick={(e) => {
                        e.stopPropagation();
                        this.moveGroup(group.id, "pool");
                    }}
                >
                    <Icon src={UIIcon.Close} />
                </Button>
            );
        }

        return (
            <span
                class="perm-chip"
                draggable={true}
                onDragStart={(e) => {
                    this.handleDragStart(e, group.id);
                }}
                onDragEnd={this.handleDragEnd}
                style={{ borderColor: colour, backgroundColor: `color-mix(in srgb, ${colour} 20%, transparent)` }}
            >
                {group.name}
                {removeButton}
            </span>
        );
    }

    private handleCancel = (): void => {
        if (!this.state.busy) {
            this.dialogRef.current?.close(true);
        }
    };

    private handleApply = (): void => {
        void this.applyChanges();
    };

    private async loadGroups(): Promise<void> {
        try {
            const groups = await this.props.dataModel.listGroups();
            this.setState({
                allGroups: groups.filter((group) => {
                    return group.name !== adminGroupName;
                }),
                loading: false,
            });
        } catch (error) {
            this.setState({ loading: false, errorMessage: (error as Error).message });
        }
    }

    private async applyChanges(): Promise<void> {
        const { dataModel, onApplied } = this.props;
        const { scores, allGroups, readGroupIds, writeGroupIds, removeGroupIds, busy } = this.state;

        if (busy || scores.length === 0) {
            return;
        }

        const worldGroup = allGroups.find((group) => {
            return group.name === worldGroupName;
        });

        const addGroups: Array<{ groupId: PortableId; writable: boolean; }> = [];
        for (const groupId of readGroupIds) {
            addGroups.push({ groupId, writable: false });
        }

        for (const groupId of writeGroupIds) {
            addGroups.push({ groupId, writable: groupId !== worldGroup?.id });
        }

        const removeGroups = Array.from(removeGroupIds, (groupId) => {
            return { groupId };
        });

        this.setState({ busy: true, errorMessage: "" });

        const results = await Promise.allSettled(scores.map((score) => {
            return dataModel.setPermissions("score", score.id, undefined,
                addGroups.length > 0 ? addGroups : undefined,
                removeGroups.length > 0 ? removeGroups : undefined);
        }));

        const failures = results.filter((result): result is PromiseRejectedResult => {
            return result.status === "rejected";
        });

        if (failures.length > 0) {
            const reason = failures[0].reason instanceof Error
                ? failures[0].reason.message
                : String(failures[0].reason);

            this.setState({
                busy: false,
                errorMessage: Messages.format("library.bulkPermissionPartial", {
                    count: failures.length,
                    total: scores.length,
                    reason,
                }),
            });

            if (failures.length < scores.length) {
                onApplied();
            }

            return;
        }

        this.setState({ busy: false });
        this.dialogRef.current?.close(false);
        void NotificationCenter.showInfo({
            key: "library.bulkPermissionDone",
            params: { count: scores.length },
        });
        onApplied();
    }

    private moveGroup(groupId: PortableId, zone: PermissionZone): void {
        const { allGroups } = this.state;
        const group = allGroups.find((candidate) => {
            return candidate.id === groupId;
        });

        if (group === undefined || (zone === "write" && group.name === worldGroupName)) {
            return;
        }

        this.setState((previous) => {
            const read = new Set(previous.readGroupIds);
            read.delete(groupId);

            const write = new Set(previous.writeGroupIds);
            write.delete(groupId);

            const remove = new Set(previous.removeGroupIds);
            remove.delete(groupId);

            switch (zone) {
                case "read": {
                    read.add(groupId);

                    break;
                }

                case "write": {
                    write.add(groupId);

                    break;
                }

                case "remove": {
                    remove.add(groupId);

                    break;
                }

                default: {
                    break;
                }
            }

            return {
                readGroupIds: read,
                writeGroupIds: write,
                removeGroupIds: remove,
                errorMessage: "",
            };
        });
    }

    private handleDragStart = (e: DragEvent, groupId: PortableId): void => {
        e.dataTransfer!.setData(dragType, String(groupId));
        (e.target as HTMLElement).classList.add("dragging");
        this.dragGroupId = groupId;
    };

    private handleDragEnd = (e: DragEvent): void => {
        (e.target as HTMLElement).classList.remove("dragging");
        this.dragGroupId = undefined;
    };

    private handleDragOverRead = (e: DragEvent): void => {
        e.preventDefault();
    };

    private handleDragOverRemove = (e: DragEvent): void => {
        e.preventDefault();
    };

    private handleDragOverPool = (e: DragEvent): void => {
        e.preventDefault();
    };

    private handleDragOverWrite = (e: DragEvent): void => {
        if (this.dragGroupId === undefined) {
            return;
        }

        const { allGroups } = this.state;
        const group = allGroups.find((candidate) => {
            return candidate.id === this.dragGroupId;
        });

        if (group?.name === worldGroupName) {
            e.dataTransfer!.dropEffect = "none";

            return;
        }

        e.preventDefault();
    };

    private handleDropOnRead = (e: DragEvent): void => {
        this.handleDrop(e, "read");
    };

    private handleDropOnWrite = (e: DragEvent): void => {
        this.handleDrop(e, "write");
    };

    private handleDropOnRemove = (e: DragEvent): void => {
        this.handleDrop(e, "remove");
    };

    private handleDropOnPool = (e: DragEvent): void => {
        this.handleDrop(e, "pool");
    };

    private handleDrop(e: DragEvent, zone: PermissionZone): void {
        e.preventDefault();

        const raw = e.dataTransfer?.getData(dragType);
        if (!raw) {
            return;
        }

        const groupId = PortableIds.parsePortableId(raw);
        if (groupId === undefined) {
            return;
        }

        this.moveGroup(groupId, zone);
    }
}
