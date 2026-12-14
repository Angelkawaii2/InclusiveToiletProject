import {ref} from "vue";
import {ElNotification} from "element-plus";
import {
    normalizeToiletKinds,
    type ToiletDatasetManifest,
    type ToiletDatasetRegion,
    type ToiletPlace,
} from "@/domain/toilet/v6";
import {bboxesIntersect, isPointInBBox, type BBox, type LatLon} from "@/domain/geo/distance";
import {getCachedRegion, putCachedRegion} from "@/domain/storage/itpDb";
import {useToiletDatasetStore} from "@/stores/toiletDatasetStore";
import {useLocalToiletCacheStore} from "@/stores/localToiletCacheStore";
import {useSettingStore} from "@/stores/settingsStore";
import type {RecordOrigin} from "@/domain/toilet/recordState";

export function useRegionLoader() {
    const dataset = useToiletDatasetStore();
    const localCache = useLocalToiletCacheStore();
    const settings = useSettingStore();

    const isLoading = ref(false);
    const loadError = ref("");
    const dataNotice = ref("");
    const dataRoot = ref<"data" | "mock-data">("data");
    const availableRegions = ref<ToiletDatasetRegion[]>([]);
    const loadedRegionIds = ref<string[]>([]);

    async function fetchManifest(root: "data" | "mock-data"): Promise<ToiletDatasetManifest> {
        const response = await fetch(`./${root}/manifest.json`);
        if (!response.ok) throw new Error(`${root} manifest unavailable`);
        return response.json() as Promise<ToiletDatasetManifest>;
    }

    async function loadSingleRegion(root: "data" | "mock-data", region: ToiletDatasetRegion): Promise<ToiletPlace[]> {
        const cacheKey = `${root}:${region.id}`;
        const cached = await getCachedRegion(cacheKey);
        const cacheValid = cached
            && ((region.sha256 && cached.sha256 === region.sha256) || (!region.sha256 && cached.updatedAt === region.updatedAt));
        if (cacheValid) {
            return cached.records;
        }
        const response = await fetch(`./${root}/${region.dataUrl.replace("./", "")}`);
        if (!response.ok) throw new Error(`${region.id} region unavailable`);
        const raw = (await response.json()) as ToiletPlace[];
        const normalized = raw.map((toilet) => ({
            ...toilet,
            kinds: normalizeToiletKinds(toilet.kinds),
        }));
        void putCachedRegion({
            id: cacheKey,
            name: region.name,
            updatedAt: region.updatedAt,
            sha256: region.sha256,
            cachedAt: Date.now(),
            records: normalized,
        });
        return normalized;
    }

    async function loadManifest() {
        loadError.value = "";
        dataNotice.value = "";
        let root: "data" | "mock-data" = "data";
        let manifest = await fetchManifest(root);
        let regions = manifest.regions.filter((item) => !item.isMock);
        if (regions.length === 0 && settings.showMockData) {
            root = "mock-data";
            manifest = await fetchManifest(root);
            regions = manifest.regions.filter((item) => item.isMock);
        }
        dataRoot.value = root;
        availableRegions.value = regions;
        return regions;
    }

    async function loadSelectedRegions(regionIds: string[]) {
        isLoading.value = true;
        loadError.value = "";
        dataNotice.value = "";
        try {
            if (availableRegions.value.length === 0) {
                await loadManifest();
            }
            const regions = availableRegions.value;
            if (regions.length === 0) {
                const visibleToilets = localCache.toilets.filter((toilet) => !toilet.audit.isMock);
                const origins = Object.fromEntries(visibleToilets.map((toilet) => [
                    toilet.id,
                    localCache.getMetadata(toilet.id)?.origin ?? "bundled",
                ])) as Record<string, RecordOrigin>;
                const sourceLabel = visibleToilets.length > 0
                    ? `浏览器本地数据：${visibleToilets.length} 条`
                    : "暂无真实静态数据";
                dataset.replaceDataset(visibleToilets, sourceLabel, origins);
                loadedRegionIds.value = [];
                dataNotice.value = "Mock 模拟数据已隐藏。可在设置中开启“显示 Mock 模拟数据”，或导入真实静态数据。";
                return;
            }

            const targets = regionIds.length > 0
                ? regions.filter((r) => regionIds.includes(r.id))
                : [regions[0]];
            const effectiveTargets = targets.length > 0 ? targets : [regions[0]];

            const batches = await Promise.all(
                effectiveTargets.map((region) => loadSingleRegion(dataRoot.value, region))
            );
            const toilets = batches.flat();
            const mergedDataset = localCache.mergeWithDataset(toilets);
            const visibleToilets = mergedDataset.toilets.filter((toilet) => settings.showMockData || !toilet.audit.isMock);
            const origins = Object.fromEntries(visibleToilets.map((toilet) => [
                toilet.id,
                localCache.getMetadata(toilet.id)?.origin ?? "bundled",
            ])) as Record<string, RecordOrigin>;

            loadedRegionIds.value = effectiveTargets.map((r) => r.id);
            const sourceLabel = effectiveTargets.every((r) => r.isMock)
                ? `${effectiveTargets.map((r) => r.name).join("、")}（Mock）`
                : effectiveTargets.length === 1
                    ? effectiveTargets[0].name
                    : `${effectiveTargets.length} 个区域`;
            dataset.replaceDataset(visibleToilets, `${sourceLabel}：${visibleToilets.length} 条`, origins);

            if (mergedDataset.newConflictCount > 0) {
                ElNotification({
                    title: "发现数据更新冲突",
                    message: `${mergedDataset.newConflictCount} 条本地人工修改与数据源更新不一致，请到数据维护的待 Review 页面处理。`,
                    type: "warning",
                    position: "top-right",
                    duration: 5000,
                });
            }
        } catch {
            loadError.value = "静态数据加载失败。";
        } finally {
            isLoading.value = false;
        }
    }

    async function loadInitialForLocation(location?: LatLon | null) {
        isLoading.value = true;
        try {
            const regions = await loadManifest();
            if (regions.length === 0) {
                await loadSelectedRegions([]);
                return;
            }
            if (location) {
                const matched = regions.filter((region) => isPointInBBox(location, region.bbox, 0.15));
                if (matched.length > 0) {
                    await loadSelectedRegions(matched.map((r) => r.id));
                    return;
                }
            }
            // Default to first region on initial load to avoid fetching all 10k+ records unnecessarily
            await loadSelectedRegions([regions[0].id]);
        } catch {
            loadError.value = "静态数据加载失败。";
            isLoading.value = false;
        }
    }

    async function matchAndLoadForLocation(location: LatLon) {
        if (availableRegions.value.length === 0) return;
        const matched = availableRegions.value.filter((region) => isPointInBBox(location, region.bbox, 0.15));
        if (matched.length === 0) return;
        const missing = matched.filter((r) => !loadedRegionIds.value.includes(r.id));
        if (missing.length === 0) return;
        await loadSelectedRegions([...loadedRegionIds.value, ...missing.map((r) => r.id)]);
    }

    async function matchAndLoadForViewport(bbox: BBox) {
        if (availableRegions.value.length === 0) return;
        const matched = availableRegions.value.filter((region) => bboxesIntersect(bbox, region.bbox));
        if (matched.length === 0) return;
        const missing = matched.filter((r) => !loadedRegionIds.value.includes(r.id));
        if (missing.length === 0) return;
        await loadSelectedRegions([...loadedRegionIds.value, ...missing.map((r) => r.id)]);
    }

    return {
        isLoading,
        loadError,
        dataNotice,
        availableRegions,
        loadedRegionIds,
        loadSelectedRegions,
        loadInitialForLocation,
        matchAndLoadForLocation,
        matchAndLoadForViewport,
    };
}
