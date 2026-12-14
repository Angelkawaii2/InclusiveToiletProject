import {reactive} from "vue";
import {
    FACILITY_KEYS,
    parseToiletNaturalText,
    type AccessRestriction,
    type CapturePreset,
    type FacilityKey,
    type MediaAsset,
    type ToiletKind,
    type ToiletPlace,
} from "@/domain/toilet/v6";
import {DATA_VERSION} from "@/constants/projectVersions";

const CAPTURE_DEFAULTS_KEY = "itp.capture.defaults.v1";

interface CaptureDefaults {
    country: string;
    province: string;
    city: string;
    kinds: ToiletKind[];
    restriction: AccessRestriction;
}

function loadCaptureDefaults(): CaptureDefaults {
    const fallback: CaptureDefaults = {
        country: "中国",
        province: "",
        city: "",
        kinds: ["male", "female"],
        restriction: "public",
    };
    try {
        const raw = localStorage.getItem(CAPTURE_DEFAULTS_KEY);
        if (!raw) return fallback;
        const parsed = JSON.parse(raw) as Partial<CaptureDefaults>;
        return {
            country: typeof parsed.country === "string" ? parsed.country : fallback.country,
            province: typeof parsed.province === "string" ? parsed.province : fallback.province,
            city: typeof parsed.city === "string" ? parsed.city : fallback.city,
            kinds: Array.isArray(parsed.kinds) && parsed.kinds.length > 0 ? parsed.kinds : fallback.kinds,
            restriction: parsed.restriction || fallback.restriction,
        };
    } catch {
        return fallback;
    }
}

function saveCaptureDefaults(defaults: CaptureDefaults) {
    try {
        localStorage.setItem(CAPTURE_DEFAULTS_KEY, JSON.stringify(defaults));
    } catch {
        // ignore storage quota errors for preference persistence
    }
}

function createEmptyFacilities(): Record<FacilityKey, boolean | null> {
    return Object.fromEntries(FACILITY_KEYS.map((key) => [key, null])) as Record<FacilityKey, boolean | null>;
}

export interface ToiletDraft {
    name: string;
    aliasesText: string;
    isActive: boolean;
    reviewed: boolean;
    lat: number;
    lon: number;
    accuracy: number | null;
    country: string;
    province: string;
    city: string;
    description: string;
    kinds: ToiletKind[];
    restriction: AccessRestriction;
    accessNotes: string;
    facilities: Record<FacilityKey, boolean | null>;
    hasAccessibleToilet: boolean | null;
    isSeparateStall: boolean | null;
    isLocked: boolean | null;
    unlockMethod: string;
    accessibilityNotes: string;
    isAlwaysOpen: boolean | null;
    openingText: string;
    newObservationText: string;
    media: MediaAsset[];
}

export function useToiletDraft() {
    const defaults = loadCaptureDefaults();
    const draft = reactive<ToiletDraft>({
        name: "",
        aliasesText: "",
        isActive: true,
        reviewed: true,
        lat: 31.2304,
        lon: 121.4737,
        accuracy: null,
        country: defaults.country,
        province: defaults.province,
        city: defaults.city,
        description: "",
        kinds: [...defaults.kinds],
        restriction: defaults.restriction,
        accessNotes: "",
        facilities: createEmptyFacilities(),
        hasAccessibleToilet: null,
        isSeparateStall: null,
        isLocked: null,
        unlockMethod: "",
        accessibilityNotes: "",
        isAlwaysOpen: null,
        openingText: "",
        newObservationText: "",
        media: [],
    });

    function resetForCreate() {
        const latestDefaults = loadCaptureDefaults();
        draft.name = "";
        draft.aliasesText = "";
        draft.isActive = true;
        draft.reviewed = true;
        draft.lat = 31.2304;
        draft.lon = 121.4737;
        draft.accuracy = null;
        draft.country = latestDefaults.country;
        draft.province = latestDefaults.province;
        draft.city = latestDefaults.city;
        draft.description = "";
        draft.kinds = [...latestDefaults.kinds];
        draft.restriction = latestDefaults.restriction;
        draft.accessNotes = "";
        draft.facilities = createEmptyFacilities();
        draft.hasAccessibleToilet = null;
        draft.isSeparateStall = null;
        draft.isLocked = null;
        draft.unlockMethod = "";
        draft.accessibilityNotes = "";
        draft.isAlwaysOpen = null;
        draft.openingText = "";
        draft.newObservationText = "";
        draft.media = [];
    }

    function loadFromToilet(item: ToiletPlace, autoReviewOnEdit = false) {
        draft.name = item.name;
        draft.aliasesText = (item.aliases || []).join("，");
        draft.isActive = item.isActive;
        draft.reviewed = autoReviewOnEdit || item.audit.reviewed;
        draft.lat = item.location.lat;
        draft.lon = item.location.lon;
        draft.accuracy = item.location.accuracy ?? null;
        draft.country = item.address?.country || "";
        draft.province = item.address?.province || "";
        draft.city = item.address?.city || "";
        draft.description = item.address?.description || "";
        draft.kinds = [...item.kinds];
        draft.restriction = item.access.restriction;
        draft.accessNotes = item.access.notes || "";
        const nextFacilities = createEmptyFacilities();
        for (const key of FACILITY_KEYS) {
            const val = item.facilities?.[key];
            nextFacilities[key] = typeof val === "boolean" ? val : null;
        }
        draft.facilities = nextFacilities;
        draft.hasAccessibleToilet = item.accessibility.hasAccessibleToilet ?? null;
        draft.isSeparateStall = item.accessibility.isSeparateStall ?? null;
        draft.isLocked = item.accessibility.isLocked ?? null;
        draft.unlockMethod = item.accessibility.unlockMethod || "";
        draft.accessibilityNotes = item.accessibility.notes || "";
        draft.isAlwaysOpen = item.openingHours?.isAlwaysOpen ?? null;
        draft.openingText = item.openingHours?.text || "";
        draft.newObservationText = "";
        draft.media = (item.media || []).map((m) => ({...m}));
    }

    function rememberCaptureDefaults() {
        saveCaptureDefaults({
            country: draft.country.trim() || "中国",
            province: draft.province.trim(),
            city: draft.city.trim(),
            kinds: draft.kinds.length > 0 ? [...draft.kinds] : ["male", "female"],
            restriction: draft.restriction,
        });
    }

    function applyPreset(preset: CapturePreset) {
        draft.kinds = [...preset.patch.kinds];
        draft.restriction = preset.patch.restriction;
        draft.hasAccessibleToilet = preset.patch.hasAccessibleToilet;
        draft.isSeparateStall = preset.patch.isSeparateStall;
        draft.isAlwaysOpen = preset.patch.isAlwaysOpen;
        for (const [key, value] of Object.entries(preset.patch.facilities)) {
            if (value !== undefined) {
                draft.facilities[key as FacilityKey] = value;
            }
        }
    }

    function applyNaturalText(input: string): string[] {
        const parsed = parseToiletNaturalText(input);
        if (parsed.name && !draft.name.trim()) draft.name = parsed.name;
        if (parsed.description && !draft.description.trim()) draft.description = parsed.description;
        if (parsed.kinds && parsed.kinds.length > 0) draft.kinds = [...parsed.kinds];
        if (parsed.restriction) draft.restriction = parsed.restriction;
        if (parsed.hasAccessibleToilet !== undefined) draft.hasAccessibleToilet = parsed.hasAccessibleToilet;
        if (parsed.isSeparateStall !== undefined) draft.isSeparateStall = parsed.isSeparateStall;
        if (parsed.isLocked !== undefined) draft.isLocked = parsed.isLocked;
        if (parsed.unlockMethod) draft.unlockMethod = parsed.unlockMethod;
        if (parsed.isAlwaysOpen !== undefined) draft.isAlwaysOpen = parsed.isAlwaysOpen;
        if (parsed.openingText) draft.openingText = parsed.openingText;
        for (const [key, value] of Object.entries(parsed.facilities)) {
            if (typeof value === "boolean") {
                draft.facilities[key as FacilityKey] = value;
            }
        }
        return parsed.matchedSummary;
    }

    function cycleFacility(key: FacilityKey) {
        const current = draft.facilities[key];
        if (current === null) draft.facilities[key] = true;
        else if (current === true) draft.facilities[key] = false;
        else draft.facilities[key] = null;
    }

    function parseAliases(): string[] | undefined {
        const list = draft.aliasesText
            .split(/[,，、;\n]+/)
            .map((item) => item.trim())
            .filter(Boolean);
        return list.length > 0 ? [...new Set(list)] : undefined;
    }

    function buildFacilitiesObject(): Partial<Record<FacilityKey, boolean | null>> {
        const result: Partial<Record<FacilityKey, boolean | null>> = {};
        for (const key of FACILITY_KEYS) {
            if (draft.facilities[key] !== null) {
                result[key] = draft.facilities[key];
            }
        }
        if (!("parkingAllowed" in result)) {
            result.parkingAllowed = null;
        }
        return result;
    }

    function toNewRecord(options: { reviewed?: boolean; source?: string } = {}): ToiletPlace {
        const now = Date.now();
        const id = `local-${now}-${Math.random().toString(36).slice(2, 8)}`;
        const aliases = parseAliases();
        const obsText = draft.newObservationText.trim();
        const fallbackName = [draft.city, draft.description].filter(Boolean).join(" ") || "未命名卫生间";
        return {
            id,
            version: DATA_VERSION,
            name: draft.name.trim() || fallbackName,
            ...(aliases ? {aliases} : {}),
            isActive: draft.isActive,
            location: {
                lat: Number(draft.lat),
                lon: Number(draft.lon),
                alt: null,
                accuracy: draft.accuracy,
                coordinateSystem: "wgs84",
            },
            address: {
                country: draft.country.trim() || undefined,
                province: draft.province.trim() || undefined,
                city: draft.city.trim() || undefined,
                description: draft.description.trim() || undefined,
            },
            kinds: draft.kinds.length > 0 ? [...draft.kinds] : ["other"],
            access: {
                restriction: draft.restriction,
                notes: draft.accessNotes.trim() || undefined,
            },
            facilities: buildFacilitiesObject(),
            accessibility: {
                hasAccessibleToilet: draft.hasAccessibleToilet,
                isSeparateStall: draft.isSeparateStall,
                isLocked: draft.isLocked,
                unlockMethod: draft.unlockMethod.trim() || undefined,
                notes: draft.accessibilityNotes.trim() || undefined,
            },
            openingHours: {
                isAlwaysOpen: draft.isAlwaysOpen,
                text: draft.openingText.trim() || undefined,
            },
            media: draft.media.map((m) => ({...m})),
            observations: obsText
                ? [{id: `${id}-obs-${now}`, text: obsText, rating: null, createdAt: now}]
                : [],
            externalIds: {},
            audit: {
                createdAt: now,
                updatedAt: now,
                reviewed: options.reviewed ?? true,
                source: options.source || "local-create-form",
            },
        };
    }

    function applyToRecord(base: ToiletPlace, options: { forceReviewed?: boolean; autoReviewOnEdit?: boolean } = {}): ToiletPlace {
        const now = Date.now();
        const updated = structuredClone(base);
        const aliases = parseAliases();
        updated.name = draft.name.trim() || "未命名卫生间";
        updated.aliases = aliases;
        updated.isActive = draft.isActive;
        updated.location.lat = Number(draft.lat);
        updated.location.lon = Number(draft.lon);
        updated.address = {
            ...(updated.address || {}),
            country: draft.country.trim() || undefined,
            province: draft.province.trim() || undefined,
            city: draft.city.trim() || undefined,
            description: draft.description.trim() || undefined,
        };
        updated.kinds = draft.kinds.length > 0 ? [...draft.kinds] : ["other"];
        updated.access = {
            ...updated.access,
            restriction: draft.restriction,
            notes: draft.accessNotes.trim() || undefined,
        };
        updated.facilities = {
            ...updated.facilities,
            ...buildFacilitiesObject(),
        };
        updated.accessibility = {
            ...updated.accessibility,
            hasAccessibleToilet: draft.hasAccessibleToilet,
            isSeparateStall: draft.isSeparateStall,
            isLocked: draft.isLocked,
            unlockMethod: draft.unlockMethod.trim() || undefined,
            notes: draft.accessibilityNotes.trim() || undefined,
        };
        updated.openingHours = {
            ...(updated.openingHours || {isAlwaysOpen: null}),
            isAlwaysOpen: draft.isAlwaysOpen,
            text: draft.openingText.trim() || undefined,
        };
        updated.media = draft.media.map((m) => ({...m}));
        const obsText = draft.newObservationText.trim();
        if (obsText) {
            updated.observations = [
                ...(updated.observations || []),
                {id: `${updated.id}-obs-${now}`, text: obsText, rating: null, createdAt: now},
            ];
        }
        updated.audit.updatedAt = now;
        updated.audit.reviewed = options.forceReviewed
            ? true
            : Boolean(options.autoReviewOnEdit || draft.reviewed);
        return updated;
    }

    return {
        draft,
        resetForCreate,
        loadFromToilet,
        rememberCaptureDefaults,
        applyPreset,
        applyNaturalText,
        cycleFacility,
        toNewRecord,
        applyToRecord,
    };
}
