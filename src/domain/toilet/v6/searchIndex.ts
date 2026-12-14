import {
    ACCESS_RESTRICTION_LABEL_MAP,
    FACILITY_LABEL_MAP,
    TOILET_KIND_LABEL_MAP,
} from "./options";
import type {FacilityKey, ToiletPlace} from "./types";

export function buildToiletSearchText(item: ToiletPlace): string {
    const tokens: string[] = [
        item.name,
        ...(item.aliases || []),
        item.address?.country || "",
        item.address?.province || "",
        item.address?.city || "",
        item.address?.description || "",
        item.access.restriction,
        ACCESS_RESTRICTION_LABEL_MAP.get(item.access.restriction) || "",
        item.access.notes || "",
        item.accessibility.notes || "",
        item.accessibility.unlockMethod || "",
        item.openingHours?.text || "",
        Number.isFinite(item.location?.lat) ? item.location.lat.toFixed(5) : "",
        Number.isFinite(item.location?.lon) ? item.location.lon.toFixed(5) : "",
    ];

    for (const kind of item.kinds || []) {
        tokens.push(kind, TOILET_KIND_LABEL_MAP.get(kind) || "");
    }

    if (item.accessibility.hasAccessibleToilet === true) tokens.push("无障碍", "残卫", "accessible");
    if (item.accessibility.isSeparateStall === true) tokens.push("单独隔间", "独立单间");
    if (item.accessibility.isLocked === true) tokens.push("上锁", "需解锁");
    if (item.accessibility.isLocked === false) tokens.push("未上锁");
    if (item.openingHours?.isAlwaysOpen === true) tokens.push("24小时", "全天开放");
    if (item.audit.reviewed) tokens.push("已核验", "已review");

    for (const [key, value] of Object.entries(item.facilities || {})) {
        if (value === true) {
            tokens.push(key, FACILITY_LABEL_MAP.get(key as FacilityKey) || "");
        }
    }

    return tokens.filter(Boolean).join(" ").toLowerCase();
}

export interface ToiletSearchIndex {
    matches(id: string, query: string): boolean;
    getText(id: string): string;
}

export function createToiletSearchIndex(items: ToiletPlace[]): ToiletSearchIndex {
    const map = new Map<string, string>();
    for (const item of items) {
        map.set(item.id, buildToiletSearchText(item));
    }
    return {
        matches(id: string, query: string): boolean {
            const trimmed = query.trim().toLowerCase();
            if (!trimmed) return true;
            const haystack = map.get(id);
            if (!haystack) return false;
            const terms = trimmed.split(/\s+/).filter(Boolean);
            return terms.every((term) => haystack.includes(term));
        },
        getText(id: string): string {
            return map.get(id) ?? "";
        },
    };
}
