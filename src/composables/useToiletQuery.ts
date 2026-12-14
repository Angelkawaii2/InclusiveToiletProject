import {computed, onBeforeUnmount, ref, watch, type Ref} from "vue";
import {
    createToiletSearchIndex,
    type AccessRestriction,
    type FacilityKey,
    type ToiletKind,
    type ToiletPlace,
} from "@/domain/toilet/v6";
import {distanceInMeters, isPointInBBox, type BBox, type LatLon} from "@/domain/geo/distance";
import type {RecordChangeKind, RecordOrigin} from "@/domain/toilet/recordState";
import {useToiletDatasetStore} from "@/stores/toiletDatasetStore";
import {useLocalToiletCacheStore} from "@/stores/localToiletCacheStore";

export type TriStateFilter = "all" | "yes" | "no" | "unknown";
export type SortMode = "distance" | "updated" | "reviewed";

function matchesTriState(value: boolean | null | undefined, filter: TriStateFilter): boolean {
    if (filter === "all") return true;
    if (filter === "unknown") return value === null || value === undefined;
    return filter === "yes" ? value === true : value === false;
}

export function matchesToiletKinds(itemKinds: ToiletKind[], selectedKinds: ToiletKind[]): boolean {
    if (selectedKinds.length === 0) return true;
    return selectedKinds.some((kind) => {
        if (itemKinds.includes(kind)) return true;
        if ((kind === "male" || kind === "female") && itemKinds.includes("allGender")) return true;
        return false;
    });
}

export function useToiletQuery(userLocation: Ref<LatLon | null>) {
    const dataset = useToiletDatasetStore();
    const localCache = useLocalToiletCacheStore();

    const keyword = ref("");
    const debouncedKeyword = ref("");
    const selectedKinds = ref<ToiletKind[]>([]);
    const selectedRestrictions = ref<AccessRestriction[]>([]);
    const requiredFacilities = ref<FacilityKey[]>([]);
    const activeFilter = ref<"all" | "active" | "inactive">("active");
    const accessibleFilter = ref<TriStateFilter>("all");
    const separateStallFilter = ref<TriStateFilter>("all");
    const lockedFilter = ref<TriStateFilter>("all");
    const alwaysOpenFilter = ref<TriStateFilter>("all");
    const reviewedFilter = ref<"all" | "yes" | "no">("all");
    const originFilter = ref<"all" | RecordOrigin>("all");
    const changeFilter = ref<"all" | RecordChangeKind>("all");
    const radiusMeters = ref<number>(0);
    const onlyInViewport = ref(false);
    const viewportBBox = ref<BBox | null>(null);
    const sortBy = ref<SortMode>("distance");

    let searchTimer: number | null = null;
    watch(keyword, (value) => {
        if (searchTimer !== null) window.clearTimeout(searchTimer);
        searchTimer = window.setTimeout(() => {
            debouncedKeyword.value = value;
            searchTimer = null;
        }, 150);
    });

    onBeforeUnmount(() => {
        if (searchTimer !== null) window.clearTimeout(searchTimer);
    });

    const searchIndex = computed(() => createToiletSearchIndex(dataset.toilets));

    const distanceById = computed(() => {
        const distances = new Map<string, number>();
        if (!userLocation.value) return distances;
        for (const item of dataset.toilets) {
            if (Number.isFinite(item.location?.lat) && Number.isFinite(item.location?.lon)) {
                distances.set(item.id, distanceInMeters(userLocation.value, item.location));
            }
        }
        return distances;
    });

    const activeFilterCount = computed(() => {
        let count = 0;
        if (debouncedKeyword.value.trim()) count += 1;
        if (selectedKinds.value.length > 0) count += 1;
        if (selectedRestrictions.value.length > 0) count += 1;
        if (requiredFacilities.value.length > 0) count += 1;
        if (activeFilter.value !== "active") count += 1;
        if (accessibleFilter.value !== "all") count += 1;
        if (separateStallFilter.value !== "all") count += 1;
        if (lockedFilter.value !== "all") count += 1;
        if (alwaysOpenFilter.value !== "all") count += 1;
        if (reviewedFilter.value !== "all") count += 1;
        if (originFilter.value !== "all") count += 1;
        if (changeFilter.value !== "all") count += 1;
        if (radiusMeters.value > 0) count += 1;
        if (onlyInViewport.value) count += 1;
        return count;
    });

    function resetFilters() {
        keyword.value = "";
        debouncedKeyword.value = "";
        selectedKinds.value = [];
        selectedRestrictions.value = [];
        requiredFacilities.value = [];
        activeFilter.value = "active";
        accessibleFilter.value = "all";
        separateStallFilter.value = "all";
        lockedFilter.value = "all";
        alwaysOpenFilter.value = "all";
        reviewedFilter.value = "all";
        originFilter.value = "all";
        changeFilter.value = "all";
        radiusMeters.value = 0;
        onlyInViewport.value = false;
    }

    function toggleKind(kind: ToiletKind) {
        if (selectedKinds.value.includes(kind)) {
            selectedKinds.value = selectedKinds.value.filter((item) => item !== kind);
        } else {
            selectedKinds.value = [...selectedKinds.value, kind];
        }
    }

    function toggleFacility(key: FacilityKey) {
        if (requiredFacilities.value.includes(key)) {
            requiredFacilities.value = requiredFacilities.value.filter((item) => item !== key);
        } else {
            requiredFacilities.value = [...requiredFacilities.value, key];
        }
    }

    function togglePublicOnly() {
        if (selectedRestrictions.value.length === 1 && selectedRestrictions.value[0] === "public") {
            selectedRestrictions.value = [];
        } else {
            selectedRestrictions.value = ["public"];
        }
    }

    // Matching records for the map (ignores onlyInViewport so panning doesn't hide points outside bbox)
    const mapMatchingToilets = computed<ToiletPlace[]>(() => {
        const q = debouncedKeyword.value.trim();
        const index = searchIndex.value;
        const metadataById = localCache.metadataById;
        const recordOrigins = dataset.recordOrigins;
        const distances = distanceById.value;
        const maxRadius = userLocation.value && radiusMeters.value > 0 ? radiusMeters.value : 0;

        return dataset.toilets.filter((item) => {
            if (q && !index.matches(item.id, q)) return false;
            if (!matchesToiletKinds(item.kinds, selectedKinds.value)) return false;
            if (selectedRestrictions.value.length > 0 && !selectedRestrictions.value.includes(item.access.restriction)) return false;
            if (activeFilter.value !== "all" && (activeFilter.value === "active" ? !item.isActive : item.isActive)) return false;
            if (!matchesTriState(item.accessibility.hasAccessibleToilet, accessibleFilter.value)) return false;
            if (!matchesTriState(item.accessibility.isSeparateStall, separateStallFilter.value)) return false;
            if (!matchesTriState(item.accessibility.isLocked, lockedFilter.value)) return false;
            if (!matchesTriState(item.openingHours?.isAlwaysOpen, alwaysOpenFilter.value)) return false;
            if (reviewedFilter.value !== "all" && (reviewedFilter.value === "yes" ? !item.audit.reviewed : item.audit.reviewed)) return false;
            if (requiredFacilities.value.length > 0) {
                for (const key of requiredFacilities.value) {
                    if (item.facilities?.[key] !== true) return false;
                }
            }
            if (maxRadius > 0) {
                const dist = distances.get(item.id);
                if (dist === undefined || dist > maxRadius) return false;
            }
            const metadata = metadataById.get(item.id);
            const origin = metadata?.origin ?? recordOrigins[item.id] ?? "bundled";
            const changeKind = metadata?.changeKind ?? "none";
            if (originFilter.value !== "all" && origin !== originFilter.value) return false;
            if (changeFilter.value !== "all" && changeKind !== changeFilter.value) return false;
            return true;
        });
    });

    const filteredToilets = computed<ToiletPlace[]>(() => {
        let items = mapMatchingToilets.value;
        if (onlyInViewport.value && viewportBBox.value) {
            const bbox = viewportBBox.value;
            items = items.filter((item) => isPointInBBox(item.location, bbox));
        }

        const distances = distanceById.value;
        if (sortBy.value === "distance" && userLocation.value) {
            return [...items].sort((a, b) =>
                (distances.get(a.id) ?? Number.POSITIVE_INFINITY) - (distances.get(b.id) ?? Number.POSITIVE_INFINITY)
            );
        }
        if (sortBy.value === "updated") {
            return [...items].sort((a, b) => b.audit.updatedAt - a.audit.updatedAt);
        }
        if (sortBy.value === "reviewed") {
            return [...items].sort((a, b) => {
                const revDiff = Number(b.audit.reviewed) - Number(a.audit.reviewed);
                if (revDiff !== 0) return revDiff;
                if (userLocation.value) {
                    return (distances.get(a.id) ?? Number.POSITIVE_INFINITY) - (distances.get(b.id) ?? Number.POSITIVE_INFINITY);
                }
                return b.audit.updatedAt - a.audit.updatedAt;
            });
        }
        return items;
    });

    return {
        keyword,
        selectedKinds,
        selectedRestrictions,
        requiredFacilities,
        activeFilter,
        accessibleFilter,
        separateStallFilter,
        lockedFilter,
        alwaysOpenFilter,
        reviewedFilter,
        originFilter,
        changeFilter,
        radiusMeters,
        onlyInViewport,
        viewportBBox,
        sortBy,
        distanceById,
        activeFilterCount,
        mapMatchingToilets,
        filteredToilets,
        resetFilters,
        toggleKind,
        toggleFacility,
        togglePublicOnly,
    };
}
