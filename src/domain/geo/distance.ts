import type {ToiletPlace} from "@/domain/toilet/v6";

export interface LatLon {
    lat: number;
    lon: number;
}

export type BBox = [minLon: number, minLat: number, maxLon: number, maxLat: number];

const EARTH_RADIUS_METERS = 6371000;

export function isValidLatLon(point: Partial<LatLon> | null | undefined): point is LatLon {
    return Boolean(
        point
        && typeof point.lat === "number"
        && typeof point.lon === "number"
        && Number.isFinite(point.lat)
        && Number.isFinite(point.lon)
        && Math.abs(point.lat) <= 90
        && Math.abs(point.lon) <= 180
    );
}

export function distanceInMeters(a: LatLon, b: LatLon): number {
    const toRad = (value: number) => (value * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLon = toRad(b.lon - a.lon);
    const lat1 = toRad(a.lat);
    const lat2 = toRad(b.lat);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function formatDistanceMeters(meters: number | null | undefined): string {
    if (meters === null || meters === undefined || !Number.isFinite(meters)) return "";
    return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

export function isPointInBBox(point: LatLon, bbox: BBox, paddingDeg = 0): boolean {
    const [minLon, minLat, maxLon, maxLat] = bbox;
    return point.lon >= minLon - paddingDeg
        && point.lon <= maxLon + paddingDeg
        && point.lat >= minLat - paddingDeg
        && point.lat <= maxLat + paddingDeg;
}

export function bboxesIntersect(a: BBox, b: BBox): boolean {
    return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

export interface NearbyToiletMatch {
    toilet: ToiletPlace;
    distanceMeters: number;
}

export function findNearbyToilets(
    point: LatLon,
    toilets: ToiletPlace[],
    radiusMeters = 100,
    excludeId?: string,
    limit = 5
): NearbyToiletMatch[] {
    if (!isValidLatLon(point)) return [];
    // Coarse bounding box pre-filter (~1 deg lat ≈ 111 km)
    const latDelta = radiusMeters / 111_000 + 0.0005;
    const cosLat = Math.max(0.1, Math.cos((point.lat * Math.PI) / 180));
    const lonDelta = radiusMeters / (111_000 * cosLat) + 0.0005;
    const matches: NearbyToiletMatch[] = [];

    for (const toilet of toilets) {
        if (excludeId && toilet.id === excludeId) continue;
        const loc = toilet.location;
        if (!isValidLatLon(loc)) continue;
        if (Math.abs(loc.lat - point.lat) > latDelta || Math.abs(loc.lon - point.lon) > lonDelta) continue;
        const dist = distanceInMeters(point, loc);
        if (dist <= radiusMeters) {
            matches.push({toilet, distanceMeters: dist});
        }
    }

    matches.sort((a, b) => a.distanceMeters - b.distanceMeters);
    return matches.slice(0, limit);
}
