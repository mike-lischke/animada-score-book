/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { ComponentChild } from "preact";

import { Button } from "../components/ui/framework/Button.js";
import { Container } from "../components/ui/framework/Container.js";
import { Icon } from "../components/ui/framework/Icon.js";
import { Label } from "../components/ui/framework/Label.js";
import { TagInput, type ITag, type ITagCompletion } from "../components/ui/framework/TagInput.js";
import { UIIcon } from "../components/ui/framework/UIIcon.js";
import { UIComponent, type ICommonUIProperties } from "../components/ui/framework/UIComponent.js";
import { ChildAlignment, Orientation } from "../components/ui/framework/ui-types.js";
import { Messages } from "../i18n/Messages.js";
import type { PortableId } from "../supplement/PortableIds.js";

/** One AND group of the filter, with the badges and the title text the selector shows for it. */
export interface IFilterGroup {
    /** The badges of the tags in this group; empty for a group that holds no tag yet. */
    tags: ITag[];

    /** The text this group searches in the score titles; empty when the group only names tags. */
    text: string;

    /** Tag ids this group names that the catalogue no longer holds, which are reported instead of dropped. */
    unavailableNames: string[];
}

export interface ITagFilterBarProperties extends ICommonUIProperties {
    /** The AND groups the filter holds, each with its badges and its title text. The rows are OR-ed. */
    groups: IFilterGroup[];

    /** The completions every group offers: the usable tags, with their owner so same-named tags stay apart. */
    completions: ITagCompletion[];

    /** How many scores the caller may see with this filter; undefined while the list is not known. */
    scoreCount?: number;

    /**
     * Whether the list is still being loaded. Only then does the summary say so; a failed request or an unusable
     * filter is explained by the list itself, and a count would be made up.
     */
    countLoading?: boolean;

    /** Whether the filter holds any condition, which decides whether Reset does anything. */
    hasFilter: boolean;

    onAddTag: (groupIndex: number, tagId: PortableId) => void;
    onRemoveTag: (groupIndex: number, tagId: PortableId) => void;
    onTextChange: (groupIndex: number, text: string) => void;
    onAddGroup: (groupIndex: number) => void;
    onRemoveGroup: (groupIndex: number) => void;
    onReset: () => void;
}

/**
 * The manual tag filter of the score collection: one row per AND group, and the rows are OR-ed. Each row is one field
 * that holds the tags of the group and a text, which searches the score titles; a tag is only ever added through the
 * picker the field offers, never by typing it. A button appends a further row below a row and one removes the row. A
 * filter always keeps one row, so there is always a field to pick a tag in.
 */
export class TagFilterBar extends UIComponent<ITagFilterBarProperties> {
    public render(): ComponentChild {
        const summary = this.renderSummary();
        const groups = this.renderGroups();

        return (
            <Container className="score-filter" orientation={Orientation.TopDown}>
                {summary}
                {groups}
            </Container>
        );
    }

    private renderSummary(): ComponentChild {
        const { groups, scoreCount, countLoading, hasFilter, onReset } = this.props;

        // Without a known list a count would be made up, so only a running query is named; failed and unusable
        // filters are explained by the list below.
        let count: ComponentChild = undefined;
        if (scoreCount !== undefined) {
            const caption = Messages.format("filter.scoreCount", { count: scoreCount });
            count = <Label className="score-filter-count" caption={caption} />;
        } else if (countLoading) {
            count = <Label className="score-filter-count" caption={Messages.text("common.loading")} />;
        }

        const active = groups.some((group) => {
            return group.tags.length > 0 || group.text.length > 0 || group.unavailableNames.length > 0;
        });

        let reset: ComponentChild = undefined;
        if (hasFilter || active) {
            reset = (
                <Button id="scoreFilterReset" className="score-filter-reset" plain={true}
                    title={Messages.text("filter.reset")}
                    onClick={onReset}>
                    <Icon src={UIIcon.ClearAll} />
                    <span>{Messages.text("action.reset")}</span>
                </Button>
            );
        }

        return (
            <Container className="score-filter-summary" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Icon src={UIIcon.Filter} className="score-filter-icon" />
                {count}
                {reset}
            </Container>
        );
    }

    private renderGroups(): ComponentChild {
        const { groups } = this.props;

        // A filter keeps one row even while it is empty, so there is always a field to pick a tag in.
        const rows = groups.length > 0 ? groups : [{ tags: [], text: "", unavailableNames: [] }];

        return rows.map((group, index) => {
            return this.renderGroup(index, group, rows.length);
        });
    }

    private renderGroup(index: number, group: IFilterGroup, rowCount: number): ComponentChild {
        const { completions, onAddTag, onRemoveTag, onTextChange, onAddGroup, onRemoveGroup } = this.props;
        const id = index === 0 ? "scoreFilterGroup" : `scoreFilterGroup-${index}`;

        let missing: ComponentChild = undefined;
        if (group.unavailableNames.length > 0) {
            const caption = `Not available: ${group.unavailableNames.join(", ")}`;
            missing = <Label className="score-filter-missing" caption={caption} wrap={true} />;
        }

        // The tags lead the row, the text follows them: it searches the titles and never becomes a tag.
        const selector = (
            <TagInput
                key={id}
                id={id}
                className="score-filter-tags"
                tags={group.tags}
                completions={completions}
                removable
                allowNew={false}
                picker
                inline
                searchText={group.text}
                placeholder={Messages.text("filter.placeholder")}
                onAdd={(completion) => {
                    if (completion.tagId !== undefined) {
                        onAddTag(index, completion.tagId);
                    }
                }}
                onRemove={(tagId) => {
                    onRemoveTag(index, tagId);
                }}
                onSearchTextChange={(text) => {
                    onTextChange(index, text);
                }}
            />
        );

        // The last remaining row stays: without a row there would be nothing to pick a tag in.
        const canRemove = rowCount > 1;
        const carriesCondition = group.tags.length > 0 || group.text.length > 0;

        return (
            <Container key={id} className="score-filter-row" orientation={Orientation.TopDown}>
                <Container className="score-filter-line" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    {selector}
                    <Container className="score-filter-row-actions du-join" orientation={Orientation.LeftToRight}>
                        <Button className="score-filter-group-add du-join-item" imageOnly disabled={!carriesCondition}
                            title={Messages.text("filter.addGroup")}
                            onClick={() => {
                                onAddGroup(index);
                            }}>
                            <Icon src={UIIcon.Add} />
                        </Button>
                        <Button className="score-filter-group-remove du-join-item" imageOnly disabled={!canRemove}
                            title={Messages.text("filter.remove")} onClick={() => {
                                onRemoveGroup(index);
                            }}>
                            <Icon src={UIIcon.HorizontalRule} />
                        </Button>
                    </Container>
                </Container>
                {missing}
            </Container>
        );
    }
}
