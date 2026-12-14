import {describe, expect, it} from "vitest";
import {parseToiletNaturalText} from "@/domain/toilet/v6/nlParser";

describe("parseToiletNaturalText", () => {
    it("extracts kinds, accessibility, lock info, hours, and facilities from Chinese sentence", () => {
        const parsed = parseToiletNaturalText("青岛万象城B1女厕，有无障碍，可停车，24小时，联系服务台拿钥匙，有母婴室");
        expect(parsed.name).toBe("青岛万象城B1");
        expect(parsed.kinds).toContain("female");
        expect(parsed.hasAccessibleToilet).toBe(true);
        expect(parsed.isLocked).toBe(true);
        expect(parsed.unlockMethod).toContain("服务台");
        expect(parsed.isAlwaysOpen).toBe(true);
        expect(parsed.facilities.parkingAllowed).toBe(true);
        expect(parsed.facilities.babyCare).toBe(true);
        expect(parsed.matchedSummary.length).toBeGreaterThanOrEqual(5);
    });

    it("handles negative statements and time ranges", () => {
        const parsed = parseToiletNaturalText("地铁站内男厕，无无障碍，不可停车，07:00-23:00，未上锁");
        expect(parsed.restriction).toBe("ticketedArea");
        expect(parsed.hasAccessibleToilet).toBe(false);
        expect(parsed.facilities.parkingAllowed).toBe(false);
        expect(parsed.isLocked).toBe(false);
        expect(parsed.isAlwaysOpen).toBe(false);
        expect(parsed.openingText).toBe("07:00-23:00");
    });

    it("returns empty summary for blank input", () => {
        const parsed = parseToiletNaturalText("   ");
        expect(parsed.matchedSummary).toEqual([]);
    });
});
