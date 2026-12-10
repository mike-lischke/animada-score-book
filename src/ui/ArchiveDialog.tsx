/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import { createRef, type ComponentChild } from "preact";

import { ConfirmDialog } from "../components/ui/composites/ConfirmDialog.js";
import { Button } from "../components/ui/framework/Button.js";
import { Checkbox } from "../components/ui/framework/Checkbox.js";
import { Container } from "../components/ui/framework/Container.js";
import { Dialog, DialogResponseClosure } from "../components/ui/framework/Dialog.js";
import { Icon } from "../components/ui/framework/Icon.js";
import { Label } from "../components/ui/framework/Label.js";
import { UIIcon } from "../components/ui/framework/UIIcon.js";
import { ChildAlignment, Orientation } from "../components/ui/framework/ui-types.js";
import { UIComponent, type ICommonUIProperties } from "../components/ui/framework/UIComponent.js";
import { NotificationCenter } from "../components/ui/NotificationCenter/NotificationCenter.js";
import type {
    IArchiveApplyReportData, IArchiveIssueData, IArchiveMappingData, IArchivePlanData, IArchivePlanObjectData,
    IArchiveTargetData, IArchiveTargetsData,
} from "../core/ArchiveTypes.js";
import type { ScoreBookDataModel } from "../core/ScoreBookDataModel.js";
import { Messages, type MessageKey } from "../i18n/Messages.js";

/** One area a restore can be limited to: the section name of the archive format, its caption key and its icon. */
interface IArchiveArea {
    section: string;
    caption: MessageKey;
    icon: UIIcon;
}

interface IArchiveOperationCounts {
    create: number;
    reuse: number;
    bind: number;
}

const archiveAreas: IArchiveArea[] = [
    { section: "groups", caption: "archive.sectionGroups", icon: UIIcon.Organization },
    { section: "scores", caption: "archive.sectionScores", icon: UIIcon.Music },
    { section: "instruments", caption: "archive.sectionInstruments", icon: UIIcon.InstrumentTriangle },
    { section: "tags", caption: "archive.sectionTags", icon: UIIcon.Tag },
    { section: "setLists", caption: "archive.sectionSetLists", icon: UIIcon.ListUnordered },
    { section: "setListEntries", caption: "archive.sectionRunningOrders", icon: UIIcon.ListOrdered },
];

const selectableAreas = archiveAreas.map((area) => {
    return area.section;
});

/** The captions of every section a plan can mention, the relationship rows of the format included. */
const sectionCaptions: Partial<Record<string, MessageKey>> = {
    groups: "archive.sectionGroups",
    scores: "archive.sectionScores",
    instruments: "archive.sectionInstruments",
    tags: "archive.sectionTags",
    setLists: "archive.sectionSetLists",
    setListEntries: "archive.sectionRunningOrders",
    scoreTags: "archive.sectionTagAssignments",
    grants: "archive.sectionGrants",
};

const sectionCaption = (section: string): string => {
    const key = sectionCaptions[section];

    return key === undefined ? section : Messages.text(key);
};

/**
 * @param section A section of the archive format.
 *
 * @returns The icon the plan shows for that section.
 */
const sectionIcon = (section: string): UIIcon => {
    return archiveAreas.find((area) => {
        return area.section === section;
    })?.icon ?? (section === "grants" ? UIIcon.Shield : UIIcon.Link);
};

/** The areas an explicit mapping can bind. */
const mapableAreas = ["groups", "tags"];

const mapableIssues = new Set([
    "name-conflict", "content-conflict", "instrument-conflict", "mapping-unknown-target", "mapping-duplicate",
    "mapping-not-allowed", "mapping-scope-mismatch",
]);

export interface IArchiveDialogProperties extends ICommonUIProperties {
    dataModel: ScoreBookDataModel;
}

interface IArchiveDialogState {
    /** The parsed archive document, kept as it arrived so the backend can verify it again. */
    archive?: unknown;
    archiveName?: string;

    /** The areas the restore is limited to. All of them when everything is selected. */
    sections: Set<string>;

    targets?: IArchiveTargetsData;
    plan?: IArchivePlanData;
    mappings: IArchiveMappingData[];
    report?: IArchiveApplyReportData;
    message?: string;
    busy: boolean;
}

/**
 * The administrator workflow for content archives: export this installation, inspect an archive, choose what to
 * restore, bind archived groups and tags to existing ones, confirm the plan and report the result. The backend
 * checks the administrator role on every call; this dialogue only offers what it may do.
 */
export class ArchiveDialog extends UIComponent<IArchiveDialogProperties, IArchiveDialogState> {
    private dialogRef = createRef<Dialog | null>();
    private confirmRef = createRef<ConfirmDialog | null>();
    private planRef = createRef<HTMLDivElement>();

    public constructor(props: IArchiveDialogProperties) {
        super(props);

        this.state = {
            sections: new Set(selectableAreas),
            mappings: [],
            busy: false,
        };
    }

    public open(): void {
        this.setState({
            archive: undefined,
            archiveName: undefined,
            sections: new Set(selectableAreas),
            plan: undefined,
            mappings: [],
            report: undefined,
            message: undefined,
            busy: false,
        }, () => {
            this.dialogRef.current?.open();
            void this.loadTargets();
        });
    }

    public render(): ComponentChild {
        const { plan, report, message } = this.state;

        const header = this.renderHeader();
        const infoBanner = this.renderInfoBanner();
        const exportCard = this.renderExport();
        const restoreCard = this.renderRestore();
        const messageRow = this.renderMessage(message);
        const planCard = this.renderPlan(plan);
        const reportCard = this.renderReport(report);

        const actions: ComponentChild[] = [
            <Button key="close" caption={Messages.text("action.close")} onClick={this.handleClose} />,
        ];

        return (
            <>
                <Dialog
                    ref={this.dialogRef}
                    id="archiveDialog"
                    className="archive-dialog"
                    ariaLabel={Messages.text("archive.title")}
                    header={header}
                    closeOnBackdropClick={true}
                    actions={actions}
                >
                    <Container
                        className="archive-body"
                        orientation={Orientation.TopDown}
                        crossAlignment={ChildAlignment.Stretch}
                    >
                        {infoBanner}
                        {exportCard}
                        {restoreCard}
                        {messageRow}
                        {planCard}
                        {reportCard}
                    </Container>
                </Dialog>
                <ConfirmDialog ref={this.confirmRef} />
            </>
        );
    }

    private renderHeader(): ComponentChild {
        return (
            <Container className="archive-header" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Container className="dialog-mark" orientation={Orientation.LeftToRight}
                    mainAlignment={ChildAlignment.Center} crossAlignment={ChildAlignment.Center}>
                    <Icon src={UIIcon.TrayArrowDown} />
                </Container>
                <Container className="archive-header-text" orientation={Orientation.TopDown}>
                    <Label className="archive-title" caption={Messages.text("archive.title")} />
                    <Label className="archive-subtitle" caption={Messages.text("archive.subtitle")} />
                </Container>
                <Container className="archive-header-close" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Button className="dialog-close" imageOnly={true} title={Messages.text("action.close")}
                        onClick={this.handleClose}>
                        <Icon src={UIIcon.Close} />
                    </Button>
                </Container>
            </Container>
        );
    }

    private renderInfoBanner(): ComponentChild {
        return (
            <Container className="archive-alert" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Icon src={UIIcon.Info} />
                <Label
                    className="archive-alert-text"
                    caption={Messages.text("archive.intro")}
                />
            </Container>
        );
    }

    private renderMessage(message: string | undefined): ComponentChild {
        if (message === undefined) {
            return undefined;
        }

        return (
            <Container className="archive-alert archive-alert-error" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Icon src={UIIcon.Error} />
                <Label className="archive-alert-text" caption={message} />
            </Container>
        );
    }

    private renderCardLead(icon: UIIcon, title: string, detail?: string,
        alignment = ChildAlignment.Start): ComponentChild {
        const detailLabel = detail === undefined
            ? undefined
            : <Label className="archive-card-detail" caption={detail} />;

        return (
            <Container className="archive-card-lead" orientation={Orientation.LeftToRight}
                crossAlignment={alignment}>
                <Container className="dialog-mark" orientation={Orientation.LeftToRight}
                    mainAlignment={ChildAlignment.Center} crossAlignment={ChildAlignment.Center}>
                    <Icon src={icon} />
                </Container>
                <Container className="archive-card-text" orientation={Orientation.TopDown}>
                    <Label className="archive-card-title" caption={title} />
                    {detailLabel}
                </Container>
            </Container>
        );
    }

    private renderExport(): ComponentChild {
        const { busy } = this.state;

        const lead = this.renderCardLead(UIIcon.CloudDownload, Messages.text("archive.export"),
            Messages.text("archive.exportText"));

        return (
            <Container className="archive-card" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                {lead}
                <Container className="archive-card-action" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Button id="archive-export" disabled={busy}
                        onClick={() => {
                            void this.handleExport();
                        }}
                    >
                        <Icon src={UIIcon.Download} />
                        <span>{Messages.text("archive.saveArchive")}</span>
                    </Button>
                </Container>
            </Container>
        );
    }

    private renderRestore(): ComponentChild {
        const lead = this.renderCardLead(UIIcon.Settings,
            Messages.text("archive.restore"), Messages.text("archive.restoreText"));

        return (
            <Container className="archive-card" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                {lead}
                {this.renderDropzone()}
                {this.renderAreaChoices()}
                {this.renderPreviewRow()}
            </Container>
        );
    }

    private renderDropzone(): ComponentChild {
        const { archiveName, busy } = this.state;

        const fileName = archiveName ?? Messages.text("archive.noFile");

        return (
            <label className="archive-dropzone">
                <Container className="archive-dropzone-lead" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Icon src={UIIcon.Upload} />
                    <Container className="archive-dropzone-text" orientation={Orientation.TopDown}>
                        <Label className="archive-dropzone-title" caption={Messages.text("archive.chooseFile")} />
                        <Label className="archive-dropzone-name" caption={fileName} />
                    </Container>
                </Container>
                <span className="archive-dropzone-browse">{Messages.text("archive.browse")}</span>
                <input
                    id="archive-file"
                    className="archive-file-input"
                    type="file"
                    accept=".json,application/json"
                    onChange={(event) => {
                        void this.handleFileSelected(event);
                    }}
                    disabled={busy}
                />
            </label>
        );
    }

    private renderAreaChoices(): ComponentChild {
        const { sections, busy } = this.state;

        const disabled = busy;
        const allSelected = sections.size === archiveAreas.length;

        const choices = archiveAreas.map((area) => {
            const caption = Messages.text(area.caption);

            return (
                <label key={area.section} className="archive-area">
                    <Checkbox
                        id={`archive-area-${area.section}`}
                        checked={sections.has(area.section)}
                        ariaLabel={caption}
                        disabled={disabled}
                        onChange={(checked) => {
                            this.toggleArea(area.section, checked);
                        }}
                    />
                    <Icon src={area.icon} />
                    <Label className="archive-area-caption" caption={caption} />
                </label>
            );
        });

        return (
            <Container className="archive-areas" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                <Container className="archive-areas-header" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Label
                        className="archive-areas-title"
                        caption={Messages.text("archive.areas")}
                    />
                    <Container className="archive-areas-tools" orientation={Orientation.LeftToRight}
                        crossAlignment={ChildAlignment.Center}>
                        <Label className="archive-counter" caption={`${sections.size} / ${archiveAreas.length}`} />
                        <button type="button" className="archive-link" disabled={disabled}
                            onClick={this.handleToggleAll}>
                            {allSelected ? Messages.text("archive.deselectAll") : Messages.text("archive.selectAll")}
                        </button>
                    </Container>
                </Container>
                <div className="archive-area-grid">
                    {choices}
                </div>
            </Container>
        );
    }

    private renderPreviewRow(): ComponentChild {
        const { sections, archive, busy } = this.state;

        let hint: string;
        if (archive === undefined) {
            hint = Messages.text("archive.hintChooseFile");
        } else if (sections.size === 0) {
            hint = Messages.text("archive.hintChooseArea");
        } else {
            hint = Messages.format("archive.hintReadyToPreview", { count: sections.size });
        }

        return (
            <Container className="archive-action-row" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Label className="archive-hint" caption={hint} />
                <Button id="archive-preview" isDefault={true}
                    disabled={busy || archive === undefined || sections.size === 0}
                    onClick={() => {
                        void this.handlePreview();
                    }}
                >
                    <Icon src={UIIcon.Eye} />
                    <span>{Messages.text("archive.previewRestore")}</span>
                </Button>
            </Container>
        );
    }

    private renderPlan(plan: IArchivePlanData | undefined): ComponentChild {
        if (plan === undefined) {
            return undefined;
        }

        const { busy } = this.state;

        const counts = new Map<string, IArchiveOperationCounts>();
        let creates = 0;

        for (const object of plan.objects) {
            const entry = counts.get(object.section) ?? { create: 0, reuse: 0, bind: 0 };
            if (object.operation === 0) {
                entry.create += 1;
                creates += 1;
            } else if (object.operation === 1) {
                entry.reuse += 1;
            } else {
                entry.bind += 1;
            }

            counts.set(object.section, entry);
        }

        const lead = this.renderCardLead(UIIcon.Eye, Messages.text("archive.preview"), undefined,
            ChildAlignment.Center);
        const objectCount = Messages.format("archive.objectCount", { count: plan.objects.length });
        const createCount = Messages.format("archive.createCount", { count: creates });
        const totals = `${objectCount} · ${createCount}`;
        const summary = this.renderPlanSummary(counts);
        const dependencies = this.renderPlanDependencies(plan);
        const blockers = this.renderPlanBlockers(plan.blockers);
        const warnings = this.renderPlanWarnings(plan.warnings);
        const actions = this.renderPlanActions(plan, creates, busy);

        return (
            <Container className="archive-card archive-plan" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch} innerRef={this.planRef}>
                <Container className="archive-plan-heading" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    {lead}
                    <Label className="archive-plan-totals" caption={totals} />
                </Container>
                {summary}
                {dependencies}
                {blockers}
                {warnings}
                {actions}
            </Container>
        );
    }

    private renderPlanDependencies(plan: IArchivePlanData): ComponentChild {
        const rows = plan.objects.map((object) => {
            const requirer = object.requiredBy;

            return requirer === undefined ? undefined : this.renderDependencyRow(plan, object, requirer);
        }).filter((row) => {
            return row !== undefined;
        });

        if (rows.length === 0) {
            return undefined;
        }

        return (
            <Container className="archive-group" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                <Label className="archive-group-title" caption={Messages.text("archive.dependencies")} />
                {rows}
            </Container>
        );
    }

    private renderDependencyRow(plan: IArchivePlanData, object: IArchivePlanObjectData,
        requirer: { section: string; key: string; }): ComponentChild {
        const name = this.archiveRecordName(object.section, object.id);
        const objectText = `${sectionCaption(object.section)} · ${name ?? object.id ?? object.key}`;
        const requirerText = this.describePlanReference(plan, requirer.section, requirer.key);
        const caption = Messages.format("archive.requiredBy", { object: objectText, requirer: requirerText });

        return (
            <Container key={`dependency-${object.section}:${object.key}`} className="archive-dependency-row"
                orientation={Orientation.LeftToRight} crossAlignment={ChildAlignment.Start}>
                <Icon src={sectionIcon(object.section)} />
                <Label className="archive-dependency-text" caption={caption} />
            </Container>
        );
    }

    /**
     * @param plan The preview plan.
     * @param section The section of the referenced object.
     * @param key The plan key of the referenced object.
     *
     * @returns The area and the name of the object, or its ID when the archive does not name it.
     */
    private describePlanReference(plan: IArchivePlanData, section: string, key: string): string {
        const referenced = plan.objects.find((candidate) => {
            return candidate.section === section && candidate.key === key;
        });
        const name = this.archiveRecordName(section, referenced?.id);

        return `${sectionCaption(section)} · ${name ?? referenced?.id ?? key}`;
    }

    private renderPlanSummary(counts: ReadonlyMap<string, IArchiveOperationCounts>): ComponentChild {
        const rows = Array.from(counts.entries()).map(([section, entry]) => {
            return this.renderPlanSummaryRow(section, entry);
        });

        return (
            <div className="archive-plan-table-wrap">
                <table className="archive-plan-table" aria-label={Messages.text("archive.planTable")}>
                    <thead>
                        <tr>
                            <th scope="col">{Messages.text("archive.columnArea")}</th>
                            <th scope="col">{Messages.text("archive.columnToCreate")}</th>
                            <th scope="col">{Messages.text("archive.columnToReuse")}</th>
                            <th scope="col">{Messages.text("archive.columnToBind")}</th>
                        </tr>
                    </thead>
                    <tbody>{rows}</tbody>
                </table>
            </div>
        );
    }

    private renderPlanSummaryRow(section: string, counts: IArchiveOperationCounts): ComponentChild {
        const cells = [counts.create, counts.reuse, counts.bind].map((count, index) => {
            const className = count === 0 ? "archive-plan-count archive-plan-count-zero" : "archive-plan-count";

            return <td key={index} className={className}>{count}</td>;
        });

        return (
            <tr key={section}>
                <th scope="row">
                    <Container className="archive-plan-area" orientation={Orientation.LeftToRight}
                        crossAlignment={ChildAlignment.Center}>
                        <Icon src={sectionIcon(section)} />
                        <span>{sectionCaption(section)}</span>
                    </Container>
                </th>
                {cells}
            </tr>
        );
    }

    private renderPlanBlockers(issues: IArchiveIssueData[]): ComponentChild {
        if (issues.length === 0) {
            return undefined;
        }

        const blockers = issues.map((blocker, index) => {
            return this.renderBlocker(blocker, index);
        });

        return (
            <Container className="archive-group" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                <Container className="archive-plan-section-heading" orientation={Orientation.LeftToRight}
                    crossAlignment={ChildAlignment.Center}>
                    <Label className="archive-group-title" caption={Messages.text("archive.blockingConflicts")} />
                    <Container className="archive-conflict-badge" orientation={Orientation.LeftToRight}
                        crossAlignment={ChildAlignment.Center}>
                        <Icon src={UIIcon.Warning} />
                        <span>{Messages.format("archive.unresolved", { count: issues.length })}</span>
                    </Container>
                </Container>
                {blockers}
            </Container>
        );
    }

    private renderPlanWarnings(issues: IArchiveIssueData[]): ComponentChild {
        if (issues.length === 0) {
            return undefined;
        }

        const warnings = issues.map((warning, index) => {
            return this.renderNote(warning, index);
        });

        return (
            <Container className="archive-group" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                <Label className="archive-group-title" caption={Messages.text("archive.notes")} />
                {warnings}
            </Container>
        );
    }

    private renderPlanActions(plan: IArchivePlanData, creates: number, busy: boolean): ComponentChild {
        let hint: string;
        if (plan.blockers.length > 0) {
            hint = Messages.text("archive.hintResolveConflicts");
        } else if (creates === 0) {
            hint = Messages.text("archive.hintNothingToAdd");
        } else {
            hint = Messages.format("archive.wouldAdd", { count: creates });
        }

        const applyDisabled = busy || plan.blockers.length > 0 || creates === 0;

        return (
            <Container className="archive-action-row" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Label className="archive-hint" caption={hint} />
                <Button id="archive-apply" isDefault={true} disabled={applyDisabled}
                    onClick={() => {
                        void this.handleApply();
                    }}
                >
                    <Icon src={UIIcon.Check} />
                    <span>{Messages.text("archive.applyConfirmed")}</span>
                </Button>
            </Container>
        );
    }

    private renderBlocker(blocker: IArchiveIssueData, index: number): ComponentChild {
        const section = blocker.section;
        const { objectId } = blocker;
        const objectName = this.archiveRecordName(section, objectId);
        const sectionTitle = section === undefined ? Messages.text("archive.issueNoSection") : sectionCaption(section);

        let identity: string | undefined;
        if (objectName !== undefined && objectId !== undefined) {
            identity = Messages.format("archive.identity", { name: objectName, id: objectId });
        } else {
            identity = objectId;
        }

        const caption = identity === undefined
            ? sectionTitle
            : Messages.format("archive.issueCaption", { title: sectionTitle, identity });
        const chooser = this.renderMappingChoice(blocker);
        const resolution = this.blockerResolution(blocker);
        const message = blocker.code === "reserved-object"
            ? Messages.text("archive.reservedObject")
            : blocker.message;

        return (
            <Container key={`blocker-${index}`} className="archive-issue archive-issue-blocker"
                orientation={Orientation.LeftToRight} crossAlignment={ChildAlignment.Start}>
                <Icon src={UIIcon.Warning} />
                <Container className="archive-issue-body" orientation={Orientation.TopDown}
                    crossAlignment={ChildAlignment.Stretch}>
                    <Label className="archive-issue-title" caption={caption} />
                    <Label className="archive-issue-text" caption={message} />
                    <Label className="archive-issue-text" caption={resolution} />
                    {chooser}
                </Container>
            </Container>
        );
    }

    private archiveRecordName(section: string | undefined, id: string | undefined): string | undefined {
        const { archive } = this.state;

        if (section === undefined || id === undefined
            || typeof archive !== "object" || archive === null || !("sections" in archive)) {
            return undefined;
        }

        const { sections } = archive;
        if (typeof sections !== "object" || sections === null || !(section in sections)) {
            return undefined;
        }

        const records: unknown = Reflect.get(sections, section);
        if (!Array.isArray(records)) {
            return undefined;
        }

        for (const record of records as unknown[]) {
            if (typeof record === "object" && record !== null && "id" in record && record.id === id
                && "name" in record && typeof record.name === "string") {
                return record.name;
            }
        }

        return undefined;
    }

    private blockerResolution(blocker: IArchiveIssueData): string {
        const { targets } = this.state;

        if (blocker.code === "reserved-object") {
            return Messages.text("archive.resolutionReservedObject");
        }

        if (blocker.code === "reserved-missing") {
            return Messages.text("archive.resolutionReservedMissing");
        }

        if (blocker.section !== undefined && blocker.objectId !== undefined && mapableAreas.includes(blocker.section)
            && mapableIssues.has(blocker.code)) {
            if (targets === undefined) {
                return Messages.text("archive.resolutionTargetsUnavailable");
            }

            const candidates = blocker.section === "groups" ? targets.groups : targets.tags;
            if (candidates.length === 0) {
                return Messages.text("archive.resolutionNoTargets");
            }

            return blocker.section === "tags"
                ? Messages.text("archive.resolutionBindTag")
                : Messages.text("archive.resolutionBind");
        }

        return Messages.text("archive.resolutionUnbindable");
    }

    private renderMappingChoice(blocker: IArchiveIssueData): ComponentChild {
        const { targets, mappings, busy } = this.state;

        const section = blocker.section ?? "";
        const objectId = blocker.objectId;
        if (!mapableAreas.includes(section) || !mapableIssues.has(blocker.code)
            || objectId === undefined || targets === undefined) {
            return undefined;
        }

        const candidates: IArchiveTargetData[] = section === "groups"
            ? targets.groups
            : targets.tags;

        if (candidates.length === 0) {
            return undefined;
        }

        const current = mappings.find((mapping) => {
            return mapping.section === section && mapping.archiveId === objectId;
        });

        const options = candidates.map((candidate) => {
            return <option key={candidate.id} value={candidate.id}>{candidate.name}</option>;
        });

        return (
            <Container className="archive-bind-row" orientation={Orientation.LeftToRight}
                crossAlignment={ChildAlignment.Center}>
                <Label className="archive-bind-label" caption={Messages.text("archive.bindLabel")} />
                <select
                    className="archive-select"
                    aria-label={Messages.format("archive.selectLabel", {
                        section: sectionCaption(section).toLowerCase(),
                        id: objectId,
                    })}
                    value={current?.targetId ?? ""}
                    onChange={(event) => {
                        void this.handleMapping(event);
                    }}
                    data-section={section}
                    data-archive-id={objectId}
                    disabled={busy}
                >
                    <option value="">{Messages.text("archive.chooseExisting")}</option>
                    {options}
                </select>
            </Container>
        );
    }

    private renderNote(note: IArchiveIssueData, index: number): ComponentChild {
        return (
            <Container key={`note-${index}`} className="archive-issue archive-issue-note"
                orientation={Orientation.LeftToRight} crossAlignment={ChildAlignment.Start}>
                <Icon src={UIIcon.Info} />
                <Label className="archive-issue-text" caption={note.message} />
            </Container>
        );
    }

    private renderReport(report: IArchiveApplyReportData | undefined): ComponentChild {
        if (report === undefined) {
            return undefined;
        }

        const rows = report.sections.map((section) => {
            return (
                <Label
                    key={section.section}
                    className="archive-summary-row"
                    caption={Messages.format("archive.reportRow", {
                        section: sectionCaption(section.section),
                        created: section.created,
                        reused: section.reused,
                        mapped: section.mapped,
                    })}
                />
            );
        });

        const lead = this.renderCardLead(UIIcon.Check, Messages.text("archive.result"),
            Messages.text("archive.resultText"));

        return (
            <Container className="archive-card" orientation={Orientation.TopDown}
                crossAlignment={ChildAlignment.Stretch}>
                {lead}
                <Container className="archive-summary" orientation={Orientation.TopDown}
                    crossAlignment={ChildAlignment.Stretch}>
                    {rows}
                </Container>
            </Container>
        );
    }

    private async loadTargets(): Promise<void> {
        const { dataModel } = this.props;

        const targets = await dataModel.listArchiveTargets();
        this.setState({ targets });
    }

    private handleClose = (): void => {
        this.dialogRef.current?.close(true);
    };

    private handleExport = async (): Promise<void> => {
        const { dataModel } = this.props;

        this.setState({ busy: true });

        try {
            const archive = await dataModel.exportArchive();
            if (archive === undefined) {
                this.setState({ message: Messages.text("archive.exportFailed") });

                return;
            }

            const url = URL.createObjectURL(archive);
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = `animada-archive-${new Date().toISOString().slice(0, 10)}.json`;
            anchor.click();
            URL.revokeObjectURL(url);
            void NotificationCenter.showInfo({ key: "notice.archiveDownloaded" });
        } finally {
            this.setState({ busy: false });
        }
    };

    private handleFileSelected = async (event: Event): Promise<void> => {
        const input = event.currentTarget as HTMLInputElement;
        const file = input.files?.[0];
        if (file === undefined) {
            return;
        }

        try {
            const text = await file.text();
            const archive: unknown = JSON.parse(text);

            this.setState({
                archive,
                archiveName: file.name,
                plan: undefined,
                report: undefined,
                mappings: [],
                message: undefined,
            });
        } catch {
            this.setState({
                archive: undefined,
                archiveName: undefined,
                plan: undefined,
                report: undefined,
                message: Messages.text("archive.notJson"),
            });
        }
    };

    private toggleArea(area: string, checked: boolean): void {
        const { sections } = this.state;

        const updated = new Set(sections);
        if (checked) {
            updated.add(area);
        } else {
            updated.delete(area);
        }

        this.setState({ sections: updated, plan: undefined });
    }

    private handleToggleAll = (): void => {
        const { sections } = this.state;

        const updated = sections.size === archiveAreas.length ? new Set<string>() : new Set(selectableAreas);
        this.setState({ sections: updated, plan: undefined });
    };

    private handlePreview = async (): Promise<void> => {
        const { mappings } = this.state;

        await this.preview(mappings, true);
    };

    private handleMapping = async (event: Event): Promise<void> => {
        const select = event.currentTarget as HTMLSelectElement;
        const section = select.dataset.section ?? "";
        const archiveId = select.dataset.archiveId ?? "";
        const targetId = select.value;

        const mappings = this.state.mappings.filter((mapping) => {
            return !(mapping.section === section && mapping.archiveId === archiveId);
        });

        if (targetId !== "") {
            mappings.push({ section, archiveId, targetId });
        }

        await this.preview(mappings);
    };

    private async preview(mappings: IArchiveMappingData[], scrollToPlan = false): Promise<void> {
        const { dataModel } = this.props;
        const { archive, sections } = this.state;

        if (archive === undefined) {
            return;
        }

        const selection = sections.size === selectableAreas.length
            ? undefined
            : {
                sections: selectableAreas.filter((area) => {
                    return sections.has(area);
                })
            };

        this.setState({ busy: true, message: undefined, report: undefined });

        try {
            const response = await dataModel.previewArchive({ archive, selection, mappings });
            if (!response.ok || response.body === undefined) {
                this.setState({
                    plan: undefined,
                    mappings,
                    message: response.message ?? Messages.text("archive.previewFailed"),
                });

                return;
            }

            this.setState({ plan: response.body, mappings }, () => {
                if (scrollToPlan) {
                    this.planRef.current?.scrollIntoView({ block: "start", inline: "nearest" });
                }
            });
        } finally {
            this.setState({ busy: false });
        }
    }

    private handleApply = async (): Promise<void> => {
        const { dataModel } = this.props;
        const { archive, plan, sections, mappings } = this.state;

        if (archive === undefined || plan === undefined) {
            return;
        }

        const toCreate = plan.objects.filter((object) => {
            return object.operation === 0;
        }).length;

        const closure = await this.confirmRef.current?.show(
            Messages.format("archive.confirmApply", { count: toCreate }),
            { accept: Messages.text("archive.apply") },
            Messages.text("archive.applyPlan"),
            [
                Messages.text("archive.neverOverwrites"),
                Messages.text("archive.oneTransaction"),
            ],
            undefined,
            true,
        );

        if (closure !== DialogResponseClosure.Accept) {
            return;
        }

        const selection = sections.size === selectableAreas.length
            ? undefined
            : {
                sections: selectableAreas.filter((area) => {
                    return sections.has(area);
                })
            };

        this.setState({ busy: true, message: undefined });

        try {
            const response = await dataModel.applyArchive({
                archive, selection, mappings, planDigest: plan.planDigest,
            });

            if (response.ok && response.body !== undefined) {
                this.setState({ report: response.body, plan: undefined });
                void NotificationCenter.showInfo({ key: "notice.archiveApplied" });

                return;
            }

            // Without blockers the plan was refused as a whole: the destination changed or a restore is running.
            this.setState({
                plan: undefined,
                message: response.message ?? Messages.text("archive.applyFailed"),
            });
        } finally {
            this.setState({ busy: false });
        }
    };
}
