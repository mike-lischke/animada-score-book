/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { type ComponentChild } from "preact";

import type {
    ISbDmArrangement, ISbDmScore, ScoreBookDataModel,
} from "../../../core/ScoreBookDataModel.js";
import type { PortableId } from "../../../supplement/PortableIds.js";
import { tagOwnerCaption, type ITagInfo } from "../../../core/types/tags.js";
import { requisitions } from "../../../supplement/Requisitions.js";
import { Messages } from "../../../i18n/Messages.js";
import { TagBadges } from "../../../ui/TagBadges.js";
import { ArrangementTitle } from "../Arrangement/ArrangementTitle.js";
import { Badge, BadgeVariant } from "../framework/Badge.js";
import { Container } from "../framework/Container.js";
import { Label } from "../framework/Label.js";
import { TagInput, type ITag, type ITagCompletion } from "../framework/TagInput.js";
import { ChildAlignment, ChildWrap, Orientation } from "../framework/ui-types.js";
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

/** The header's arrangement identity: its name with the save state, and its tags below. */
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
        const tagRow = this.renderTags();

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
                    {badge}
                </Container>
                {tagRow}
            </Container>
        );
    }

    /**
     * @param tagIds The tag ids the line shows.
     * @param catalogue The tags the current user can use.
     * @param editing Whether the line is in its editing shape.
     *
     * @returns The badges of every tag the score carries. A tag the account cannot take off - an instrument tag, which
     * follows the tracks, or one of a scope it does not manage - is locked, so it shows no close button.
     */
    private static tagChips(tagIds: readonly PortableId[], catalogue: readonly ITagInfo[],
        editing: boolean): ITag[] {
        const tags = TagBadges.resolve(tagIds, catalogue);
        if (!editing) {
            return tags;
        }

        const byId = new Map(catalogue.map((tag) => {
            return [tag.id, tag] as [PortableId, ITagInfo];
        }));

        return tags.map((tag) => {
            const info = byId.get(tag.id);
            const locked = info === undefined || info.instrumentId !== undefined || !info.assignable;

            return locked ? { ...tag, locked: true } : tag;
        });
    }

    /**
     * @param score The score the completions are for.
     * @param catalogue The tags the current user can use.
     *
     * @returns The tags that may still be put on the score: the ones of a scope the account manages, without
     * instrument tags, which follow the score's tracks, and without the tags it already carries.
     */
    private static assignableCompletions(score: ISbDmScore,
        catalogue: readonly ITagInfo[]): ITagCompletion[] {
        const assigned = new Set(score.tagIds);

        return catalogue.filter((tag) => {
            return tag.assignable && tag.instrumentId === undefined && !assigned.has(tag.id);
        }).map((tag) => {
            return {
                caption: tag.name,
                tagId: tag.id,
                owner: tagOwnerCaption(tag),
                colorIndex: tag.colorIndex,
            };
        });
    }

    /**
     * @param userTags The tags the account assigned to the score.
     * @param instrumentTags The tags that follow the score's tracks.
     *
     * @returns Both groups in display order, with the first user tag separated from the instrument tags before it.
     */
    private static mergeTagGroups(userTags: ITag[], instrumentTags: ITag[]): ITag[] {
        if (userTags.length === 0 || instrumentTags.length === 0) {
            return [...instrumentTags, ...userTags];
        }

        return [...instrumentTags, { ...userTags[0], startsGroup: true }, ...userTags.slice(1)];
    }

    /**
     * @returns The line with every tag of the loaded score, or nothing when that score carries none and the account
     * cannot change any. The tags of a scope the account manages end in the button that opens the tag picker, so the
     * line reads as a plain tag list; the badges take a tag off again with their close button.
     */
    private renderTags(): ComponentChild {
        const { arrangement, dataModel } = this.props;

        const score = arrangement.scoreId === undefined ? undefined : dataModel.findScore(arrangement.scoreId);
        if (score === undefined) {
            return undefined;
        }

        const canEdit = this.canEditTags();
        const { userTagIds, instrumentTagIds } = this.groupedTagIds(score);
        const userTags = ArrangementIdentity.tagChips(userTagIds, dataModel.tags, canEdit);
        const instrumentTags = ArrangementIdentity.tagChips(instrumentTagIds, dataModel.tags, canEdit);
        const tags = ArrangementIdentity.mergeTagGroups(userTags, instrumentTags);
        if (tags.length === 0 && !canEdit) {
            return undefined;
        }

        let field: ComponentChild;
        if (canEdit) {
            field = (
                <TagInput className="arrangementIdentityTags" tags={tags} removable pickerOnly
                    completions={ArrangementIdentity.assignableCompletions(score, dataModel.tags)} allowNew={false}
                    wrap={ChildWrap.NoWrap} onAdd={this.handleTagAdd} onRemove={this.handleTagRemove} />
            );
        } else {
            field = <TagInput className="arrangementIdentityTags" tags={tags} readOnly wrap={ChildWrap.NoWrap} />;
        }

        return (
            <Container className="arrangementIdentityTagRow" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                {field}
            </Container>
        );
    }

    /**
     * @param score The score the header shows.
     *
     * @returns The tags of the score in their two groups: the tags the account assigned, and the instrument tags
     * resolved from the current tracks. An instrument tag follows the tracks, so the first track of an instrument
     * shows it before the next save and the last one hides it again.
     */
    private groupedTagIds(score: ISbDmScore): { userTagIds: PortableId[]; instrumentTagIds: PortableId[] } {
        const { dataModel } = this.props;
        const needed = new Set(dataModel.arrangementInstrumentTagIds);
        const catalogue = new Map(dataModel.tags.map((tag) => {
            return [tag.id, tag] as [PortableId, ITagInfo];
        }));

        const userTagIds: PortableId[] = [];
        const instrumentTagIds: PortableId[] = [];

        score.tagIds.forEach((tagId) => {
            const tag = catalogue.get(tagId);
            if (tag?.instrumentId === undefined) {
                userTagIds.push(tagId);
            } else if (needed.has(tagId)) {
                instrumentTagIds.push(tagId);
            }
        });

        needed.forEach((tagId) => {
            if (!instrumentTagIds.includes(tagId)) {
                instrumentTagIds.push(tagId);
            }
        });

        return { userTagIds, instrumentTagIds };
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

    private handleTagAdd = (completion: ITagCompletion): void => {
        const { arrangement, dataModel } = this.props;

        if (arrangement.scoreId === undefined || completion.tagId === undefined) {
            return;
        }

        void dataModel.assignTag(arrangement.scoreId, completion.tagId);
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
        // A track carries its instrument tag, so adding the first track of an instrument or removing the last one
        // changes the tag line before the score is saved.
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
