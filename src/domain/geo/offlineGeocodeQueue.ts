import {reverseGeocode, type ReverseGeocodeResult} from "@/domain/geo/reverseGeocode";
import {
    enqueuePendingGeocode,
    listPendingGeocodes,
    removePendingGeocode,
} from "@/domain/storage/itpDb";

let isDraining = false;

export async function queueOfflineGeocode(toiletId: string, lat: number, lon: number): Promise<void> {
    await enqueuePendingGeocode({toiletId, lat, lon, createdAt: Date.now()});
}

export async function drainOfflineGeocodeQueue(
    onResolved: (toiletId: string, address: ReverseGeocodeResult) => void
): Promise<number> {
    if (isDraining || (typeof navigator !== "undefined" && !navigator.onLine)) return 0;
    isDraining = true;
    let resolvedCount = 0;
    try {
        const tasks = await listPendingGeocodes();
        for (const task of tasks) {
            if (typeof navigator !== "undefined" && !navigator.onLine) break;
            try {
                const address = await reverseGeocode(task.lat, task.lon);
                if (address) {
                    onResolved(task.toiletId, address);
                    await removePendingGeocode(task.toiletId);
                    resolvedCount += 1;
                }
            } catch {
                // Keep in queue for next online retry
            }
            // Polite delay for Nominatim rate limit
            await new Promise((r) => setTimeout(r, 1100));
        }
    } finally {
        isDraining = false;
    }
    return resolvedCount;
}
