import {DATA_VERSION} from "@/constants/projectVersions";
import type {ToiletPlace} from "./types";
import type {RecordOrigin} from "@/domain/toilet/recordState";

export const DELTA_BUNDLE_FORMAT = "itp-delta-v1";

export type DeltaOperation = "create" | "update" | "verify" | "deprecate";

export interface FieldDiff {
    field: string;
    label: string;
    before: unknown;
    after: unknown;
}

export interface ToiletDeltaEntry {
    op: DeltaOperation;
    id: string;
    baseUpdatedAt: number | null;
    changedFields: FieldDiff[];
    record: ToiletPlace;
}

export interface ToiletDeltaBundle {
    format: typeof DELTA_BUNDLE_FORMAT;
    schemaVersion: string;
    exportedAt: number;
    contributor?: {
        name?: string;
        note?: string;
    };
    summary: {
        total: number;
        created: number;
        updated: number;
        verified: number;
        deprecated: number;
        cities: string[];
    };
    changes: ToiletDeltaEntry[];
}

export interface DeltaSourceEntry {
    toilet: ToiletPlace;
    origin: RecordOrigin;
    baseUpdatedAt: number | null;
    baseSnapshot?: ToiletPlace;
}

function stableEqual(a: unknown, b: unknown): boolean {
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export function computeRecordDiffs(base: ToiletPlace | undefined, current: ToiletPlace): FieldDiff[] {
    if (!base) return [];
    const checks: Array<{ field: string; label: string; before: unknown; after: unknown }> = [
        {field: "name", label: "名称", before: base.name, after: current.name},
        {field: "aliases", label: "别名", before: base.aliases || [], after: current.aliases || []},
        {field: "isActive", label: "启用状态", before: base.isActive, after: current.isActive},
        {
            field: "location",
            label: "坐标",
            before: `${base.location.lat.toFixed(6)},${base.location.lon.toFixed(6)}`,
            after: `${current.location.lat.toFixed(6)},${current.location.lon.toFixed(6)}`,
        },
        {
            field: "address.description",
            label: "地址描述",
            before: base.address?.description || "",
            after: current.address?.description || "",
        },
        {field: "kinds", label: "卫生间类型", before: base.kinds, after: current.kinds},
        {field: "access.restriction", label: "进入限制", before: base.access.restriction, after: current.access.restriction},
        {field: "access.notes", label: "通行备注", before: base.access.notes || "", after: current.access.notes || ""},
        {
            field: "accessibility.hasAccessibleToilet",
            label: "无障碍卫生间",
            before: base.accessibility.hasAccessibleToilet,
            after: current.accessibility.hasAccessibleToilet,
        },
        {
            field: "accessibility.isSeparateStall",
            label: "单独隔间",
            before: base.accessibility.isSeparateStall,
            after: current.accessibility.isSeparateStall,
        },
        {
            field: "accessibility.isLocked",
            label: "是否上锁",
            before: base.accessibility.isLocked,
            after: current.accessibility.isLocked,
        },
        {
            field: "accessibility.unlockMethod",
            label: "解锁方式",
            before: base.accessibility.unlockMethod || "",
            after: current.accessibility.unlockMethod || "",
        },
        {
            field: "openingHours.isAlwaysOpen",
            label: "24小时开放",
            before: base.openingHours?.isAlwaysOpen ?? null,
            after: current.openingHours?.isAlwaysOpen ?? null,
        },
        {
            field: "openingHours.text",
            label: "开放时间说明",
            before: base.openingHours?.text || "",
            after: current.openingHours?.text || "",
        },
        {field: "facilities", label: "设施", before: base.facilities, after: current.facilities},
        {field: "audit.reviewed", label: "人工核验", before: base.audit.reviewed, after: current.audit.reviewed},
    ];

    return checks.filter((item) => !stableEqual(item.before, item.after));
}

function classifyOperation(entry: DeltaSourceEntry, diffs: FieldDiff[]): DeltaOperation {
    if (entry.origin === "localCreate") return "create";
    if (!entry.toilet.isActive && entry.baseSnapshot?.isActive !== false) return "deprecate";
    const nonReviewDiffs = diffs.filter((d) => d.field !== "audit.reviewed");
    if (entry.toilet.audit.reviewed && nonReviewDiffs.length === 0) return "verify";
    return "update";
}

export function buildDeltaBundle(
    entries: DeltaSourceEntry[],
    contributor?: { name?: string; note?: string }
): ToiletDeltaBundle {
    const changes: ToiletDeltaEntry[] = [];
    const citySet = new Set<string>();
    let created = 0;
    let updated = 0;
    let verified = 0;
    let deprecated = 0;

    for (const entry of entries) {
        const diffs = computeRecordDiffs(entry.baseSnapshot, entry.toilet);
        const op = classifyOperation(entry, diffs);
        if (op === "create") created += 1;
        else if (op === "deprecate") deprecated += 1;
        else if (op === "verify") verified += 1;
        else updated += 1;

        if (entry.toilet.address?.city) citySet.add(entry.toilet.address.city);
        changes.push({
            op,
            id: entry.toilet.id,
            baseUpdatedAt: entry.baseUpdatedAt,
            changedFields: diffs,
            record: entry.toilet,
        });
    }

    return {
        format: DELTA_BUNDLE_FORMAT,
        schemaVersion: DATA_VERSION,
        exportedAt: Date.now(),
        ...(contributor?.name || contributor?.note
            ? {
                contributor: {
                    ...(contributor.name?.trim() ? {name: contributor.name.trim()} : {}),
                    ...(contributor.note?.trim() ? {note: contributor.note.trim()} : {}),
                },
            }
            : {}),
        summary: {
            total: changes.length,
            created,
            updated,
            verified,
            deprecated,
            cities: [...citySet],
        },
        changes,
    };
}

export function isDeltaBundle(value: unknown): value is ToiletDeltaBundle {
    return typeof value === "object"
        && value !== null
        && (value as {format?: unknown}).format === DELTA_BUNDLE_FORMAT
        && Array.isArray((value as {changes?: unknown}).changes);
}

export function createDeltaFilename(date = new Date()): string {
    const ts = [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0"),
        "-",
        String(date.getHours()).padStart(2, "0"),
        String(date.getMinutes()).padStart(2, "0"),
    ].join("");
    return `itp-delta-v1-${ts}.json`;
}

export function generateContributionMarkdown(bundle: ToiletDeltaBundle): string {
    const s = bundle.summary;
    const lines = [
        `### 数据贡献摘要（\`${bundle.format}\`）`,
        "",
        `- **总变更条数**：${s.total} 条（新增 ${s.created} / 修改 ${s.updated} / 核验 ${s.verified} / 停用 ${s.deprecated}）`,
        `- **涉及城市**：${s.cities.length > 0 ? s.cities.join("、") : "未指定"}`,
        `- **Schema 版本**：\`${bundle.schemaVersion}\``,
        `- **导出时间**：${new Date(bundle.exportedAt).toLocaleString("zh-CN")}`,
    ];
    if (bundle.contributor?.name) lines.push(`- **贡献者**：${bundle.contributor.name}`);
    if (bundle.contributor?.note) lines.push(`- **说明**：${bundle.contributor.note}`);

    lines.push("", "#### 变更明细（前 15 条）", "");
    for (const item of bundle.changes.slice(0, 15)) {
        const fields = item.changedFields.map((f) => f.label).join("、");
        lines.push(`- \`[${item.op}]\` **${item.record.name}** (\`${item.id}\`)${fields ? ` — 变更字段：${fields}` : ""}`);
    }
    if (bundle.changes.length > 15) {
        lines.push(`- ...其余 ${bundle.changes.length - 15} 条见附件 Delta JSON 文件`);
    }
    return lines.join("\n");
}

export function buildGitHubIssueUrl(
    bundle: ToiletDeltaBundle,
    repoSlug = "Angelkawaii2/InclusiveToiletProject"
): string {
    const s = bundle.summary;
    const cityTag = s.cities.length > 0 ? `[${s.cities.slice(0, 2).join("/")}] ` : "";
    const title = `${cityTag}数据贡献：共 ${s.total} 条（新增${s.created}/修改${s.updated}/核验${s.verified}）`;
    const url = new URL(`https://github.com/${repoSlug}/issues/new`);
    url.searchParams.set("template", "data-contribution.yml");
    url.searchParams.set("title", title);
    url.searchParams.set("summary", generateContributionMarkdown(bundle));
    return url.toString();
}
