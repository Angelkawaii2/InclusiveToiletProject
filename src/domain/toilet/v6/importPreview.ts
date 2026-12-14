import {findNearbyToilets, formatDistanceMeters} from "@/domain/geo/distance";
import {computeRecordDiffs, isDeltaBundle, type FieldDiff} from "./deltaBundle";
import {normalizeImportedToilets} from "./legacyImport";
import type {ToiletPlace} from "./types";

export interface ImportPreviewItem {
    id: string;
    status: "create" | "update" | "conflict";
    incoming: ToiletPlace;
    existing?: ToiletPlace;
    diffs: FieldDiff[];
    nearbyWarning?: string;
    selected: boolean;
    fieldSelections: Record<string, "incoming" | "existing">;
}

export interface ImportPreviewReport {
    items: ImportPreviewItem[];
    errors: string[];
    stats: {
        total: number;
        creates: number;
        updates: number;
        conflicts: number;
        nearbyWarnings: number;
    };
}

export function analyzeImportPayload(input: unknown, existingToilets: ToiletPlace[]): ImportPreviewReport {
    const rawRecords = isDeltaBundle(input)
        ? input.changes.map((c) => c.record)
        : input;
    const normalized = normalizeImportedToilets(rawRecords);
    const existingById = new Map(existingToilets.map((t) => [t.id, t]));

    const items: ImportPreviewItem[] = [];
    let creates = 0;
    let updates = 0;
    let conflicts = 0;
    let nearbyWarnings = 0;

    for (const incoming of normalized.toilets) {
        const existing = existingById.get(incoming.id);
        if (!existing) {
            creates += 1;
            const nearby = findNearbyToilets(incoming.location, existingToilets, 50, incoming.id, 1)[0];
            const nearbyWarning = nearby
                ? `距已有「${nearby.toilet.name}」仅 ${formatDistanceMeters(nearby.distanceMeters)}`
                : undefined;
            if (nearbyWarning) nearbyWarnings += 1;
            items.push({
                id: incoming.id,
                status: "create",
                incoming,
                diffs: [],
                nearbyWarning,
                selected: true,
                fieldSelections: {},
            });
            continue;
        }

        const diffs = computeRecordDiffs(existing, incoming);
        const isOlderThanExisting = existing.audit.updatedAt > incoming.audit.updatedAt && diffs.length > 0;
        const status: "update" | "conflict" = isOlderThanExisting ? "conflict" : "update";
        if (status === "conflict") conflicts += 1;
        else updates += 1;

        const fieldSelections: Record<string, "incoming" | "existing"> = {};
        for (const d of diffs) {
            fieldSelections[d.field] = status === "conflict" ? "existing" : "incoming";
        }

        items.push({
            id: incoming.id,
            status,
            incoming,
            existing,
            diffs,
            selected: diffs.length > 0,
            fieldSelections,
        });
    }

    return {
        items,
        errors: normalized.errors,
        stats: {
            total: items.length,
            creates,
            updates,
            conflicts,
            nearbyWarnings,
        },
    };
}

export function applyFieldMerge(
    existing: ToiletPlace | undefined,
    incoming: ToiletPlace,
    fieldSelections: Record<string, "incoming" | "existing">
): ToiletPlace {
    if (!existing) return structuredClone(incoming);
    const merged = structuredClone(existing);

    const pick = (field: string) => fieldSelections[field] === "incoming";

    if (pick("name")) merged.name = incoming.name;
    if (pick("aliases")) merged.aliases = incoming.aliases ? [...incoming.aliases] : undefined;
    if (pick("isActive")) merged.isActive = incoming.isActive;
    if (pick("location")) merged.location = {...incoming.location};
    if (pick("address.description")) {
        merged.address = {
            ...(merged.address || {}),
            ...(incoming.address || {}),
        };
    }
    if (pick("kinds")) merged.kinds = [...incoming.kinds];
    if (pick("access.restriction")) merged.access.restriction = incoming.access.restriction;
    if (pick("access.notes")) merged.access.notes = incoming.access.notes;
    if (pick("accessibility.hasAccessibleToilet")) merged.accessibility.hasAccessibleToilet = incoming.accessibility.hasAccessibleToilet;
    if (pick("accessibility.isSeparateStall")) merged.accessibility.isSeparateStall = incoming.accessibility.isSeparateStall;
    if (pick("accessibility.isLocked")) merged.accessibility.isLocked = incoming.accessibility.isLocked;
    if (pick("accessibility.unlockMethod")) merged.accessibility.unlockMethod = incoming.accessibility.unlockMethod;
    if (pick("openingHours.isAlwaysOpen") || pick("openingHours.text")) {
        merged.openingHours = {
            ...(merged.openingHours || {isAlwaysOpen: null}),
            ...(pick("openingHours.isAlwaysOpen") ? {isAlwaysOpen: incoming.openingHours?.isAlwaysOpen ?? null} : {}),
            ...(pick("openingHours.text") ? {text: incoming.openingHours?.text} : {}),
        };
    }
    if (pick("facilities")) merged.facilities = {...merged.facilities, ...incoming.facilities};
    if (pick("audit.reviewed")) merged.audit.reviewed = incoming.audit.reviewed;

    merged.audit.updatedAt = Math.max(existing.audit.updatedAt, incoming.audit.updatedAt, Date.now());
    return merged;
}
