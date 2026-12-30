/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { createRef, type ComponentChild, type RefObject } from "preact";

import { Button } from "../components/ui/framework/Button.js";
import { UIIcon } from "../components/ui/framework/UIIcon.js";
import { ConfirmDialog } from "../components/ui/composites/ConfirmDialog.js";
import { Container } from "../components/ui/framework/Container.js";
import { Icon } from "../components/ui/framework/Icon.js";
import { Label } from "../components/ui/framework/Label.js";
import { Orientation } from "../components/ui/framework/ui-types.js";
import { UIComponent, ComponentPlacement, type ICommonUIProperties } from "../components/ui/framework/UIComponent.js";
import { Popup } from "../components/ui/framework/Popup.js";
import type {
    IGroupRow, ISbDmPermissionInfo, ISbDmScore, ScoreBookDataModel,
} from "../core/ScoreBookDataModel.js";
import { TagPalette } from "../core/TagPalette.js";
import { Messages } from "../i18n/Messages.js";
import { PortableIds, type PortableId } from "../supplement/PortableIds.js";
import type { Mutable } from "../core/types/general.js";

/** The well-known name of the World group, matching the backend constant. */
const worldGroupName = "World";

/** The well-known name of the Admins group. Admins have full access — exclude from the pool. */
const adminGroupName = "Admins";

interface IPermissionEditorProperties extends ICommonUIProperties {
    dataModel: ScoreBookDataModel;

    /** Called after permissions are saved, with the updated entry. */
    onSaved: (entry: ISbDmScore) => void;

    /** Ref to the app-level ConfirmDialog for confirmation prompts. */
    confirmRef: RefObject<ConfirmDialog | null>;
}

interface IPermissionEditorState {
    errorMessage: string;

    /** The entry whose permissions we are editing. */
    entry?: ISbDmScore;

    ownerName: string;
    allGroups: IGroupRow[];

    /** Group IDs with read access. */
    readGroupIds: Set<PortableId>;

    /** Group IDs with write access (subset of readGroupIds). */
    writeGroupIds: Set<PortableId>;
}

const dragType = "application/x-perm-group";

export class PermissionEditor extends UIComponent<IPermissionEditorProperties, IPermissionEditorState> {
    private popupRef = createRef<Popup | null>();
    private dragGroupId: PortableId | undefined;

    public constructor(props: IPermissionEditorProperties) {
        super(props);

        this.state = {
            errorMessage: "",
            ownerName: "",
            allGroups: [],
            readGroupIds: new Set(),
            writeGroupIds: new Set(),
        };
    }

    /**
     * Opens the permission editor for the given score library entry.
     *
     * @param target The viewport rectangle of the score entry.
     * @param entry The data model entry whose permissions are being edited.
     */
    public async open(target: DOMRect, entry: ISbDmScore): Promise<void> {
        const { dataModel } = this.props;
        const entityType = "score";

        this.setState({ errorMessage: "", entry }, () => {
            this.popupRef.current?.openAtRect(target);
        });

        try {
            const [perm, users, groups] = await Promise.all([
                dataModel.getPermissions(entityType, entry.id),
                dataModel.listUsers(),
                dataModel.listGroups(),
            ]);

            let ownerName = Messages.text("perm.inherited");

            if (perm?.ownerId != null) {
                const owner = users.find((u) => {
                    return u.id === perm.ownerId;
                });

                ownerName = owner ? owner.displayName : `User #${perm.ownerId}`;
            }

            const readGroupIds = new Set<PortableId>();
            const writeGroupIds = new Set<PortableId>();

            if (perm?.groups) {
                // The World group must never have write access.
                const worldGroup = groups.find((g) => {
                    return g.name === worldGroupName;
                });

                for (const g of perm.groups) {
                    readGroupIds.add(g.groupId);

                    if (g.writable && g.groupId !== worldGroup?.id) {
                        writeGroupIds.add(g.groupId);
                    }
                }
            }

            // Sync state with the entry's current perm (the single source of truth).
            // If the entry was edited before without closing, its perm already
            // reflects the latest saved state.
            if (entry.perm) {
                for (const id of entry.perm.groupIds) {
                    readGroupIds.add(id);
                }
            }

            this.setState({
                allGroups: groups.filter((g) => {
                    return g.name !== adminGroupName;
                }),
                readGroupIds,
                writeGroupIds,
                ownerName,
            });
        } catch (e) {
            this.setState({ errorMessage: (e as Error).message });
        }
    }

    public render(): ComponentChild {
        const { errorMessage, ownerName, allGroups, readGroupIds, writeGroupIds } = this.state;

        const poolGroups = allGroups.filter((g) => {
            return !readGroupIds.has(g.id) && g.name !== adminGroupName;
        });

        const readGroups = allGroups.filter((g) => {
            return readGroupIds.has(g.id);
        });

        const writeGroups = allGroups.filter((g) => {
            return writeGroupIds.has(g.id);
        });

        return (
            <Popup
                id="permissionEditor"
                ref={this.popupRef}
                showArrow
                focusOnOpen
                animate={false}
                header={<Label id="permissionEditorHeader"
                    caption={Messages.format("perm.owner", { name: ownerName })} />}
                placement={ComponentPlacement.LeftCenter}

                /* The arrow sticks out 6 px, so this gap makes its tip touch the button that opened the editor. */
                offset={6}
            >
                {errorMessage && <Label caption={errorMessage} />}
                {!errorMessage && (
                    <Container
                        className="perm-editor-layout"
                        orientation={Orientation.LeftToRight}
                        gap="12px"
                    >
                        <Container
                            className="perm-editor-left"
                            orientation={Orientation.TopDown}
                            gap="8px"
                        >
                            <Container orientation={Orientation.TopDown} gap="4px">
                                <Label caption={Messages.text("perm.read")} className="perm-column-title" />
                                <div
                                    class="perm-drop-zone"
                                    onDragOver={this.handleDragOver}
                                    onDrop={this.handleDropOnRead}
                                >
                                    {readGroups.map((g) => {
                                        return this.renderGroupChip(g, false, () => {
                                            this.removeReadGroup(g.id);
                                        });
                                    })}
                                    {readGroups.length === 0 && (
                                        <span class="perm-drop-hint">{Messages.text("perm.dropHere")}</span>
                                    )}
                                </div>
                            </Container>

                            <Container orientation={Orientation.TopDown} gap="4px">
                                <Label caption={Messages.text("perm.write")} className="perm-column-title" />
                                <div
                                    class="perm-drop-zone"
                                    onDragOver={this.handleDragOverWrite}
                                    onDrop={this.handleDropOnWrite}
                                >
                                    {writeGroups.map((g) => {
                                        return this.renderGroupChip(g, false, () => {
                                            this.removeWriteGroup(g.id);
                                        });
                                    })}
                                    {writeGroups.length === 0 && (
                                        <span class="perm-drop-hint">{Messages.text("perm.dropHere")}</span>
                                    )}
                                </div>
                            </Container>
                        </Container>

                        <Container
                            className="perm-editor-right"
                            orientation={Orientation.TopDown}
                            gap="4px"
                        >
                            <Label caption={Messages.text("perm.groups")} className="perm-column-title" />
                            <div class="perm-group-pool">
                                {poolGroups.map((g) => {
                                    return this.renderGroupChip(g, true);
                                })}
                                {poolGroups.length === 0 && (
                                    <span class="perm-drop-hint">{Messages.text("perm.allGroupsAssigned")}</span>
                                )}
                            </div>
                        </Container>
                    </Container>
                )}
            </Popup>
        );
    }

    private renderGroupChip(group: IGroupRow, draggable: boolean, onRemove?: () => void): ComponentChild {
        const colour = TagPalette.colourAt(group.colorIndex).color;

        return (
            <span
                class="perm-chip"
                draggable={draggable}
                onDragStart={draggable ? (e) => {
                    this.handleDragStart(e, group.id);
                } : undefined}
                onDragEnd={draggable ? this.handleDragEnd : undefined}
                style={{ borderColor: colour, backgroundColor: `color-mix(in srgb, ${colour} 20%, transparent)` }}
            >
                {group.name}
                {onRemove && (
                    <Button
                        imageOnly
                        className="perm-chip-remove"
                        onClick={(e) => {
                            e.stopPropagation();
                            onRemove();
                        }}
                    >
                        <Icon src={UIIcon.Close} />
                    </Button>
                )}
            </span>
        );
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

    private handleDropOnRead = (e: DragEvent): void => {
        e.preventDefault();
        const raw = e.dataTransfer?.getData(dragType);

        if (!raw) {
            return;
        }

        const groupId = PortableIds.parsePortableId(raw);

        if (groupId === undefined) {
            return;
        }

        this.addGroup(groupId, false);
    };

    private handleDropOnWrite = (e: DragEvent): void => {
        e.preventDefault();
        const { allGroups } = this.state;

        const raw = e.dataTransfer?.getData(dragType);

        if (!raw) {
            return;
        }

        const groupId = PortableIds.parsePortableId(raw);

        if (groupId === undefined) {
            return;
        }

        const group = allGroups.find((g) => {
            return g.id === groupId;
        });

        if (group?.name === worldGroupName) {
            return;
        }

        this.addGroup(groupId, true);
    };

    private handleDragOver = (e: DragEvent): void => {
        e.preventDefault();
    };

    private handleDragOverWrite = (e: DragEvent): void => {
        if (this.dragGroupId === undefined) {
            return;
        }

        const { allGroups } = this.state;
        const group = allGroups.find((g) => {
            return g.id === this.dragGroupId;
        });

        if (group?.name === worldGroupName) {
            e.dataTransfer!.dropEffect = "none";

            return;
        }

        e.preventDefault();
    };

    private addGroup(groupId: PortableId, writable: boolean): void {
        const { readGroupIds, writeGroupIds } = this.state;

        const nextRead = new Set(readGroupIds);

        nextRead.add(groupId);

        const nextWrite = new Set(writeGroupIds);

        if (writable) {
            nextWrite.add(groupId);
        }

        this.setState({ readGroupIds: nextRead, writeGroupIds: nextWrite }, () => {
            void this.saveChanges();
        });
    }

    private removeReadGroup(groupId: PortableId): void {
        const { readGroupIds, writeGroupIds } = this.state;

        const nextRead = new Set(readGroupIds);

        nextRead.delete(groupId);

        const nextWrite = new Set(writeGroupIds);

        nextWrite.delete(groupId);

        this.setState({ readGroupIds: nextRead, writeGroupIds: nextWrite }, () => {
            void this.saveChanges();
        });
    }

    private removeWriteGroup(groupId: PortableId): void {
        const { writeGroupIds } = this.state;

        const nextWrite = new Set(writeGroupIds);

        nextWrite.delete(groupId);

        this.setState({ writeGroupIds: nextWrite }, () => {
            void this.saveChanges();
        });
    }

    private saveChanges = async (): Promise<void> => {
        const { dataModel, onSaved } = this.props;
        const { entry, readGroupIds, writeGroupIds, allGroups } = this.state;

        if (!entry) {
            return;
        }

        const entityType = "score";
        const prevGroupIds = entry.perm?.groupIds ?? [];
        const worldGroup = allGroups.find((g) => {
            return g.name === worldGroupName;
        });

        const addGroups: Array<{ groupId: PortableId; writable: boolean; }> = [];

        for (const id of readGroupIds) {
            addGroups.push({ groupId: id, writable: id !== worldGroup?.id && writeGroupIds.has(id) });
        }

        const removeGroups: Array<{ groupId: PortableId; }> = [];

        for (const id of prevGroupIds) {
            if (!readGroupIds.has(id)) {
                removeGroups.push({ groupId: id });
            }
        }

        try {
            await dataModel.setPermissions(entityType, entry.id, undefined,
                addGroups.length > 0 ? addGroups : undefined, removeGroups.length > 0 ? removeGroups : undefined);

            // Update the entry's perm directly — it is the single source of truth.
            // Only update fields affected by group drag operations.
            // canWrite, canRead, isOwner are user-relative and were set correctly by the backend.
            const perm = entry.perm as Mutable<ISbDmPermissionInfo>;

            perm.groupIds = [...readGroupIds];
            perm.isWorld = worldGroup !== undefined && readGroupIds.has(worldGroup.id);

            onSaved(entry);
        } catch (e) {
            this.setState({ errorMessage: (e as Error).message });
        }
    };
}
