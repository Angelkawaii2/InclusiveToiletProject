import {defineStore} from "pinia";
import {normalizeToiletKinds, type ToiletPlace} from "@/domain/toilet/v6";
import {
    inferRecordOrigin,
    type RecordChangeKind,
    type RecordOrigin,
} from "@/domain/toilet/recordState";
import {idbDelete, idbGet, idbPut, STORE_LOCAL_CACHE} from "@/domain/storage/itpDb";

const STORAGE_KEY = "itp.local.toilet-cache.v6";
const IDB_ENTRIES_KEY = "entries";
const CACHE_FORMAT = "itp.local.toilet-cache.v3";
const LEGACY_CACHE_FORMAT = "itp.local.toilet-cache.v2";

export interface LocalToiletSyncMetadata {
    baseUpdatedAt: number | null;
    origin: RecordOrigin;
    changeKind: RecordChangeKind;
    baseSnapshot?: ToiletPlace;
    conflict?: {
        sourceUpdatedAt: number;
        detectedAt: number;
        sourceRecord: ToiletPlace;
    };
}

interface LocalToiletCacheEntry {
    toilet: ToiletPlace;
    sync: LocalToiletSyncMetadata;
}

interface LocalToiletCachePayload {
    format: typeof CACHE_FORMAT;
    entries: LocalToiletCacheEntry[];
}

interface LegacyLocalToiletCacheEntry {
    toilet: ToiletPlace;
    sync: {
        baseUpdatedAt: number | null;
        locallyEdited: boolean;
        conflict?: LocalToiletSyncMetadata["conflict"];
    };
}

function isToiletPlaceArray(value: unknown): value is ToiletPlace[] {
    return Array.isArray(value);
}

function normalizeCachedToilet(toilet: ToiletPlace): ToiletPlace {
    return {...toilet, kinds: normalizeToiletKinds(toilet.kinds)};
}

function readCachedEntries(): LocalToiletCacheEntry[] {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        if (isToiletPlaceArray(parsed)) {
            // v1 缓存没有同步元数据；保守地将其视为人工改动，避免静默覆盖。
            return parsed.map((toilet) => ({
                toilet: normalizeCachedToilet(toilet),
                sync: {baseUpdatedAt: null, origin: inferRecordOrigin(toilet), changeKind: "modified"},
            }));
        }
        if (typeof parsed === "object" && parsed !== null && "format" in parsed && "entries" in parsed) {
            const payload = parsed as {format?: string; entries?: unknown[]};
            if (!Array.isArray(payload.entries)) return [];
            if (payload.format === CACHE_FORMAT) {
                return (payload.entries as LocalToiletCacheEntry[]).map((entry) => ({
                    ...entry,
                    toilet: normalizeCachedToilet(entry.toilet),
                }));
            }
            if (payload.format === LEGACY_CACHE_FORMAT) {
                return (payload.entries as LegacyLocalToiletCacheEntry[]).map((entry) => ({
                    toilet: normalizeCachedToilet(entry.toilet),
                    sync: {
                        baseUpdatedAt: entry.sync.baseUpdatedAt,
                        origin: inferRecordOrigin(entry.toilet),
                        changeKind: entry.sync.locallyEdited ? "modified" : "none",
                        conflict: entry.sync.conflict,
                    },
                }));
            }
        }
        return [];
    } catch {
        return [];
    }
}

function serializePayload(entries: LocalToiletCacheEntry[]): LocalToiletCachePayload {
    return JSON.parse(JSON.stringify({format: CACHE_FORMAT, entries})) as LocalToiletCachePayload;
}

function writeCachedEntries(entries: LocalToiletCacheEntry[]) {
    const payload = serializePayload(entries);
    void idbPut(STORE_LOCAL_CACHE, payload, IDB_ENTRIES_KEY);
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        return true;
    } catch {
        // IndexedDB handles >5MB payloads even if localStorage quota is exceeded.
        return typeof indexedDB !== "undefined";
    }
}

function sourceUpdatedAt(toilet: ToiletPlace) {
    return Number.isFinite(toilet.audit.updatedAt) ? toilet.audit.updatedAt : 0;
}

export const useLocalToiletCacheStore = defineStore("local.toilet.cache", {
    state: () => ({
        entries: readCachedEntries(),
        storageError: "",
        storageBackend: (typeof indexedDB !== "undefined" ? "indexeddb" : "localStorage") as "indexeddb" | "localStorage",
        hydrated: false,
    }),
    getters: {
        toilets: (state) => state.entries.map((entry) => entry.toilet),
        count: (state) => state.entries.length,
        pendingReviewCount: (state) => state.entries.filter((entry) => !entry.toilet.audit.reviewed).length,
        conflictCount: (state) => state.entries.filter((entry) => Boolean(entry.sync.conflict)).length,
        metadataById: (state) => new Map(state.entries.map((entry) => [entry.toilet.id, entry.sync])),
    },
    actions: {
        async hydrateFromIndexedDb() {
            if (this.hydrated) return;
            this.hydrated = true;
            const stored = await idbGet<LocalToiletCachePayload>(STORE_LOCAL_CACHE, IDB_ENTRIES_KEY);
            if (stored && stored.format === CACHE_FORMAT && Array.isArray(stored.entries) && stored.entries.length > 0) {
                const normalized = stored.entries.map((entry) => ({
                    ...entry,
                    toilet: normalizeCachedToilet(entry.toilet),
                }));
                // Preserve any entries created in memory before hydration finished
                const merged = new Map<string, LocalToiletCacheEntry>();
                normalized.forEach((entry) => merged.set(entry.toilet.id, entry));
                this.entries.forEach((entry) => {
                    if (!merged.has(entry.toilet.id)) merged.set(entry.toilet.id, entry);
                });
                this.entries = [...merged.values()];
                this.storageBackend = "indexeddb";
                return;
            }
            if (this.entries.length > 0) {
                const migrated = await idbPut(STORE_LOCAL_CACHE, serializePayload(this.entries), IDB_ENTRIES_KEY);
                if (migrated) this.storageBackend = "indexeddb";
            }
        },
        commitEntries(entries: LocalToiletCacheEntry[]) {
            const previousEntries = this.entries;
            this.entries = entries;
            if (!writeCachedEntries(this.entries)) {
                this.entries = previousEntries;
                this.storageError = "浏览器缓存空间不足或不可用";
                return false;
            }
            this.storageError = "";
            return true;
        },
        addToilet(toilet: ToiletPlace, metadata: Partial<LocalToiletSyncMetadata> = {}) {
            const existing = this.entries.find((entry) => entry.toilet.id === toilet.id);
            const origin = existing?.sync.origin ?? metadata.origin ?? inferRecordOrigin(toilet);
            const nextEntry: LocalToiletCacheEntry = {
                toilet,
                sync: {
                    baseUpdatedAt: metadata.baseUpdatedAt ?? existing?.sync.baseUpdatedAt ?? null,
                    origin,
                    changeKind: metadata.changeKind ?? existing?.sync.changeKind ?? (origin === "localCreate" ? "none" : "modified"),
                    baseSnapshot: existing?.sync.baseSnapshot ?? metadata.baseSnapshot,
                },
            };
            return this.commitEntries([nextEntry, ...this.entries.filter((entry) => entry.toilet.id !== toilet.id)]);
        },
        saveEditedToilet(toilet: ToiletPlace, baseUpdatedAt: number | null, origin?: RecordOrigin, baseSnapshot?: ToiletPlace) {
            return this.addToilet(toilet, {baseUpdatedAt, origin, changeKind: "modified", baseSnapshot});
        },
        updateToilet(toilet: ToiletPlace) {
            const existing = this.entries.find((entry) => entry.toilet.id === toilet.id);
            if (!existing) return false;
            return this.addToilet(toilet, existing.sync);
        },
        removeToilet(id: string) {
            const nextEntries = this.entries.filter((entry) => entry.toilet.id !== id);
            if (nextEntries.length === this.entries.length) return false;
            return this.commitEntries(nextEntries);
        },
        hasToilet(id: string) {
            return this.entries.some((entry) => entry.toilet.id === id);
        },
        getMetadata(id: string) {
            return this.metadataById.get(id);
        },
        hasConflict(id: string) {
            return Boolean(this.getMetadata(id)?.conflict);
        },
        keepLocalConflict(id: string) {
            const entry = this.entries.find((item) => item.toilet.id === id);
            const conflict = entry?.sync.conflict;
            if (!entry || !conflict) return false;
            const nextEntries: LocalToiletCacheEntry[] = this.entries.map((item) => item.toilet.id === id ? {
                ...item,
                sync: {
                    baseUpdatedAt: conflict.sourceUpdatedAt,
                    origin: entry.sync.origin,
                    changeKind: "modified" as RecordChangeKind,
                },
            } : item);
            return this.commitEntries(nextEntries);
        },
        acceptSourceConflict(id: string) {
            const entry = this.entries.find((item) => item.toilet.id === id);
            const sourceRecord = entry?.sync.conflict?.sourceRecord;
            if (!sourceRecord) return null;
            if (!this.removeToilet(id)) return null;
            return sourceRecord;
        },
        mergeWithDataset(datasetToilets: ToiletPlace[]) {
            const sourceById = new Map(datasetToilets.map((toilet) => [toilet.id, toilet]));
            const entryById = new Map<string, LocalToiletCacheEntry>(
                this.entries.map((entry) => [entry.toilet.id, entry] as const),
            );
            const resolvedToilets: ToiletPlace[] = [];
            let nextEntries = this.entries;
            let entriesChanged = false;
            let newConflictCount = 0;

            for (const sourceToilet of datasetToilets) {
                const entry = entryById.get(sourceToilet.id);
                if (!entry) {
                    resolvedToilets.push(sourceToilet);
                    continue;
                }

                const updatedAt = sourceUpdatedAt(sourceToilet);
                const sourceIsNewer = entry.sync.baseUpdatedAt === null || updatedAt > entry.sync.baseUpdatedAt;
                if (!sourceIsNewer) {
                    resolvedToilets.push(entry.toilet);
                    continue;
                }

                if (entry.sync.changeKind === "none") {
                    const replacement: LocalToiletCacheEntry = {
                        toilet: sourceToilet,
                        sync: {
                            baseUpdatedAt: updatedAt,
                            origin: entry.sync.origin,
                            changeKind: "none",
                        },
                    };
                    nextEntries = nextEntries.map((item) => item.toilet.id === sourceToilet.id ? replacement : item);
                    entriesChanged = true;
                    resolvedToilets.push(sourceToilet);
                    continue;
                }

                const existingConflict = entry.sync.conflict;
                const conflict = existingConflict?.sourceUpdatedAt === updatedAt ? existingConflict : {
                    sourceUpdatedAt: updatedAt,
                    detectedAt: Date.now(),
                    sourceRecord: sourceToilet,
                };
                if (!existingConflict || existingConflict.sourceUpdatedAt !== updatedAt) newConflictCount += 1;
                nextEntries = nextEntries.map((item) => item.toilet.id === sourceToilet.id ? {
                    ...item,
                    sync: {...item.sync, conflict},
                } : item);
                entriesChanged = true;
                resolvedToilets.push(entry.toilet);
            }

            for (const entry of this.entries) {
                if (!sourceById.has(entry.toilet.id)) resolvedToilets.push(entry.toilet);
            }

            if (entriesChanged) this.commitEntries(nextEntries);
            return {toilets: resolvedToilets, newConflictCount};
        },
        clear() {
            this.entries = [];
            localStorage.removeItem(STORAGE_KEY);
            void idbDelete(STORE_LOCAL_CACHE, IDB_ENTRIES_KEY);
            this.storageError = "";
        },
    },
});
