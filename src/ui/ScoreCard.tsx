/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { ComponentChild } from "preact";

import { Button } from "../components/ui/framework/Button.js";
import { Checkbox } from "../components/ui/framework/Checkbox.js";
import { Container } from "../components/ui/framework/Container.js";
import { Icon } from "../components/ui/framework/Icon.js";
import { Label } from "../components/ui/framework/Label.js";
import { TagInput, type ITag, type ITagCompletion } from "../components/ui/framework/TagInput.js";
import { UIIcon } from "../components/ui/framework/UIIcon.js";
import { UIComponent, type ICommonUIProperties } from "../components/ui/framework/UIComponent.js";
import { ChildAlignment, Orientation } from "../components/ui/framework/ui-types.js";
import { ScoreLineupStatus, type IScoreLineupTrack } from "../core/DatabaseTypes.js";
import { Messages, type MessageKey } from "../i18n/Messages.js";
import type { PortableId } from "../supplement/PortableIds.js";
import {
    InstrumentRole, type ISbDmInstrument, type ISbDmScore,
} from "../core/ScoreBookDataModel.js";
import { PermIndicator } from "./PermIndicator.js";
import { ScoreMetaBadges } from "./ScoreMetaBadges.js";
import { setListGlyphOf } from "./SetListIconGlyphs.js";

/** The order the lineup sections follow, from the pulse up to the effects. */
const roleOrder: Array<InstrumentRole | undefined> = [
    InstrumentRole.GroundRhythm,
    InstrumentRole.Carpet,
    InstrumentRole.Voice,
    InstrumentRole.HandRhythm,
    InstrumentRole.Accompaniment,
    InstrumentRole.Effect,
    undefined,
];

/** The heading of each lineup section. An instrument without a role lands in the last one. */
const roleCaptionKeys = new Map<InstrumentRole | undefined, MessageKey>([
    [InstrumentRole.GroundRhythm, "role.groundRhythm"],
    [InstrumentRole.Carpet, "role.carpet"],
    [InstrumentRole.Voice, "role.voice"],
    [InstrumentRole.HandRhythm, "role.handRhythm"],
    [InstrumentRole.Accompaniment, "role.accompaniment"],
    [InstrumentRole.Effect, "role.effect"],
    [undefined, "role.other"],
]);

/** One track as the lineup shows it. Two tracks of one instrument are two rows. */
interface ILineupRow {
    trackId: number;
    name: string;
    icon?: string;
    color?: string;
}

/** One heading of the lineup with the tracks below it. */
interface ILineupSection {
    caption: string;
    color?: string;
    rows: ILineupRow[];
}

export interface IScoreCardProperties extends ICommonUIProperties {
    score: ISbDmScore;

    /** The position of the card in the list, which the ordinal badge shows. */
    position: number;

    /** The instruments the lineup resolves its type ids against. */
    instruments: readonly ISbDmInstrument[];

    /** The tags of the score that the card shows as chips; instrument tags are never part of it. */
    tagChips: ITag[];

    /** The tags of the active account that may still be put on the score; empty when the caller may not manage tags. */
    tagCompletions: ITagCompletion[];

    /** Whether the caller may manage tags at all; a tag belongs to its scope, not to the score. */
    canEditTags: boolean;

    /** Whether the card's tag editing is switched on. Tags are never editable without it. */
    editing: boolean;

    expanded: boolean;
    isAdmin: boolean;

    /** Whether the permission matrix is shown at all, which a setting turns off. */
    showPermission: boolean;

    /**
     * Whether the card offers the checkbox that puts the score into the set list that is being edited. It is only
     * shown while the set-list editor is open, where the list beside it may hold scores that are not members yet.
     */
    showMembership: boolean;

    /**
     * Whether the card is reduced to what the set-list editor needs: the membership checkbox, the identity of the
     * score, its tags and its lineup. Nothing that changes or opens the score is offered then, so the only thing to do
     * on a card while a running order is being built is deciding whether the score belongs in it.
     */
    simplified: boolean;

    /** Whether the score is a member of the set list that is being edited, which its checkbox shows. */
    member: boolean;

    /** Whether the card offers the checkbox of the bulk permission selection. */
    showSelection?: boolean;

    /** Whether the score is selected for the bulk permission change. */
    selected?: boolean;

    onToggleSelection?: (score: ISbDmScore) => void;

    onToggleLineup: (score: ISbDmScore) => void;
    onOpen: (score: ISbDmScore) => void;
    onAction: (action: string, score: ISbDmScore) => void;
    onToggleEdit: (score: ISbDmScore) => void;
    onTagAdd: (score: ISbDmScore, tagId: PortableId) => void;
    onTagRemove: (score: ISbDmScore, tagId: PortableId) => void;
    onToggleMembership: (score: ISbDmScore) => void;
}

/**
 * One score of the collection: its identity and actions, the tags the caller may see, and a lineup that opens on
 * demand. The lineup lists the score's own tracks, so several tracks of one instrument stay visible; it never shows
 * player counts or roles the score does not hold.
 */
export class ScoreCard extends UIComponent<IScoreCardProperties> {
    public render(): ComponentChild {
        const { score, expanded, style } = this.props;
        const lineupId = `score-card-lineup-${score.id}`;
        const className = this.generateFinalClassName(
            [expanded ? "score-card-expanded" : "score-card-collapsed", "score-card"],
        );
        const header = this.renderHeader();
        const description = this.renderDescription();
        const toggle = this.renderLineupToggle(lineupId);
        const lineup = this.renderLineup(lineupId);

        return (
            <Container
                className={className}
                style={style}
                orientation={Orientation.TopDown}
                data-score-id={score.id}
                data-entry-id={score.id}
                data-entry-type={String(score.type)}
            >
                {header}
                {description}
                {toggle}
                {lineup}
            </Container>
        );
    }

    private static rowOf(track: IScoreLineupTrack, instrument: ISbDmInstrument | undefined): ILineupRow {
        if (instrument === undefined) {
            return {
                trackId: track.trackId,
                name: `Unknown instrument ${track.instrumentId}`,
            };
        }

        return {
            trackId: track.trackId,
            name: instrument.displayName,
            icon: instrument.image.filePath,
            color: instrument.color,
        };
    }

    private renderHeader(): ComponentChild {
        const {
            score, position, tagChips, tagCompletions, canEditTags, editing, isAdmin, showPermission, showMembership,
            member, simplified, showSelection = false, selected = false,
        } = this.props;

        const { perm } = score;
        const canManage = isAdmin || (perm?.isOwner === true);
        const actions = simplified ? undefined : this.renderActions(canManage);
        const membership = this.renderMembership(showMembership, member);
        const selection = this.renderSelection(showSelection, selected);
        const title = this.renderTitle(simplified);

        let indicator: ComponentChild = undefined;
        if (showPermission && !simplified && perm !== undefined) {
            indicator = (
                <PermIndicator
                    canWrite={perm.canWrite}
                    isWorld={perm.isWorld}
                    canManage={canManage}
                    onManage={canManage ? this.handleManagePermissions : undefined}
                />
            );
        }

        let chips: ComponentChild = undefined;
        if (canEditTags && editing && !simplified) {
            chips = (
                <TagInput className="score-card-tags" tags={tagChips} removable completions={tagCompletions}
                    allowNew={false} onAdd={this.handleTagAdd} onRemove={this.handleTagRemove} />
            );
        } else if (tagChips.length > 0) {
            chips = <TagInput className="score-card-tags" tags={tagChips} readOnly />;
        }

        return (
            <Container className="score-card-header" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                {selection}
                {membership}
                <Icon src={UIIcon.Music} className="score-card-icon" />
                <Container className="score-card-identity" orientation={Orientation.TopDown}>
                    <Container className="score-card-title-row" orientation={Orientation.LeftToRight}
                        crossAlignment={ChildAlignment.Center}>
                        <Label className="score-card-position" caption={`#${position}`} />
                        {title}
                        {indicator}
                        {actions}
                    </Container>
                    <ScoreMetaBadges meta={score.meta} />
                    {chips}
                </Container>
            </Container>
        );
    }

    /**
     * @returns The description the score carries in the set list the collection shows, with the icon its author picked
     * for it. Only the entry of an active list has one, so the overall view shows nothing here.
     */
    private renderDescription(): ComponentChild {
        const { score } = this.props;
        const note = score.note ?? "";
        const icon = score.icon;

        if (note.length === 0 && icon === undefined) {
            return undefined;
        }

        let glyph: ComponentChild = undefined;
        if (icon !== undefined) {
            glyph = <Icon src={setListGlyphOf(icon)} className="score-card-description-icon" />;
        }

        let caption: ComponentChild = undefined;
        if (note.length > 0) {
            caption = <span className="score-card-description-note" title={note}>{note}</span>;
        }

        return (
            <Container className="score-card-description" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                {glyph}
                {caption}
            </Container>
        );
    }

    /**
     * @param simplified Whether the card is reduced to what the set-list editor needs.
     *
     * @returns The score's name as the button that opens it, or as plain text while the card must not be opened.
     */
    private renderTitle(simplified: boolean): ComponentChild {
        const { score } = this.props;

        if (simplified) {
            return <Label className="score-card-name-static" caption={score.name} title={score.name} />;
        }

        return (
            <Button
                className="score-card-open"
                plain={true}
                title={Messages.format("card.openScore", { name: score.name })}
                onClick={this.handleOpenClick}
            >
                <span className="score-card-name" title={score.name}>{score.name}</span>
            </Button>
        );
    }

    /**
     * @param show Whether the card offers the checkbox at all.
     * @param member Whether the score belongs to the set list that is being edited.
     *
     * @returns The checkbox that adds the score to the edited set list or takes it out again.
     */
    private renderMembership(show: boolean, member: boolean): ComponentChild {
        const { score } = this.props;

        if (!show) {
            return undefined;
        }

        const title = member
            ? Messages.format("card.removeFromSetList", { name: score.name })
            : Messages.format("card.addToSetList", { name: score.name });

        return (
            <Checkbox
                id={`score-card-member-${score.id}`}
                className="score-card-member"
                checked={member}
                title={title}
                ariaLabel={title}
                onChange={this.handleMembershipChange}
            />
        );
    }

    /**
     * @param show Whether the card offers the selection checkbox at all.
     * @param selected Whether the score is selected for the bulk permission change.
     *
     * @returns The checkbox that selects the score for the bulk permission change, or nothing outside that mode.
     */
    private renderSelection(show: boolean, selected: boolean): ComponentChild {
        const { score } = this.props;

        if (!show) {
            return undefined;
        }

        const title = selected
            ? Messages.format("card.deselectScore", { name: score.name })
            : Messages.format("card.selectScore", { name: score.name });

        return (
            <Checkbox
                id={`score-card-select-${score.id}`}
                className="score-card-select"
                checked={selected}
                title={title}
                ariaLabel={title}
                onChange={this.handleSelectionChange}
            />
        );
    }

    /**
     * @param canManage Whether the caller may manage the score's permissions.
     *
     * @returns The card's actions as one joined button group: edit, copy, permissions, remove.
     */
    private renderActions(canManage: boolean): ComponentChild {
        const { score, canEditTags, editing } = this.props;
        const editTitle = editing
            ? Messages.text("card.closeTagEditing")
            : Messages.text("card.editTagsTitle");
        const editClass = editing
            ? "score-card-action du-join-item edit-switch is-active"
            : "score-card-action du-join-item edit-switch";

        const buttons: ComponentChild[] = [];

        if (canEditTags) {
            buttons.push(
                <Button
                    key="edit"
                    className={editClass}
                    title={editTitle}
                    aria-pressed={editing}
                    onClick={this.handleEditClick}
                >
                    <span className="edit-switch-dot" aria-hidden="true" />
                    <span className="edit-switch-label">
                        {editing ? Messages.text("card.editing") : Messages.text("card.editTags")}
                    </span>
                </Button>,
            );
        }

        buttons.push(
            <Button key="copyUrl" className="score-card-action du-join-item" imageOnly={true}
                title={Messages.text("card.copyUrl")}
                onClick={() => {
                    this.handleAction("copyUrl");
                }}>
                <Icon src={UIIcon.Share} />
            </Button>,
        );

        if (canManage) {
            buttons.push(
                <Button key="managePerm" id={`score-card-permissions-${score.id}`}
                    className="score-card-action du-join-item" imageOnly={true}
                    title={Messages.text("card.groupAccess")}
                    onClick={() => {
                        this.handleAction("managePerm");
                    }}>
                    <Icon src={UIIcon.Key} />
                </Button>,
            );
        }

        buttons.push(
            <Button key="remove" className="score-card-action du-join-item" imageOnly={true}
                title={Messages.text("card.remove")}
                onClick={() => {
                    this.handleAction("remove");
                }}>
                <Icon src={UIIcon.Trash} />
            </Button>,
        );

        return (
            <Container className="score-card-actions du-join" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                {buttons}
            </Container>
        );
    }

    private renderLineupToggle(lineupId: string): ComponentChild {
        const { score, expanded } = this.props;
        const voiceCount = score.lineup?.tracks.length ?? 0;
        const caption = Messages.format("card.lineup", { count: voiceCount });

        return (
            <Button
                id={`score-card-lineup-toggle-${score.id}`}
                className="score-card-lineup-toggle"
                plain={true}
                ariaExpanded={expanded}
                ariaControls={lineupId}
                onClick={this.handleToggleClick}
            >
                <Icon src={UIIcon.Organization} />
                <Label className="score-card-lineup-caption" caption={caption} />
                <Icon src={UIIcon.ChevronDown} className="score-card-chevron" />
            </Button>
        );
    }

    private renderLineup(lineupId: string): ComponentChild {
        const { expanded } = this.props;

        if (!expanded) {
            return undefined;
        }

        const sections = this.buildSections();
        let content: ComponentChild;
        if (sections.length > 0) {
            content = sections.map((section) => {
                return this.renderSection(section);
            });
        } else {
            content = <Label className="score-card-lineup-note" caption={this.lineupNote()} wrap={true} />;
        }

        return (
            <Container id={lineupId} className="score-card-lineup" orientation={Orientation.TopDown}>
                {content}
            </Container>
        );
    }

    private renderSection(section: ILineupSection): ComponentChild {
        const rows = section.rows.map((row) => {
            if (row.icon === undefined) {
                return (
                    <Container key={row.trackId} className="score-card-track" orientation={Orientation.LeftToRight}
                        crossAlignment={ChildAlignment.Center}>
                        <span className="score-card-track-name">{row.name}</span>
                    </Container>
                );
            }

            return (
                <Container key={row.trackId} className="score-card-track" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <img className="score-card-track-icon" src={row.icon} alt="" />
                    <span className="score-card-track-name">{row.name}</span>
                </Container>
            );
        });

        return (
            <Container key={section.caption} className="score-card-lineup-section" orientation={Orientation.TopDown}>
                <Container className="score-card-lineup-heading" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <span className="score-card-role-dot" style={{ backgroundColor: section.color }} />
                    <Label className="score-card-role-caption" caption={section.caption} />
                </Container>
                {rows}
            </Container>
        );
    }

    /**
     * @returns The lineup grouped by the role of its instruments, in pulse-to-effect order. Tracks without a known
     * instrument keep their place in the last section and are named by their instrument ID.
     */
    private buildSections(): ILineupSection[] {
        const { score, instruments } = this.props;
        const tracks = score.lineup?.status === ScoreLineupStatus.Ok ? score.lineup.tracks : [];

        const byId = new Map(instruments.map((instrument) => {
            return [instrument.id, instrument];
        }));

        const grouped = new Map<InstrumentRole | undefined, ILineupRow[]>();
        for (const track of tracks) {
            const instrument = byId.get(track.instrumentId);
            const role = instrument?.role;
            const rows = grouped.get(role) ?? [];

            rows.push(ScoreCard.rowOf(track, instrument));
            grouped.set(role, rows);
        }

        const sections: ILineupSection[] = [];
        for (const role of roleOrder) {
            const rows = grouped.get(role);
            if (rows === undefined || rows.length === 0) {
                continue;
            }

            sections.push({
                caption: Messages.text(roleCaptionKeys.get(role) ?? "role.other"),
                color: rows[0].color,
                rows,
            });
            grouped.delete(role);
        }

        return sections;
    }

    /**
     * @returns The message shown instead of a lineup the score does not provide.
     */
    private lineupNote(): string {
        const { score } = this.props;
        const lineup = score.lineup;

        if (lineup === undefined) {
            return Messages.text("card.lineupUnknown");
        }

        switch (lineup.status) {
            case ScoreLineupStatus.Ok: {
                return Messages.text("card.noTracks");
            }

            case ScoreLineupStatus.Unsupported: {
                return Messages.text("card.newerVersion");
            }

            case ScoreLineupStatus.Unreadable: {
                return Messages.text("card.unreadable");
            }
        }
    }

    private handleOpenClick = (): void => {
        const { score, onOpen } = this.props;

        onOpen(score);
    };

    private handleToggleClick = (): void => {
        const { score, onToggleLineup } = this.props;

        onToggleLineup(score);
    };

    private handleManagePermissions = (): void => {
        this.handleAction("managePerm");
    };

    private handleEditClick = (): void => {
        const { score, onToggleEdit } = this.props;

        onToggleEdit(score);
    };

    private handleAction = (id: string): void => {
        const { score, onAction } = this.props;

        onAction(id, score);
    };

    private handleTagAdd = (completion: ITagCompletion): void => {
        const { score, onTagAdd } = this.props;

        if (completion.tagId !== undefined) {
            onTagAdd(score, completion.tagId);
        }
    };

    private handleTagRemove = (tagId: PortableId): void => {
        const { score, onTagRemove } = this.props;

        onTagRemove(score, tagId);
    };

    private handleMembershipChange = (): void => {
        const { score, onToggleMembership } = this.props;

        onToggleMembership(score);
    };

    private handleSelectionChange = (): void => {
        const { score, onToggleSelection } = this.props;

        onToggleSelection?.(score);
    };
}
