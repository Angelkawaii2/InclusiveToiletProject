import type {AccessRestriction, FacilityKey, ToiletKind} from "./types";

export const TOILET_KIND_VALUES: ToiletKind[] = [
    "allGender",
    "male",
    "female",
    "familyAccessible",
    "other",
];

export const ACCESS_RESTRICTION_VALUES: AccessRestriction[] = [
    "public",
    "customersOnly",
    "ticketedArea",
    "private",
    "unknown",
];

export const TOILET_KIND_OPTIONS: Array<{ label: string; value: ToiletKind }> = [
    {label: "无性别/单间", value: "allGender"},
    {label: "男厕", value: "male"},
    {label: "女厕", value: "female"},
    {label: "家庭/无障碍", value: "familyAccessible"},
    {label: "其他", value: "other"},
];

export const ACCESS_RESTRICTION_OPTIONS: Array<{ label: string; value: AccessRestriction }> = [
    {label: "公共开放", value: "public"},
    {label: "仅顾客", value: "customersOnly"},
    {label: "票区内", value: "ticketedArea"},
    {label: "私人区域", value: "private"},
    {label: "未知", value: "unknown"},
];

export interface FacilityOption {
    key: FacilityKey;
    label: string;
    shortLabel: string;
    group: "care" | "basic";
}

export const FACILITY_OPTIONS: FacilityOption[] = [
    {key: "parkingAllowed", label: "允许停车", shortLabel: "可停车", group: "basic"},
    {key: "babyCare", label: "母婴室", shortLabel: "母婴室", group: "care"},
    {key: "changingTable", label: "婴儿换尿布台", shortLabel: "换尿布台", group: "care"},
    {key: "adultChangingTable", label: "成人护理床", shortLabel: "成人护理床", group: "care"},
    {key: "emergencyButton", label: "紧急呼叫按钮", shortLabel: "紧急按钮", group: "care"},
    {key: "menstrualProducts", label: "生理期用品", shortLabel: "卫生用品", group: "care"},
    {key: "sink", label: "洗手池", shortLabel: "洗手池", group: "basic"},
    {key: "mirror", label: "镜子", shortLabel: "镜子", group: "basic"},
    {key: "dryer", label: "烘手器", shortLabel: "烘手器", group: "basic"},
    {key: "hook", label: "挂钩", shortLabel: "挂钩", group: "basic"},
    {key: "shower", label: "淋浴设施", shortLabel: "淋浴", group: "basic"},
];

export const FACILITY_KEYS: FacilityKey[] = FACILITY_OPTIONS.map((item) => item.key);

export const FACILITY_LABEL_MAP = new Map<FacilityKey, string>(
    FACILITY_OPTIONS.map((item) => [item.key, item.label])
);

export const TOILET_KIND_LABEL_MAP = new Map<ToiletKind, string>(
    TOILET_KIND_OPTIONS.map((item) => [item.value, item.label])
);

export const ACCESS_RESTRICTION_LABEL_MAP = new Map<AccessRestriction, string>(
    ACCESS_RESTRICTION_OPTIONS.map((item) => [item.value, item.label])
);

export interface CapturePreset {
    id: string;
    label: string;
    description: string;
    patch: {
        kinds: ToiletKind[];
        restriction: AccessRestriction;
        hasAccessibleToilet: boolean | null;
        isSeparateStall: boolean | null;
        isAlwaysOpen: boolean | null;
        facilities: Partial<Record<FacilityKey, boolean | null>>;
    };
}

export const CAPTURE_PRESETS: CapturePreset[] = [
    {
        id: "mall",
        label: "商场标准",
        description: "男女厕 + 无障碍，公共开放，配洗手池/镜子/烘手器",
        patch: {
            kinds: ["male", "female", "familyAccessible"],
            restriction: "public",
            hasAccessibleToilet: true,
            isSeparateStall: null,
            isAlwaysOpen: false,
            facilities: {sink: true, mirror: true, dryer: true, hook: true},
        },
    },
    {
        id: "subway",
        label: "地铁站",
        description: "男女厕 + 无障碍，票区内，配紧急按钮",
        patch: {
            kinds: ["male", "female", "familyAccessible"],
            restriction: "ticketedArea",
            hasAccessibleToilet: true,
            isSeparateStall: null,
            isAlwaysOpen: false,
            facilities: {sink: true, emergencyButton: true},
        },
    },
    {
        id: "park",
        label: "街头/公园公厕",
        description: "男女厕，公共开放，24 小时",
        patch: {
            kinds: ["male", "female"],
            restriction: "public",
            hasAccessibleToilet: null,
            isSeparateStall: null,
            isAlwaysOpen: true,
            facilities: {sink: true, parkingAllowed: true},
        },
    },
    {
        id: "allGender",
        label: "无性别/无障碍单间",
        description: "独立无性别或无障碍单间，公共开放",
        patch: {
            kinds: ["allGender", "familyAccessible"],
            restriction: "public",
            hasAccessibleToilet: true,
            isSeparateStall: true,
            isAlwaysOpen: null,
            facilities: {sink: true, emergencyButton: true},
        },
    },
];
