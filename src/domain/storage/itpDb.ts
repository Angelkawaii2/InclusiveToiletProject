import type {ToiletPlace} from "@/domain/toilet/v6";

const DB_NAME = "itp.database.v1";
const DB_VERSION = 1;

export const STORE_LOCAL_CACHE = "localCache";
export const STORE_REGION_CACHE = "regionCache";

export interface CachedRegionRecord {
    id: string;
    name: string;
    updatedAt: number;
    sha256?: string;
    cachedAt: number;
    records: ToiletPlace[];
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function isIndexedDbAvailable(): boolean {
    return typeof indexedDB !== "undefined";
}

function openDatabase(): Promise<IDBDatabase | null> {
    if (!isIndexedDbAvailable()) return Promise.resolve(null);
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve) => {
        try {
            const request = indexedDB.open(DB_NAME, DB_VERSION);
            request.onupgradeneeded = () => {
                const db = request.result;
                if (!db.objectStoreNames.contains(STORE_LOCAL_CACHE)) {
                    db.createObjectStore(STORE_LOCAL_CACHE);
                }
                if (!db.objectStoreNames.contains(STORE_REGION_CACHE)) {
                    db.createObjectStore(STORE_REGION_CACHE, {keyPath: "id"});
                }
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => resolve(null);
            request.onblocked = () => resolve(null);
        } catch {
            resolve(null);
        }
    });

    return dbPromise;
}

export async function idbGet<T>(storeName: string, key: IDBValidKey): Promise<T | null> {
    const db = await openDatabase();
    if (!db) return null;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction(storeName, "readonly");
            const req = tx.objectStore(storeName).get(key);
            req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
            req.onerror = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
}

export async function idbPut<T>(storeName: string, value: T, key?: IDBValidKey): Promise<boolean> {
    const db = await openDatabase();
    if (!db) return false;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction(storeName, "readwrite");
            const store = tx.objectStore(storeName);
            const req = key !== undefined ? store.put(value, key) : store.put(value);
            req.onsuccess = () => resolve(true);
            req.onerror = () => resolve(false);
        } catch {
            resolve(false);
        }
    });
}

export async function idbDelete(storeName: string, key: IDBValidKey): Promise<boolean> {
    const db = await openDatabase();
    if (!db) return false;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction(storeName, "readwrite");
            const req = tx.objectStore(storeName).delete(key);
            req.onsuccess = () => resolve(true);
            req.onerror = () => resolve(false);
        } catch {
            resolve(false);
        }
    });
}

export async function idbGetAll<T>(storeName: string): Promise<T[]> {
    const db = await openDatabase();
    if (!db) return [];
    return new Promise((resolve) => {
        try {
            const tx = db.transaction(storeName, "readonly");
            const req = tx.objectStore(storeName).getAll();
            req.onsuccess = () => resolve((req.result as T[]) ?? []);
            req.onerror = () => resolve([]);
        } catch {
            resolve([]);
        }
    });
}

export async function idbClear(storeName: string): Promise<boolean> {
    const db = await openDatabase();
    if (!db) return false;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction(storeName, "readwrite");
            const req = tx.objectStore(storeName).clear();
            req.onsuccess = () => resolve(true);
            req.onerror = () => resolve(false);
        } catch {
            resolve(false);
        }
    });
}

export async function getCachedRegion(regionId: string): Promise<CachedRegionRecord | null> {
    return idbGet<CachedRegionRecord>(STORE_REGION_CACHE, regionId);
}

export async function putCachedRegion(record: CachedRegionRecord): Promise<boolean> {
    return idbPut(STORE_REGION_CACHE, record);
}

export async function listCachedRegions(): Promise<CachedRegionRecord[]> {
    return idbGetAll<CachedRegionRecord>(STORE_REGION_CACHE);
}

export async function deleteCachedRegion(regionId: string): Promise<boolean> {
    return idbDelete(STORE_REGION_CACHE, regionId);
}

export async function clearCachedRegions(): Promise<boolean> {
    return idbClear(STORE_REGION_CACHE);
}
