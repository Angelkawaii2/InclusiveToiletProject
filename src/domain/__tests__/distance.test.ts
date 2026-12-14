import {describe, expect, it} from "vitest";
import {
    bboxesIntersect,
    distanceInMeters,
    findNearbyToilets,
    formatDistanceMeters,
    isPointInBBox,
} from "@/domain/geo/distance";
import type {ToiletPlace} from "@/domain/toilet/v6";

function makeToilet(id: string, lat: number, lon: number): ToiletPlace {
    return {
        id,
        version: "v0.6.0.20260708",
        name: `Test ${id}`,
        isActive: true,
        location: {lat, lon, alt: null, accuracy: null, coordinateSystem: "wgs84"},
        kinds: ["male", "female"],
        access: {restriction: "public"},
        facilities: {},
        accessibility: {hasAccessibleToilet: null, isSeparateStall: null, isLocked: null},
        audit: {createdAt: 1, updatedAt: 1, reviewed: true},
    };
}

describe("geo distance utilities", () => {
    it("computes Haversine distance accurately", () => {
        const d = distanceInMeters({lat: 31.2304, lon: 121.4737}, {lat: 31.2314, lon: 121.4737});
        expect(d).toBeGreaterThan(105);
        expect(d).toBeLessThan(118);
    });

    it("formats meters and kilometers", () => {
        expect(formatDistanceMeters(85.4)).toBe("85 m");
        expect(formatDistanceMeters(1520)).toBe("1.5 km");
        expect(formatDistanceMeters(null)).toBe("");
    });

    it("checks bbox containment and intersection", () => {
        const bbox: [number, number, number, number] = [121.0, 30.8, 122.0, 31.4];
        expect(isPointInBBox({lat: 31.2, lon: 121.5}, bbox)).toBe(true);
        expect(isPointInBBox({lat: 22.5, lon: 114.0}, bbox)).toBe(false);
        expect(bboxesIntersect(bbox, [121.5, 31.0, 122.5, 31.6])).toBe(true);
        expect(bboxesIntersect(bbox, [113.0, 22.0, 115.0, 23.0])).toBe(false);
    });

    it("finds nearby toilets within radius and excludes self", () => {
        const toilets = [
            makeToilet("self", 31.2304, 121.4737),
            makeToilet("near", 31.2307, 121.4737), // ~33m
            makeToilet("far", 31.2400, 121.4737),  // ~1km
        ];
        const matches = findNearbyToilets({lat: 31.2304, lon: 121.4737}, toilets, 100, "self");
        expect(matches.map((m) => m.toilet.id)).toEqual(["near"]);
    });
});
