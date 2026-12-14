import {describe, expect, it} from "vitest";
import {createToiletSearchIndex} from "@/domain/toilet/v6/searchIndex";
import {matchesToiletKinds} from "@/composables/useToiletQuery";
import type {ToiletPlace} from "@/domain/toilet/v6";

const sample: ToiletPlace = {
    id: "t-1",
    version: "v0.6.0.20260708",
    name: "静安寺站卫生间",
    aliases: ["久光南门公厕"],
    isActive: true,
    location: {lat: 31.2235, lon: 121.4468, alt: null, accuracy: 10, coordinateSystem: "wgs84"},
    address: {country: "中国", province: "上海市", city: "上海市", description: "B1 客服中心旁"},
    kinds: ["allGender", "familyAccessible"],
    access: {restriction: "ticketedArea", notes: "进闸机后右转"},
    facilities: {babyCare: true, parkingAllowed: false, emergencyButton: true},
    accessibility: {
        hasAccessibleToilet: true,
        isSeparateStall: true,
        isLocked: false,
        notes: "轮椅坡道平缓",
    },
    openingHours: {isAlwaysOpen: true, text: "24 小时开放"},
    audit: {createdAt: 1, updatedAt: 1, reviewed: true},
};

describe("createToiletSearchIndex", () => {
    it("matches Chinese kind labels, aliases, facilities, notes, and multi-term AND queries", () => {
        const index = createToiletSearchIndex([sample]);
        expect(index.matches("t-1", "无性别")).toBe(true);
        expect(index.matches("t-1", "久光南门")).toBe(true);
        expect(index.matches("t-1", "母婴室 票区内")).toBe(true);
        expect(index.matches("t-1", "静安寺 轮椅坡道 24小时")).toBe(true);
        expect(index.matches("t-1", "允许停车")).toBe(false);
        expect(index.matches("t-1", "静安寺 不存在的词")).toBe(false);
    });
});

describe("matchesToiletKinds", () => {
    it("matches allGender toilets whenever filtering for male or female", () => {
        expect(matchesToiletKinds(["allGender", "familyAccessible"], ["male"])).toBe(true);
        expect(matchesToiletKinds(["allGender", "familyAccessible"], ["female"])).toBe(true);
        expect(matchesToiletKinds(["allGender"], ["allGender"])).toBe(true);
        expect(matchesToiletKinds(["male"], ["female"])).toBe(false);
        expect(matchesToiletKinds(["female"], ["male"])).toBe(false);
    });
});
