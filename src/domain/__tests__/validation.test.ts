import {describe, expect, it} from "vitest";
import {isV6ToiletPlace, normalizeImportedToilets, normalizeToiletKinds} from "@/domain/toilet/v6";

describe("v6 validation and legacy import", () => {
    it("normalizes legacy toilet kinds into v6 kinds", () => {
        expect(normalizeToiletKinds(["family", "accessible", "male"])).toEqual(["familyAccessible", "male"]);
        expect(normalizeToiletKinds([])).toEqual(["other"]);
    });

    it("validates a minimal v6 record and rejects invalid records", () => {
        const valid = {
            id: "v6-1",
            version: "v0.6.0.20260708",
            name: "测试公厕",
            isActive: true,
            location: {lat: 31.23, lon: 121.47, alt: null, accuracy: null, coordinateSystem: "wgs84"},
            kinds: ["male", "female"],
            access: {restriction: "public"},
            facilities: {},
            accessibility: {hasAccessibleToilet: true, isSeparateStall: null, isLocked: null},
            audit: {createdAt: 1000, updatedAt: 2000, reviewed: false},
        };
        expect(isV6ToiletPlace(valid)).toBe(true);
        expect(isV6ToiletPlace({...valid, location: {lat: "bad"}})).toBe(false);
    });

    it("converts legacy bathroom records during import", () => {
        const res = normalizeImportedToilets([
            {
                name: "老数据公厕",
                loc: {lat: 36.07, lon: 120.41},
                types: ["male", "accessible"],
                properties: {inPrivateArea: false},
            },
        ]);
        expect(res.errors).toEqual([]);
        expect(res.toilets).toHaveLength(1);
        expect(res.toilets[0].kinds).toEqual(["male", "familyAccessible"]);
        expect(res.toilets[0].audit.reviewed).toBe(false);
        expect(typeof res.toilets[0].audit.importedAt).toBe("number");
    });

    it("validates sourceUpdatedAt and importedAt timestamps on audit metadata", () => {
        const base = {
            id: "v6-2",
            version: "v0.6.0.20260708",
            name: "时效测试公厕",
            isActive: true,
            location: {lat: 31.23, lon: 121.47, alt: null, accuracy: null, coordinateSystem: "wgs84"},
            kinds: ["allGender"],
            access: {restriction: "public"},
            facilities: {},
            accessibility: {hasAccessibleToilet: true, isSeparateStall: true, isLocked: false},
            audit: {createdAt: 1000, updatedAt: 2000, sourceUpdatedAt: 1500, importedAt: 2500, reviewed: false},
        };
        expect(isV6ToiletPlace(base)).toBe(true);
        expect(isV6ToiletPlace({...base, audit: {...base.audit, importedAt: "bad"}})).toBe(false);
    });
});
