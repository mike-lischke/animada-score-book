/*
* Copyright (c) Mike Lischke. All rights reserved.
* Licensed under the MIT License. See License.txt in the project root for license information.
*/

import type { ComponentChild } from "preact";

import type { ISbDmTrack } from "../../../core/ScoreBookDataModel.js";
import { StaffRowGeometry, type IStaffRowGeometry } from "../../../core/StaffRowGeometry.js";
import { TrackViewMode, type Mutable } from "../../../core/types/general.js";
import { Messages } from "../../../i18n/Messages.js";
import { requisitions } from "../../../supplement/Requisitions.js";
import type { SelectionManager } from "../../../ui/SelectionManager.js";
import {
    SelectionGranularity, SelectionSerializer, type ISelectionDelta, type ISelectionHitEntry,
    type ISelectionHitTester,
} from "../../../ui/SelectionSerializer.js";
import { Button } from "../framework/Button.js";
import { Container } from "../framework/Container.js";
import { Icon } from "../framework/Icon.js";
import { SplitSlider } from "../framework/SplitSlider.js";
import { UIIcon } from "../framework/UIIcon.js";
import { ChildAlignment, Orientation } from "../framework/ui-types.js";
import { UIComponent, type ICommonUIProperties } from "../framework/UIComponent.js";

export interface ITrackControlsProperties extends ICommonUIProperties {
    tracks: ISbDmTrack[];
    selectionManager: SelectionManager;
    mixerExpanded: boolean;
    labelsOnly?: boolean;
    trackViewMode: TrackViewMode;
    innerRef?: preact.RefObject<HTMLDivElement | null>;
    onToggleMixer?: () => void;

    /**
     * The shared row geometry of every track, so the controls line up with the staff rows they belong to.
     * Omitted in grid mode, where the controls keep the grid cell height.
     */
    rowGeometries?: ReadonlyMap<number, IStaffRowGeometry>;
}

interface ITrackControlsState {
    /** Track IDs that are currently selected via Track granularity. */
    selectedTrackIds: ReadonlySet<number>;
}

/** Icon and track-specific controls. */
export class TrackControls extends UIComponent<ITrackControlsProperties, ITrackControlsState>
    implements ISelectionHitTester {
    public constructor(props: ITrackControlsProperties) {
        super(props);

        this.state = {
            selectedTrackIds: new Set(),
        };
    }

    public override componentDidMount(): void {
        const { selectionManager } = this.props;
        selectionManager.registerHitTester(this);
        requisitions.register("selectionChanged", this.handleSelectionChanged);
        this.recomputeEffectiveVolumes();
    }

    public override componentWillUnmount(): void {
        const { selectionManager } = this.props;
        selectionManager.unregisterHitTester(this);
        requisitions.unregister("selectionChanged", this.handleSelectionChanged);
    }

    public override componentDidUpdate(prevProps: ITrackControlsProperties): void {
        const { tracks } = this.props;
        if (prevProps.tracks !== tracks) {
            this.recomputeEffectiveVolumes();
        }
    }

    public hitTest(rect: DOMRect): ISelectionHitEntry[] {
        const { tracks, innerRef } = this.props;
        const element = innerRef?.current;
        if (!element) {
            return [];
        }

        const rows = element.querySelectorAll<HTMLElement>(".track-controls");
        const entries: ISelectionHitEntry[] = [];

        for (let i = 0; i < rows.length; i++) {
            const rowRect = rows[i].getBoundingClientRect();
            if (rect.right >= rowRect.left && rect.left <= rowRect.right
                && rect.bottom >= rowRect.top && rect.top <= rowRect.bottom) {
                const track = tracks[i];
                entries.push({
                    granularity: SelectionGranularity.Track,
                    target: { granularity: SelectionGranularity.Track, track },
                    rect: rowRect,
                });
            }
        }

        return entries;
    }

    public render() {
        const { tracks, rowGeometries, innerRef, mixerExpanded, labelsOnly } = this.props;
        const { selectedTrackIds } = this.state;

        const listClassName = this.generateFinalClassName([
            "track-controls-list",
            this.classFromProperty(mixerExpanded && !labelsOnly, "expanded"),
            this.classFromProperty(labelsOnly, "track-labels-list"),
        ]);

        let mixerToggle: ComponentChild;
        if (!labelsOnly) {
            const mixerClassName = this.generateFinalClassName([
                "actionControlSwitch", this.classFromProperty(mixerExpanded, "is-active"),
            ]);
            const mixerTooltip = mixerExpanded
                ? Messages.text("track.collapseMixer")
                : Messages.text("track.expandMixer");

            mixerToggle = (
                <Button
                    id="trackControlsToggle"
                    className={mixerClassName}
                    aria-pressed={mixerExpanded}
                    title={mixerTooltip}
                    onClick={this.handleMixerToggle}
                >
                    <span className="actionControlSwitchDot" />
                    <Icon src={UIIcon.Unmute} />
                </Button>
            );
        }

        const controls = tracks.map((track) => {
            const instrumentName = track.instrument.displayName;
            const iconPath = track.instrument.image.filePath;
            const isSelected = selectedTrackIds.has(track.id);
            const geometry = rowGeometries?.get(track.id);
            const rowStyle = geometry === undefined
                ? undefined
                : {
                    "--track-row-height": StaffRowGeometry.formatPx(geometry.heightPx),
                    "--staff-centre": StaffRowGeometry.formatPx(geometry.centrePx),
                };

            if (labelsOnly) {
                return (
                    <Container key={track.id} className="track-label-row" orientation={Orientation.LeftToRight}
                        crossAlignment={ChildAlignment.Center} style={rowStyle}>
                        <span className="track-instrument-label" title={instrumentName}>{instrumentName}</span>
                    </Container>
                );
            }

            return (
                <Container
                    key={track.id}
                    className="track-controls"
                    orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}
                    style={rowStyle}
                >
                    <Container
                        className="trackSliderArea"
                        orientation={Orientation.TopDown}
                        crossAlignment={ChildAlignment.Start}
                    >
                        <span className="track-instrument-name">{instrumentName}</span>
                        <SplitSlider
                            className="track-volume-slider"
                            value={track.volume}
                            fillValue={track.effectiveVolume}
                            min={0}
                            max={2}
                            splitPoint={1}
                            showFill
                            onChange={(value) => {
                                this.handleTrackVolumeChange(track, value);
                            }}
                        />
                        <div className="trackVolumeLegend" aria-hidden>
                            <span className="trackVolumeLegendLeft">◀︎ {Messages.text("track.mute")}</span>
                            <span className="trackVolumeLegendRight">{Messages.text("track.focus")} ▶︎</span>
                        </div>
                    </Container>
                    <Container
                        className="trackInstrumentShell"
                        style={{ borderColor: track.instrument.color }}
                        mainAlignment={ChildAlignment.Center}
                        crossAlignment={ChildAlignment.Center}
                    >
                        {isSelected && <div className="track-controls-selection-overlay" />}
                        <Icon
                            className="trackInstrumentIcon"
                            src={iconPath}
                            alt={instrumentName}
                            width={34}
                            height={34}
                        />
                    </Container>
                </Container>
            );

        });

        return (
            <Container
                innerRef={innerRef}
                className={listClassName}
                orientation={Orientation.TopDown}
                data-tutorial="mixer"
            >
                <Container
                    className="trackControlsHeader"
                    orientation={Orientation.LeftToRight}
                    mainAlignment={ChildAlignment.Center}
                    crossAlignment={ChildAlignment.Center}
                >
                    {mixerToggle}
                </Container>
                <Container
                    className="trackControlsPanel"
                    orientation={Orientation.TopDown}
                    crossAlignment={ChildAlignment.Stretch}
                >
                    {controls}
                </Container>
            </Container>
        );
    }

    private handleMixerToggle = (event: MouseEvent | KeyboardEvent): void => {
        const { onToggleMixer } = this.props;
        event.stopPropagation();
        onToggleMixer?.();
    };

    private handleTrackVolumeChange = (track: ISbDmTrack, value: number) => {
        (track as Mutable<ISbDmTrack>).volume = Math.min(2, Math.max(0, value));
        this.recomputeEffectiveVolumes();
        this.forceUpdate();
    };

    private recomputeEffectiveVolumes = () => {
        const { tracks } = this.props;
        const highestFocusVolume = tracks.reduce((currentHighest, candidateTrack) => {
            if (candidateTrack.volume > currentHighest) {
                return candidateTrack.volume;
            }

            return currentHighest;
        }, 1);

        const nonFocusAttenuation = highestFocusVolume > 1
            ? 2 - Math.min(2, Math.max(1, highestFocusVolume))
            : 1;

        tracks.forEach((candidateTrack) => {
            const mutableTrack = candidateTrack as Mutable<ISbDmTrack>;

            if (candidateTrack.volume > 1) {
                mutableTrack.effectiveVolume = 1;

                return;
            }

            const normalVolume = Math.min(1, Math.max(0, candidateTrack.volume));
            mutableTrack.effectiveVolume = normalVolume * nonFocusAttenuation;
        });
    };

    private handleSelectionChanged = (_delta: ISelectionDelta): Promise<boolean> => {
        const { selectionManager } = this.props;
        const selectedTrackIds = new Set<number>();

        for (const entry of selectionManager.currentSelection.values()) {
            if (entry.granularity === SelectionGranularity.Track) {
                const track = SelectionSerializer.trackOf(entry);
                selectedTrackIds.add(track.id);
            }
        }

        this.setState({ selectedTrackIds });

        return Promise.resolve(true);
    };

}
