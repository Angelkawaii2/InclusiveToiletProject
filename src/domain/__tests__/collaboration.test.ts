import {describe, expect, it} from "vitest";
import {
    analyzeImportPayload,
    applyFieldMerge,
    buildDeltaBundle,
    computeRecordDiffs,
    DELTA_BUNDLE_FORMAT,
    generateContributionMarkdown,
    type ToiletPlace,
} from "@/domain/toilet/v6";

function makeRecord(overrides: Partial<ToiletPlace> = {}): ToiletPlace {
    return {
        id: "t-1",
        version: "v0.6.0.20260708",
        name: "示例公厕",
        isActive: true,
        location: {lat: 31.2304, lon: 121.4737, alt: null, accuracy: 20, coordinateSystem: "wgs84"},
        address: {country: "中国", province: "上海市", city: "上海市", description: "人民广场"},
        kinds: ["male", "female"],
        access: {restriction: "public"},
        facilities: {parkingAllowed: null},
        accessibility: {hasAccessibleToilet: null, isSeparateStall: null, isLocked: null},
        audit: {createdAt: 1000, updatedAt: 1000, reviewed: false},
        ...overrides,
    };
}

describe("Delta bundle and collaboration merge", () => {
    it("computes field diffs and classifies delta operations accurately", () => {
        const base = makeRecord();
        const verifiedOnly = makeRecord({audit: {createdAt: 1000, updatedAt: 2000, reviewed: true}});
        const deprecated = makeRecord({id: "t-2", isActive: false, audit: {createdAt: 1000, updatedAt: 3000, reviewed: true}});
        const created = makeRecord({id: "local-1", name: "新增公厕"});

        const bundle = buildDeltaBundle([
            {toilet: verifiedOnly, origin: "bundled", baseUpdatedAt: 1000, baseSnapshot: base},
            {toilet: deprecated, origin: "bundled", baseUpdatedAt: 1000, baseSnapshot: makeRecord({id: "t-2"})},
            {toilet: created, origin: "localCreate", baseUpdatedAt: null},
        ], {name: "tester"});

        expect(bundle.format).toBe(DELTA_BUNDLE_FORMAT);
        expect(bundle.summary.verified).toBe(1);
        expect(bundle.summary.deprecated).toBe(1);
        expect(bundle.summary.created).toBe(1);
        expect(computeRecordDiffs(base, verifiedOnly).map((d) => d.field)).toEqual(["audit.reviewed"]);
        expect(generateContributionMarkdown(bundle)).toContain("tester");
    });

    it("performs dry-run import preview with 50m duplicate warning and field-level merge", () => {
        const existing = makeRecord({
            id: "t-1",
            name: "原名公厕",
            accessibility: {hasAccessibleToilet: false, isSeparateStall: null, isLocked: null},
            audit: {createdAt: 1000, updatedAt: 5000, reviewed: true},
        });
        const incomingConflict = makeRecord({
            id: "t-1",
            name: "新名公厕",
            accessibility: {hasAccessibleToilet: true, isSeparateStall: null, isLocked: null},
            audit: {createdAt: 1000, updatedAt: 3000, reviewed: true},
        });
        const incomingNearby = makeRecord({
            id: "local-near",
            name: "旁边新建公厕",
            location: {lat: 31.2305, lon: 121.4737, alt: null, accuracy: 20, coordinateSystem: "wgs84"},
        });

        const report = analyzeImportPayload([incomingConflict, incomingNearby], [existing]);
        expect(report.stats.conflicts).toBe(1);
        expect(report.stats.creates).toBe(1);
        expect(report.stats.nearbyWarnings).toBe(1);

        const conflictItem = report.items.find((i) => i.id === "t-1")!;
        // Keep existing name, accept incoming accessibility
        const merged = applyFieldMerge(conflictItem.existing, conflictItem.incoming, {
            name: "existing",
            "accessibility.hasAccessibleToilet": "incoming",
        });
        expect(merged.name).toBe("原名公厕");
        expect(merged.accessibility.hasAccessibleToilet).toBe(true);
    });
});
