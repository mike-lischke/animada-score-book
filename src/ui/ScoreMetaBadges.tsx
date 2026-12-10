/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { ComponentChild } from "preact";

import { Container } from "../components/ui/framework/Container.js";
import { Icon } from "../components/ui/framework/Icon.js";
import { UIIcon } from "../components/ui/framework/UIIcon.js";
import { UIComponent, type ICommonUIProperties } from "../components/ui/framework/UIComponent.js";
import { ChildAlignment, Orientation } from "../components/ui/framework/ui-types.js";
import type { IScoreMeta } from "../core/DatabaseTypes.js";
import { Messages } from "../i18n/Messages.js";

export interface IScoreMetaBadgesProperties extends ICommonUIProperties {
    /** Tempo, meter, bar count and length, as far as the score's content states them. */
    meta?: IScoreMeta;
}

/** One fact about a score: its pill, the icon that names the kind of fact and what it says in full. */
interface IMetaBadge {
    key: string;
    caption: string;
    icon: UIIcon;
    title: string;
}

/**
 * The read-only facts about a score as a row of pills. The badges show in the theme accent, so they never read as tag
 * chips the user assigned, and the row is left out entirely when the content states none of the facts.
 */
export class ScoreMetaBadges extends UIComponent<IScoreMetaBadgesProperties> {
    public render(): ComponentChild {
        const { meta } = this.props;

        if (meta === undefined) {
            return undefined;
        }

        const entries: IMetaBadge[] = [];
        if (meta.bpm !== undefined) {
            entries.push({
                key: "bpm",
                caption: `${meta.bpm} BPM`,
                icon: UIIcon.TimerOutline,
                title: Messages.format("meta.tempoTitle", { bpm: meta.bpm }),
            });
        }

        if (meta.timeSignature !== undefined) {
            entries.push({
                key: "meter",
                caption: meta.timeSignature,
                icon: UIIcon.MusicNoteOutline,
                title: Messages.format("meta.meterTitle", { meter: meta.timeSignature }),
            });
        }

        if (meta.barCount !== undefined) {
            entries.push({
                key: "bars",
                caption: Messages.format("common.bars", { count: meta.barCount }),
                icon: UIIcon.ListOrdered,
                title: Messages.format("meta.barsTitle", { count: meta.barCount }),
            });
        }

        if (meta.durationSeconds !== undefined) {
            const caption = ScoreMetaBadges.durationCaption(meta.durationSeconds);
            entries.push({
                key: "length",
                caption,
                icon: UIIcon.Clock,
                title: Messages.format("meta.durationTitle", { duration: caption }),
            });
        }

        if (entries.length === 0) {
            return undefined;
        }

        const badges = entries.map((entry) => {
            const className = `score-meta-tag score-meta-tag-${entry.key}`;

            return (
                <span key={entry.key} className={className} title={entry.title}>
                    <Icon src={entry.icon} className="score-meta-tag-icon" />
                    <span className="score-meta-tag-caption">{entry.caption}</span>
                </span>
            );
        });

        const className = this.generateFinalClassName(["score-meta"]);

        return (
            <Container className={className} orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                {badges}
            </Container>
        );
    }

    /**
     * @param seconds A duration in seconds.
     *
     * @returns The duration as minutes and seconds, for example `2:07`.
     */
    private static durationCaption(seconds: number): string {
        const total = Math.max(0, Math.round(seconds));
        const minutes = Math.floor(total / 60);
        const rest = total % 60;

        return `${minutes}:${String(rest).padStart(2, "0")}`;
    }
}
