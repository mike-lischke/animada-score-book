/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { type ComponentChild, type CSSProperties } from "preact";

import type { ISbDmArrangement, ScoreBookDataModel } from "../../../core/ScoreBookDataModel.js";
import type { PortableId } from "../../../supplement/PortableIds.js";
import { TagPalette } from "../../../core/TagPalette.js";
import { requisitions } from "../../../supplement/Requisitions.js";
import { Messages } from "../../../i18n/Messages.js";
import { TagBadges } from "../../../ui/TagBadges.js";
import { ArrangementTitle } from "../Arrangement/ArrangementTitle.js";
import { Badge, BadgeVariant } from "../framework/Badge.js";
import { Container } from "../framework/Container.js";
import { Dropdown, type IDropdownItem } from "../framework/Dropdown.js";
import { Icon } from "../framework/Icon.js";
import { Label } from "../framework/Label.js";
import { UIIcon } from "../framework/UIIcon.js";
import { ChildAlignment, Orientation } from "../framework/ui-types.js";
import { UIComponent, type ICommonUIProperties } from "../framework/UIComponent.js";

/** How the current score stands towards the backend. */
export enum ArrangementSaveState {
    /** The score was loaded and has not been changed since. */
    Unchanged,

    /** The score was saved during this session. */
    Saved,

    /** The score has changes that are not saved. */
    Unsaved,
}

export interface IArrangementIdentityProps extends ICommonUIProperties {
    arrangement: Readonly<ISbDmArrangement>;
    dataModel: ScoreBookDataModel;
    editMode: boolean;

    /** Performance metrics of the arrangement, shown below its name. */
    stats: string;

    /** How the current score stands towards the backend. */
    saveState: ArrangementSaveState;
    compact?: boolean;
}

/** The header's arrangement identity: its name, save state and tag menu. */
export class ArrangementIdentity extends UIComponent<IArrangementIdentityProps> {
    public override componentDidMount(): void {
        requisitions.register("scoreTagsChanged", this.handleScoreTagsChanged);
        requisitions.register("tagsChanged", this.handleScoreTagsChanged);
        requisitions.register("arrangementMutated", this.handleArrangementMutated);
    }

    public override componentWillUnmount(): void {
        requisitions.unregister("scoreTagsChanged", this.handleScoreTagsChanged);
        requisitions.unregister("tagsChanged", this.handleScoreTagsChanged);
        requisitions.unregister("arrangementMutated", this.handleArrangementMutated);
    }

    public override render(): ComponentChild {
        const { className, stats, compact } = this.props;
        const title = this.renderTitle();
        const badge = compact ? undefined : this.renderSaveBadge();
        const statsLabel = compact
            ? undefined : <Label id="scoreStats" className="arrangementIdentityStats" caption={stats} />;
        const tagMenu = compact ? undefined : this.renderTagMenu();

        return (
            <Container
                className={this.generateFinalClassName(["arrangementIdentity", className])}
                orientation={Orientation.TopDown}
                mainAlignment={ChildAlignment.Center}
                crossAlignment={ChildAlignment.Start}
                {...this.dataAttributes}
            >
                <Container
                    className="arrangementIdentityRow"
                    orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}
                >
                    <Label className="arrangementIdentitySection" caption={Messages.text("header.scoreLibrary")} />
                    <Label className="arrangementIdentityChevron" caption={"\u203a"} />
                    {title}
                    {statsLabel}
                    {tagMenu}
                    {badge}
                </Container>
            </Container>
        );
    }

    /**
     * @param colorIndex The colour index of the tag.
     *
     * @returns The colour marker a menu entry carries.
     */
    private static tagDot(colorIndex: number | undefined): ComponentChild {
        const dotStyle: CSSProperties = {};
        if (colorIndex !== undefined) {
            dotStyle["--tag-color"] = TagPalette.colourAt(colorIndex).color;
        }

        return <span className="arrangementTagMenuDot" style={dotStyle} />;
    }

    /**
     * @returns The menu with the tags the account put on the score and the tags it can still add. Instrument tags are
     * filter data, so the menu leaves them out. Without any tag and without permission to assign one there is no
     * menu.
     */
    private renderTagMenu(): ComponentChild {
        const { arrangement, dataModel } = this.props;
        const score = arrangement.scoreId === undefined ? undefined : dataModel.findScore(arrangement.scoreId);
        if (score === undefined) {
            return undefined;
        }

        const canEdit = this.canEditTags();
        const assignedTags = TagBadges.userTags(score.tagIds, dataModel.tags);
        const assignedIds = new Set(score.tagIds);
        const availableTags = canEdit ? dataModel.tags.filter((tag) => {
            return tag.assignable && tag.instrumentId === undefined && !assignedIds.has(tag.id);
        }) : [];

        if (assignedTags.length === 0 && availableTags.length === 0) {
            return undefined;
        }

        const items: IDropdownItem[] = [];
        if (assignedTags.length > 0) {
            items.push({ label: Messages.text("viewer.tagsOnScore") });
            assignedTags.forEach((tag) => {
                const info = dataModel.tags.find((entry) => {
                    return entry.id === tag.id;
                });
                const removable = canEdit && info?.assignable === true;

                items.push({
                    label: tag.caption,
                    icon: ArrangementIdentity.tagDot(tag.colorIndex),
                    detail: removable ? Messages.text("viewer.tagRemove") : undefined,
                    disabled: !removable,
                    onClick: removable
                        ? () => {
                            this.handleTagRemove(tag.id);
                        }
                        : undefined,
                });
            });
        }

        if (availableTags.length > 0) {
            items.push({ label: Messages.text("tagInput.available") });
            availableTags.forEach((tag) => {
                items.push({
                    label: tag.name,
                    icon: ArrangementIdentity.tagDot(tag.colorIndex),
                    detail: Messages.text("viewer.tagAdd"),
                    onClick: () => {
                        this.handleTagAdd(tag.id);
                    },
                });
            });
        }

        let countBadge: ComponentChild;
        if (assignedTags.length > 0) {
            countBadge = <span className="arrangementTagMenuCount">{assignedTags.length}</span>;
        }

        const triggerIcon = (
            <span className="arrangementTagMenuGlyph">
                <Icon src={UIIcon.Tag} />
                {countBadge}
            </span>
        );

        return (
            <Dropdown id="arrangementTagsMenu" className="arrangementTagMenu" icon={triggerIcon}
                title={Messages.text("tags.title")} items={items} />
        );
    }

    /**
     * @returns Whether the active account manages at least one tag that may be put on a score.
     */
    private canEditTags(): boolean {
        const { dataModel, compact } = this.props;

        return !compact && dataModel.tags.some((tag) => {
            return tag.assignable && tag.instrumentId === undefined;
        });
    }

    private handleTagAdd = (tagId: PortableId): void => {
        const { arrangement, dataModel } = this.props;

        if (arrangement.scoreId === undefined) {
            return;
        }

        void dataModel.assignTag(arrangement.scoreId, tagId);
    };

    private handleTagRemove = (tagId: PortableId): void => {
        const { arrangement, dataModel } = this.props;

        if (arrangement.scoreId === undefined) {
            return;
        }

        void dataModel.unassignTag(arrangement.scoreId, tagId);
    };

    private handleScoreTagsChanged = (): Promise<boolean> => {
        this.forceUpdate();

        return Promise.resolve(true);
    };

    private handleArrangementMutated = (): Promise<boolean> => {
        // The title is edited in place on the arrangement, so the identity follows the mutated object.
        this.forceUpdate();

        return Promise.resolve(true);
    };

    private renderTitle(): ComponentChild {
        const { arrangement, dataModel, editMode, stats, compact } = this.props;
        if (compact) {
            return (
                <Label id="arrangementIdentityTitle">
                    {arrangement.title}
                    <span className="arrangementIdentityStats">{` \u2022 ${stats}`}</span>
                </Label>
            );
        }

        return (
            <ArrangementTitle id="arrangementIdentityTitle" arrangement={arrangement}
                dataModel={dataModel} editMode={editMode} />
        );
    }

    private renderSaveBadge(): ComponentChild {
        const { saveState } = this.props;

        let saveCaption: string;
        let badgeVariant: BadgeVariant;
        switch (saveState) {
            case ArrangementSaveState.Saved: {
                saveCaption = Messages.text("header.saved");
                badgeVariant = BadgeVariant.Success;

                break;
            }

            case ArrangementSaveState.Unsaved: {
                saveCaption = Messages.text("header.unsavedChanges");
                badgeVariant = BadgeVariant.Warning;

                break;
            }

            default: {
                saveCaption = Messages.text("header.unchanged");
                badgeVariant = BadgeVariant.Neutral;

                break;
            }
        }

        return <Badge className="arrangement-save-chip" variant={badgeVariant} caption={saveCaption} />;
    }
}
