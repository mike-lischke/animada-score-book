/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { createRef, type ComponentChild } from "preact";

import { Button } from "../components/ui/framework/Button.js";
import { Container } from "../components/ui/framework/Container.js";
import { Icon } from "../components/ui/framework/Icon.js";
import { Label } from "../components/ui/framework/Label.js";
import { Popup } from "../components/ui/framework/Popup.js";
import { UIIcon } from "../components/ui/framework/UIIcon.js";
import { UIComponent, ComponentPlacement, type ICommonUIProperties } from "../components/ui/framework/UIComponent.js";
import { Orientation } from "../components/ui/framework/ui-types.js";
import type { ISetListInfo } from "../core/DatabaseTypes.js";
import type { IGroupRow, ScoreBookDataModel } from "../core/ScoreBookDataModel.js";
import { TagPalette } from "../core/TagPalette.js";
import { Messages } from "../i18n/Messages.js";
import { PortableIds, type PortableId } from "../supplement/PortableIds.js";

interface ISetListPermissionEditorProperties extends ICommonUIProperties {
    dataModel: ScoreBookDataModel;
}

interface ISetListPermissionEditorState {
    errorMessage: string;

    listId?: PortableId;
    ownerName: string;

    /** All groups, from which the granted and shareable ones are resolved. */
    groups: IGroupRow[];

    /** The groups the backend allows a set list to be shared with. */
    shareableGroupIds: Set<PortableId>;

    /** Group IDs the list is shared with. */
    readGroupIds: Set<PortableId>;

    loading: boolean;
}

const dragType = "application/x-setlist-perm-group";

/**
 * The popup that grants a set list to groups. Set lists are shared read-only: a grant lets its group members select
 * the list and read its running order, but not change it. The list owner or an administrator may edit the grants.
 */
export class SetListPermissionEditor
    extends UIComponent<ISetListPermissionEditorProperties, ISetListPermissionEditorState> {
    private popupRef = createRef<Popup | null>();
    private dragGroupId: PortableId | undefined;

    /** The grants the backend holds, which the next change is compared against. */
    private savedGroupIds = new Set<PortableId>();
    private revision = 0;
    private saving = false;

    public constructor(props: ISetListPermissionEditorProperties) {
        super(props);

        this.state = {
            errorMessage: "",
            ownerName: "",
            groups: [],
            shareableGroupIds: new Set(),
            readGroupIds: new Set(),
            loading: false,
        };
    }

    /**
     * Opens the editor for the given set list.
     *
     * @param target The viewport rectangle of the button that opened the editor.
     * @param list The set list whose grants are being edited.
     */
    public open(target: DOMRect, list: ISetListInfo): void {
        this.savedGroupIds = new Set(list.groups.map((group) => {
            return group.groupId;
        }));
        this.revision = list.revision;
        this.saving = false;

        this.setState({
            errorMessage: "",
            listId: list.id,
            ownerName: list.ownerName ?? Messages.text("perm.inherited"),
            groups: [],
            shareableGroupIds: new Set(),
            readGroupIds: new Set(this.savedGroupIds),
            loading: true,
        }, () => {
            this.popupRef.current?.openAtRect(target);
        });

        void this.loadGroups();
    }

    public override render(): ComponentChild {
        const { errorMessage, ownerName, loading } = this.state;

        let content: ComponentChild;
        if (loading) {
            content = <Label caption={Messages.text("common.loading")} />;
        } else {
            content = this.renderEditor();
        }

        return (
            <Popup
                id="setListPermissionEditor"
                ref={this.popupRef}
                showArrow
                focusOnOpen
                animate={false}
                header={<Label id="setListPermissionEditorHeader"
                    caption={Messages.format("perm.owner", { name: ownerName })} />}
                placement={ComponentPlacement.LeftCenter}
                offset={6}
            >
                {errorMessage && <Label caption={errorMessage} />}
                {!errorMessage && content}
            </Popup>
        );
    }

    /**
     * @returns The one read-access zone and the pool of groups the list can be shared with.
     */
    private renderEditor(): ComponentChild {
        const { groups, shareableGroupIds, readGroupIds } = this.state;

        const readGroups = groups.filter((group) => {
            return readGroupIds.has(group.id);
        });
        const poolGroups = groups.filter((group) => {
            return shareableGroupIds.has(group.id) && !readGroupIds.has(group.id);
        });

        const readChips = readGroups.map((group) => {
            return this.renderGroupChip(group, false, () => {
                this.removeGroup(group.id);
            });
        });
        const poolChips = poolGroups.map((group) => {
            return this.renderGroupChip(group, true);
        });

        let readHint: ComponentChild = undefined;
        if (readGroups.length === 0) {
            readHint = <span class="perm-drop-hint">{Messages.text("perm.dropHere")}</span>;
        }

        let poolHint: ComponentChild = undefined;
        if (poolGroups.length === 0) {
            const hintKey = readGroups.length > 0 ? "perm.allGroupsAssigned" : "library.bulkPermissionNoGroups";
            poolHint = <span class="perm-drop-hint">{Messages.text(hintKey)}</span>;
        }

        return (
            <Container className="perm-editor-layout" orientation={Orientation.LeftToRight} gap="12px">
                <Container className="perm-editor-left" orientation={Orientation.TopDown} gap="8px">
                    <Container orientation={Orientation.TopDown} gap="4px">
                        <Label caption={Messages.text("perm.read")} className="perm-column-title" />
                        <div class="perm-drop-zone" onDragOver={this.handleDragOver}
                            onDrop={this.handleDropOnRead}>
                            {readChips}
                            {readHint}
                        </div>
                    </Container>
                    <Label className="perm-editor-hint" caption={Messages.text("tags.shareHint")} wrap={true} />
                </Container>
                <Container className="perm-editor-right" orientation={Orientation.TopDown} gap="4px">
                    <Label caption={Messages.text("perm.groups")} className="perm-column-title" />
                    <div class="perm-group-pool">
                        {poolChips}
                        {poolHint}
                    </div>
                </Container>
            </Container>
        );
    }

    /**
     * @param group The group the chip shows.
     * @param draggable Whether the chip can be dragged into the read zone.
     * @param onRemove Invoked by the remove button of a granted group.
     *
     * @returns One group chip.
     */
    private renderGroupChip(group: IGroupRow, draggable: boolean, onRemove?: () => void): ComponentChild {
        const colour = TagPalette.colourAt(group.colorIndex).color;

        let removeButton: ComponentChild = undefined;
        if (onRemove !== undefined) {
            removeButton = (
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
            );
        }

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
                {removeButton}
            </span>
        );
    }

    private async loadGroups(): Promise<void> {
        try {
            const [groups, shareGroups] = await Promise.all([
                this.props.dataModel.listGroups(),
                this.props.dataModel.listShareGroups(),
            ]);

            this.setState({
                groups,
                shareableGroupIds: new Set(shareGroups.map((group) => {
                    return group.id;
                })),
                loading: false,
            });
        } catch (error) {
            this.setState({ loading: false, errorMessage: (error as Error).message });
        }
    }

    private addGroup(groupId: PortableId): void {
        const { shareableGroupIds, readGroupIds } = this.state;
        if (!shareableGroupIds.has(groupId) || readGroupIds.has(groupId)) {
            return;
        }

        this.setState((previous) => {
            const readGroupIds = new Set(previous.readGroupIds);
            readGroupIds.add(groupId);

            return { readGroupIds, errorMessage: "" };
        }, () => {
            void this.saveChanges();
        });
    }

    private removeGroup(groupId: PortableId): void {
        this.setState((previous) => {
            const readGroupIds = new Set(previous.readGroupIds);
            readGroupIds.delete(groupId);

            return { readGroupIds, errorMessage: "" };
        }, () => {
            void this.saveChanges();
        });
    }

    /**
     * Writes the difference between the desired grants and the stored ones. Changes made while a request is running
     * are collected and written afterwards with the revision the backend returned.
     */
    private async saveChanges(): Promise<void> {
        if (this.saving) {
            return;
        }

        this.saving = true;
        try {
            do {
                const { listId, readGroupIds } = this.state;
                if (listId === undefined) {
                    break;
                }

                const desired = new Set(readGroupIds);
                const addGroupIds = Array.from(desired).filter((groupId) => {
                    return !this.savedGroupIds.has(groupId);
                });
                const removeGroupIds = Array.from(this.savedGroupIds).filter((groupId) => {
                    return !desired.has(groupId);
                });

                if (addGroupIds.length === 0 && removeGroupIds.length === 0) {
                    break;
                }

                const result = await this.props.dataModel.changeSetListAccess(
                    listId,
                    this.revision,
                    addGroupIds.map((groupId) => {
                        return { groupId, writable: false };
                    }),
                    removeGroupIds,
                );

                if (!result.success) {
                    this.setState({
                        errorMessage: result.error ?? Messages.text("error.setListChangeFailed"),
                    });

                    break;
                }

                this.revision = result.revision ?? this.revision;
                this.savedGroupIds = desired;
            } while (!this.hasDesiredGrants());
        } catch (error) {
            this.setState({ errorMessage: (error as Error).message });
        } finally {
            this.saving = false;
        }
    }

    /**
     * @returns True when the editor's current grants match what the backend holds.
     */
    private hasDesiredGrants(): boolean {
        const { readGroupIds } = this.state;
        if (readGroupIds.size !== this.savedGroupIds.size) {
            return false;
        }

        return Array.from(readGroupIds).every((groupId) => {
            return this.savedGroupIds.has(groupId);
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

    private handleDragOver = (e: DragEvent): void => {
        e.preventDefault();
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

        this.addGroup(groupId);
    };
}
