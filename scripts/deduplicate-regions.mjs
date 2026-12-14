import {createHash} from "node:crypto";
import {readdirSync, readFileSync, writeFileSync} from "node:fs";
import {join, resolve} from "node:path";

const REGIONS_DIR = resolve("public/data/regions");
const MANIFEST_PATH = resolve("public/data/manifest.json");

const GENERIC_NAMES = new Set(["公共厕所", "公厕", "卫生间", "厕所", "男洗手间", "女洗手间", "洗手间", "未命名卫生间"]);
const RESTRICTION_PRIORITY = {public: 4, customersOnly: 3, ticketedArea: 2, private: 1, unknown: 0};

function isGenericName(name) {
    return !name || GENERIC_NAMES.has(name.trim());
}

function recordScore(r) {
    let score = 0;
    if (r.audit?.reviewed) score += 100;
    if (r.isActive) score += 20;
    if (!isGenericName(r.name)) score += 30;
    if (r.kinds?.some((k) => k !== "other")) score += 15;
    if (r.accessibility?.hasAccessibleToilet !== null && r.accessibility?.hasAccessibleToilet !== undefined) score += 10;
    if (r.openingHours?.text || r.openingHours?.isAlwaysOpen !== null) score += 10;
    if (r.media?.length) score += 10;
    score += Object.values(r.facilities || {}).filter((v) => v !== null && v !== undefined).length * 3;
    if (r.address?.description) score += Math.min(10, r.address.description.length / 4);
    return score;
}

function mergeTriBool(values, preferTrue = true) {
    const hasTrue = values.includes(true);
    const hasFalse = values.includes(false);
    if (preferTrue) {
        if (hasTrue) return true;
        if (hasFalse) return false;
        return null;
    }
    if (hasFalse) return false;
    if (hasTrue) return true;
    return null;
}

function mergeDistinctStrings(list, maxItems = 4) {
    const unique = [...new Set(list.map((s) => (s || "").trim()).filter(Boolean))];
    return unique.slice(0, maxItems);
}

function mergeGroup(group, regionId) {
    if (group.length === 1) return group[0];

    const sorted = [...group].sort((a, b) => {
        const diff = recordScore(b) - recordScore(a);
        if (diff !== 0) return diff;
        return (b.audit?.updatedAt || 0) - (a.audit?.updatedAt || 0);
    });

    const primary = structuredClone(sorted[0]);

    // Name & aliases
    const aliasPool = [];
    for (const r of sorted) {
        if (r.name && r.name !== primary.name && !isGenericName(r.name)) aliasPool.push(r.name);
        for (const a of r.aliases || []) {
            if (a && a !== primary.name) aliasPool.push(a);
        }
    }
    const mergedAliases = mergeDistinctStrings(aliasPool, 8);
    if (mergedAliases.length > 0) primary.aliases = mergedAliases;

    // Active status
    primary.isActive = sorted.some((r) => r.isActive);

    // Kinds union (drop "other" if specific kinds exist)
    const kindSet = new Set();
    for (const r of sorted) {
        for (const k of r.kinds || []) kindSet.add(k);
    }
    if (kindSet.size > 1) kindSet.delete("other");
    if (regionId === "fuzhou" && kindSet.has("allGender") && !kindSet.has("female")) {
        kindSet.delete("male");
    }
    primary.kinds = kindSet.size > 0 ? [...kindSet] : ["other"];

    // Address: keep most detailed description
    const bestDesc = sorted
        .map((r) => r.address?.description || "")
        .sort((a, b) => b.length - a.length)[0];
    primary.address = {
        country: sorted.find((r) => r.address?.country)?.address?.country || primary.address?.country,
        province: sorted.find((r) => r.address?.province)?.address?.province || primary.address?.province,
        city: sorted.find((r) => r.address?.city)?.address?.city || primary.address?.city,
        description: bestDesc || primary.address?.description,
    };

    // Access restriction & notes
    let bestRestriction = primary.access?.restriction || "unknown";
    for (const r of sorted) {
        const cand = r.access?.restriction || "unknown";
        if ((RESTRICTION_PRIORITY[cand] ?? 0) > (RESTRICTION_PRIORITY[bestRestriction] ?? 0)) {
            bestRestriction = cand;
        }
    }
    const accessNotes = mergeDistinctStrings(sorted.map((r) => r.access?.notes), 3).join("；");
    primary.access = {
        restriction: bestRestriction,
        ...(accessNotes ? {notes: accessNotes} : {}),
    };

    // Facilities merge
    const allFacilityKeys = new Set();
    for (const r of sorted) {
        for (const k of Object.keys(r.facilities || {})) allFacilityKeys.add(k);
    }
    const mergedFacilities = {};
    for (const k of allFacilityKeys) {
        const val = mergeTriBool(sorted.map((r) => r.facilities?.[k] ?? null), true);
        if (val !== null) mergedFacilities[k] = val;
    }
    primary.facilities = mergedFacilities;

    // Accessibility merge
    const accNotes = mergeDistinctStrings(sorted.map((r) => r.accessibility?.notes), 3).join("；");
    const unlockMethod = sorted.find((r) => r.accessibility?.unlockMethod)?.accessibility?.unlockMethod;
    primary.accessibility = {
        hasAccessibleToilet: mergeTriBool(sorted.map((r) => r.accessibility?.hasAccessibleToilet ?? null), true),
        isSeparateStall: mergeTriBool(sorted.map((r) => r.accessibility?.isSeparateStall ?? null), true),
        isLocked: mergeTriBool(sorted.map((r) => r.accessibility?.isLocked ?? null), false),
        ...(unlockMethod ? {unlockMethod} : {}),
        ...(accNotes ? {notes: accNotes} : {}),
    };

    // Opening hours
    const alwaysOpen = mergeTriBool(sorted.map((r) => r.openingHours?.isAlwaysOpen ?? null), true);
    const openText = alwaysOpen === true
        ? "24 小时开放"
        : sorted.find((r) => r.openingHours?.text)?.openingHours?.text;
    const openPeriods = sorted.find((r) => r.openingHours?.periods?.length)?.openingHours?.periods;
    if (alwaysOpen !== null || openText || openPeriods) {
        primary.openingHours = {
            isAlwaysOpen: alwaysOpen,
            ...(openText ? {text: openText} : {}),
            ...(openPeriods ? {periods: openPeriods} : {}),
        };
    }

    // Media & observations
    const mediaMap = new Map();
    for (const r of sorted) {
        for (const m of r.media || []) {
            if (m?.url && !mediaMap.has(m.url)) mediaMap.set(m.url, m);
        }
    }
    if (mediaMap.size > 0) primary.media = [...mediaMap.values()];

    const obsMap = new Map();
    for (const r of sorted) {
        for (const o of r.observations || []) {
            if (o?.id && !obsMap.has(o.id)) obsMap.set(o.id, o);
        }
    }
    if (obsMap.size > 0) primary.observations = [...obsMap.values()];

    // External IDs traceability
    const mergedIds = sorted.slice(1).map((r) => r.externalIds?.sourceId || r.id).slice(0, 10);
    primary.externalIds = {
        ...(primary.externalIds || {}),
        mergedCount: String(sorted.length),
        ...(mergedIds.length > 0 ? {mergedSourceIds: mergedIds.join(",")} : {}),
    };

    // Audit timestamps
    const createdAts = sorted.map((r) => r.audit?.createdAt).filter(Number.isFinite);
    const updatedAts = sorted.map((r) => r.audit?.updatedAt).filter(Number.isFinite);
    const sourceAts = sorted.map((r) => r.audit?.sourceUpdatedAt).filter(Number.isFinite);
    const importedAts = sorted.map((r) => r.audit?.importedAt).filter(Number.isFinite);
    primary.audit = {
        ...primary.audit,
        createdAt: createdAts.length ? Math.min(...createdAts) : primary.audit.createdAt,
        updatedAt: updatedAts.length ? Math.max(...updatedAts) : primary.audit.updatedAt,
        ...(sourceAts.length ? {sourceUpdatedAt: Math.max(...sourceAts)} : {}),
        ...(importedAts.length ? {importedAt: Math.max(...importedAts)} : {}),
        reviewed: sorted.some((r) => r.audit?.reviewed === true),
    };

    return primary;
}

const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
let totalBefore = 0;
let totalAfter = 0;

for (const region of manifest.regions) {
    const fileName = region.dataUrl.replace("./regions/", "");
    const filePath = join(REGIONS_DIR, fileName);
    const rows = JSON.parse(readFileSync(filePath, "utf8"));
    totalBefore += rows.length;

    const groups = new Map();
    for (const r of rows) {
        const key = `${r.location.lat.toFixed(6)},${r.location.lon.toFixed(6)}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(r);
    }

    const deduped = [...groups.values()].map((g) => mergeGroup(g, region.id));
    totalAfter += deduped.length;

    const serialized = `${JSON.stringify(deduped)}\n`;
    writeFileSync(filePath, serialized);

    const lons = deduped.map((r) => r.location.lon);
    const lats = deduped.map((r) => r.location.lat);
    region.recordCount = deduped.length;
    region.bbox = [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
    region.sha256 = createHash("sha256").update(serialized).digest("hex");

    const removed = rows.length - deduped.length;
    console.log(`${region.id}: ${rows.length} -> ${deduped.length} (merged -${removed})`);
}

manifest.generatedAt = Date.now();
writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest)}\n`);
console.log(`\nTotal: ${totalBefore} -> ${totalAfter} (merged -${totalBefore - totalAfter} exact-coordinate duplicates)`);
