<script lang="ts" setup>
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {Location, Plus, Search} from "@element-plus/icons-vue";
import {ElMessage} from "element-plus";
import type {ToiletPlace} from "@/domain/toilet/v6";
import {distanceInMeters, type BBox, type LatLon} from "@/domain/geo/distance";
import {openNavigation, type NavigationProvider} from "@/domain/geo/navigation";
import {useWorkspaceStore} from "@/stores/workspaceStore";
import {useToiletDatasetStore} from "@/stores/toiletDatasetStore";
import {useLocalToiletCacheStore} from "@/stores/localToiletCacheStore";
import {useSettingStore} from "@/stores/settingsStore";
import {useGeoLocation} from "@/composables/useGeoLocation";
import {useRegionLoader} from "@/composables/useRegionLoader";
import {useToiletQuery} from "@/composables/useToiletQuery";
import ToiletMap from "@/components/map/ToiletMap.vue";
import ToiletFilterBar from "@/components/lookup/ToiletFilterBar.vue";
import ToiletResultList from "@/components/lookup/ToiletResultList.vue";
import ToiletDetailDrawer, {type QuickPatchAction} from "@/components/lookup/ToiletDetailDrawer.vue";

const workspace = useWorkspaceStore();
const dataset = useToiletDatasetStore();
const localCache = useLocalToiletCacheStore();
const settings = useSettingStore();

const userLocation = ref<LatLon | null>(null);
const userLocationAccuracy = ref<number | null>(null);
const selectedId = ref("");
const detailVisible = ref(false);
const detailToilet = ref<ToiletPlace | null>(null);
const mobileFilterOpen = ref(false);
const overlapDialogVisible = ref(false);
const overlapCandidates = ref<ToiletPlace[]>([]);

const MAX_VISIBLE_RESULTS = 80;
let mapRenderFrame: number | null = null;
const mapComponent = ref<InstanceType<typeof ToiletMap> | null>(null);

const {isLocating, locationError, locate} = useGeoLocation();
const {
  isLoading,
  loadError,
  dataNotice,
  availableRegions,
  loadedRegionIds,
  loadSelectedRegions,
  loadInitialForLocation,
  matchAndLoadForLocation,
  matchAndLoadForViewport,
} = useRegionLoader();

const query = useToiletQuery(userLocation);

const effectiveBasemapStyle = computed(() => settings.mapStyle === "mono"
    ? "mono"
    : settings.theme === "dark" ? "dark" : "light");

const visibleBathrooms = computed(() => query.filteredToilets.value.slice(0, MAX_VISIBLE_RESULTS));

const activeError = computed(() => loadError.value || locationError.value);

const detailDistanceMeters = computed(() => {
  if (!detailToilet.value || !userLocation.value) return null;
  return query.distanceById.value.get(detailToilet.value.id) ?? null;
});

function renderPoints() {
  const points = query.mapMatchingToilets.value
      .filter((item) => Number.isFinite(item.location?.lon) && Number.isFinite(item.location?.lat))
      .map((item) => ({
        id: item.id,
        lon: item.location.lon,
        lat: item.location.lat,
        kinds: item.kinds,
        hasAccessible: item.accessibility.hasAccessibleToilet,
        reviewed: item.audit.reviewed,
      }));
  mapComponent.value?.setPoints(points);
}

function scheduleRenderPoints() {
  if (mapRenderFrame !== null) window.cancelAnimationFrame(mapRenderFrame);
  mapRenderFrame = window.requestAnimationFrame(() => {
    mapRenderFrame = null;
    renderPoints();
  });
}

function getNearestMapPoints(location: LatLon, limit = 5) {
  return [...query.filteredToilets.value]
      .filter((item) => Number.isFinite(item.location?.lon) && Number.isFinite(item.location?.lat))
      .sort((a, b) => distanceInMeters(location, a.location) - distanceInMeters(location, b.location))
      .slice(0, limit)
      .map((item) => ({lon: item.location.lon, lat: item.location.lat}));
}

async function focusAroundUserLocation() {
  if (!userLocation.value) return;
  await nextTick();
  mapComponent.value?.fitAroundLocation(
      {lat: userLocation.value.lat, lon: userLocation.value.lon},
      getNearestMapPoints(userLocation.value)
  );
}

async function updateCurrentLocation(forceRefresh = false, showPermissionHint = true) {
  const location = await locate({
    forceRefresh,
    showPermissionHint,
    notifyStyle: "notification",
    reason: "首页定位",
  });
  if (!location) return;
  userLocation.value = {lat: location.lat, lon: location.lon};
  userLocationAccuracy.value = location.accuracy;
  mapComponent.value?.setUserLocation({
    lat: location.lat,
    lon: location.lon,
    accuracy: location.accuracy,
  });
  await matchAndLoadForLocation(userLocation.value);
  void focusAroundUserLocation();
}

function selectToilet(item: ToiletPlace) {
  selectedId.value = item.id;
  workspace.selectToilet(item);
  mapComponent.value?.focusPoint(item.location.lon, item.location.lat);
}

function selectMapPoint(id: string) {
  const item = dataset.getToiletById(id);
  if (item) viewDetails(item);
}

function handleClusterOverlap(ids: string[]) {
  const items = ids
      .map((id) => dataset.getToiletById(id))
      .filter((item): item is ToiletPlace => Boolean(item));
  if (items.length === 0) return;
  overlapCandidates.value = items;
  overlapDialogVisible.value = true;
}

function pickOverlapCandidate(item: ToiletPlace) {
  overlapDialogVisible.value = false;
  viewDetails(item);
}

function handleViewportChange(bbox: BBox) {
  query.viewportBBox.value = bbox;
  void matchAndLoadForViewport(bbox);
}

function handleAddAtLocation(location: LatLon) {
  workspace.openCapture(location);
}

function handleAddAtMapCenter() {
  const center = mapComponent.value?.getCenterLonLat();
  workspace.openCapture(center || userLocation.value);
}

function handleRegionSelectionChange(regionIds: string[]) {
  void loadSelectedRegions(regionIds);
}

function viewDetails(item: ToiletPlace) {
  selectToilet(item);
  detailToilet.value = item;
  detailVisible.value = true;
}

function editToilet(item: ToiletPlace) {
  selectToilet(item);
  detailVisible.value = false;
  workspace.editToilet(item);
}

function navigateToToilet(item: ToiletPlace, provider?: NavigationProvider) {
  selectToilet(item);
  openNavigation(
      {lat: item.location.lat, lon: item.location.lon, name: item.name},
      {provider: provider ?? settings.navigationProvider, origin: userLocation.value}
  );
}

function handleQuickPatch(item: ToiletPlace, action: QuickPatchAction) {
  const now = Date.now();
  const baseUpdatedAt = localCache.getMetadata(item.id)?.baseUpdatedAt ?? item.audit.updatedAt;
  const updated = structuredClone(item);
  let feedbackMsg = "已保存快速反馈";

  if (action.type === "verify") {
    updated.isActive = true;
    updated.audit.reviewed = true;
    updated.audit.updatedBy = "quick-verify";
    feedbackMsg = "已现场确认可用并标记为已核验";
  } else if (action.type === "deprecate") {
    updated.isActive = false;
    updated.audit.reviewed = true;
    updated.audit.updatedBy = "quick-deprecate";
    updated.observations = [
      ...(updated.observations || []),
      {id: `${updated.id}-dep-${now}`, text: "现场反馈：已拆除或找不到", rating: null, createdAt: now},
    ];
    feedbackMsg = "已标记为停用（已拆除/找不到）";
  } else if (action.type === "toggleAccessible") {
    const next = updated.accessibility.hasAccessibleToilet === true ? false : true;
    updated.accessibility.hasAccessibleToilet = next;
    if (next && !updated.kinds.includes("familyAccessible")) {
      updated.kinds = [...updated.kinds.filter((k) => k !== "other"), "familyAccessible"];
    }
    feedbackMsg = next ? "已补充：有无障碍卫生间" : "已更新：无无障碍卫生间";
  } else if (action.type === "toggleAlwaysOpen") {
    const next = updated.openingHours?.isAlwaysOpen === true ? false : true;
    updated.openingHours = {
      ...(updated.openingHours || {isAlwaysOpen: next}),
      isAlwaysOpen: next,
      text: next ? "24 小时开放" : updated.openingHours?.text,
    };
    feedbackMsg = next ? "已补充：24 小时开放" : "已更新：非 24 小时开放";
  } else if (action.type === "toggleUnlocked") {
    const next = updated.accessibility.isLocked === false ? true : false;
    updated.accessibility.isLocked = next;
    feedbackMsg = next ? "已更新：通常上锁" : "已补充：未上锁";
  } else if (action.type === "toggleParking") {
    const next = updated.facilities.parkingAllowed === true ? false : true;
    updated.facilities = {...updated.facilities, parkingAllowed: next};
    feedbackMsg = next ? "已补充：允许停车" : "已更新：不允许停车";
  }

  updated.audit.updatedAt = now;
  if (!localCache.saveEditedToilet(updated, baseUpdatedAt, dataset.getRecordOrigin(item.id), item)) {
    ElMessage.error(localCache.storageError || "保存失败");
    return;
  }
  dataset.updateToilet(updated);
  detailToilet.value = updated;
  workspace.selectToilet(updated);
  ElMessage.success(feedbackMsg);
}

watch(() => query.mapMatchingToilets.value, scheduleRenderPoints, {flush: "post"});

watch([userLocation, userLocationAccuracy], ([location, accuracy]) => {
  mapComponent.value?.setUserLocation(location ? {lat: location.lat, lon: location.lon, accuracy} : null);
}, {flush: "post"});

watch(() => settings.showMockData, () => {
  void loadInitialForLocation(userLocation.value);
});

onMounted(async () => {
  await loadInitialForLocation(userLocation.value);
  void updateCurrentLocation(false, true);
});

onBeforeUnmount(() => {
  if (mapRenderFrame !== null) window.cancelAnimationFrame(mapRenderFrame);
});
</script>

<template>
  <section class="workspace-page">
    <div class="search-layout">
      <div class="map-column">
        <toilet-map
            ref="mapComponent"
            :basemap-style="effectiveBasemapStyle"
            :selected-point-id="selectedId"
            @point-click="selectMapPoint"
            @cluster-overlap-click="handleClusterOverlap"
            @viewport-change="handleViewportChange"
            @map-context-add="handleAddAtLocation"
        />
        <div class="map-floating-controls">
          <el-tooltip content="获取当前位置" placement="left">
            <el-button
                :loading="isLocating"
                circle
                aria-label="获取当前位置"
                @click="updateCurrentLocation(true)"
            >
              <el-icon><Location /></el-icon>
            </el-button>
          </el-tooltip>
          <el-tooltip content="在当前地图中心新增点位（也可右键地图）" placement="left">
            <el-button
                circle
                type="success"
                plain
                aria-label="在地图中心新增点位"
                @click="handleAddAtMapCenter"
            >
              <el-icon><Plus /></el-icon>
            </el-button>
          </el-tooltip>
        </div>
      </div>

      <aside class="result-column">
        <div class="result-toolbar">
          <div class="search-top-row">
            <el-input
                v-model="query.keyword.value"
                clearable
                placeholder="支持多词空格搜索：名称、别名、地址、类型或设施"
            >
              <template #prefix>
                <el-icon><Search /></el-icon>
              </template>
            </el-input>

            <el-select
                v-if="availableRegions.length > 1"
                :model-value="loadedRegionIds"
                multiple
                collapse-tags
                collapse-tags-tooltip
                class="region-selector"
                placeholder="选择区域"
                aria-label="按区域加载数据"
                @update:model-value="handleRegionSelectionChange"
            >
              <el-option
                  v-for="region in availableRegions"
                  :key="region.id"
                  :label="`${region.name} (${region.recordCount})`"
                  :value="region.id"
              />
            </el-select>
          </div>

          <div class="desktop-filter-panel">
            <toilet-filter-bar
                :has-user-location="Boolean(userLocation)"
                :active-filter-count="query.activeFilterCount.value"
                v-model:selected-kinds="query.selectedKinds.value"
                v-model:selected-restrictions="query.selectedRestrictions.value"
                v-model:required-facilities="query.requiredFacilities.value"
                v-model:active-filter="query.activeFilter.value"
                v-model:accessible-filter="query.accessibleFilter.value"
                v-model:separate-stall-filter="query.separateStallFilter.value"
                v-model:locked-filter="query.lockedFilter.value"
                v-model:always-open-filter="query.alwaysOpenFilter.value"
                v-model:reviewed-filter="query.reviewedFilter.value"
                v-model:origin-filter="query.originFilter.value"
                v-model:change-filter="query.changeFilter.value"
                v-model:radius-meters="query.radiusMeters.value"
                v-model:only-in-viewport="query.onlyInViewport.value"
                v-model:sort-by="query.sortBy.value"
                @toggle-kind="query.toggleKind"
                @toggle-facility="query.toggleFacility"
                @toggle-public-only="query.togglePublicOnly"
                @reset="query.resetFilters"
            />
          </div>

          <div class="result-meta">
            <span>{{ dataset.dataSourceName }}</span>
            <span>{{ query.filteredToilets.value.length }} / {{ dataset.toilets.length }} 条</span>
          </div>
          <div v-if="query.filteredToilets.value.length > visibleBathrooms.length" class="result-limit-note">
            列表展示前 {{ visibleBathrooms.length }} 条，地图显示全部 {{ query.mapMatchingToilets.value.length }} 条
          </div>
          <div class="map-legend">
            <span><i class="legend-dot male"></i>男厕</span>
            <span><i class="legend-dot female"></i>女厕</span>
            <span><i class="legend-dot neutral"></i>无性别</span>
            <span><i class="legend-dot mixed"></i>混合</span>
            <span><i class="legend-ring accessible"></i>无障碍</span>
            <span><i class="legend-ring unreviewed"></i>待核验</span>
          </div>
          <el-alert v-if="activeError" :title="activeError" show-icon type="error"/>
          <el-alert v-if="dataNotice" :title="dataNotice" show-icon type="info" :closable="false"/>
          <el-alert v-if="isLoading" title="正在加载区域数据…" show-icon type="info" :closable="false"/>
        </div>

        <toilet-result-list
            :items="visibleBathrooms"
            :selected-id="selectedId"
            :distance-by-id="query.distanceById.value"
            :has-user-location="Boolean(userLocation)"
            @select="selectToilet"
            @view="viewDetails"
            @navigate="navigateToToilet"
            @edit="editToilet"
        />
      </aside>
    </div>

    <button class="mobile-filter-button" type="button" @click="mobileFilterOpen = true">
      <el-icon><Search /></el-icon>
      筛选{{ query.activeFilterCount.value > 0 ? ` (${query.activeFilterCount.value})` : "" }}
    </button>

    <Transition name="mobile-filter">
      <div v-if="mobileFilterOpen" class="mobile-filter-overlay" @click.self="mobileFilterOpen = false">
        <div class="mobile-filter-sheet">
          <div class="mobile-filter-header">
            <div>
              <h3>筛选条件</h3>
              <p>{{ query.filteredToilets.value.length }} / {{ dataset.toilets.length }} 条</p>
            </div>
            <el-button text @click="mobileFilterOpen = false">完成</el-button>
          </div>
          <toilet-filter-bar
              :has-user-location="Boolean(userLocation)"
              :active-filter-count="query.activeFilterCount.value"
              v-model:selected-kinds="query.selectedKinds.value"
              v-model:selected-restrictions="query.selectedRestrictions.value"
              v-model:required-facilities="query.requiredFacilities.value"
              v-model:active-filter="query.activeFilter.value"
              v-model:accessible-filter="query.accessibleFilter.value"
              v-model:separate-stall-filter="query.separateStallFilter.value"
              v-model:locked-filter="query.lockedFilter.value"
              v-model:always-open-filter="query.alwaysOpenFilter.value"
              v-model:reviewed-filter="query.reviewedFilter.value"
              v-model:origin-filter="query.originFilter.value"
              v-model:change-filter="query.changeFilter.value"
              v-model:radius-meters="query.radiusMeters.value"
              v-model:only-in-viewport="query.onlyInViewport.value"
              v-model:sort-by="query.sortBy.value"
              @toggle-kind="query.toggleKind"
              @toggle-facility="query.toggleFacility"
              @toggle-public-only="query.togglePublicOnly"
              @reset="query.resetFilters"
          />
        </div>
      </div>
    </Transition>

    <el-dialog v-model="overlapDialogVisible" title="此处有多个重合点位" width="min(420px, 92vw)" align-center>
      <div class="overlap-list">
        <button
            v-for="item in overlapCandidates"
            :key="item.id"
            type="button"
            class="overlap-item"
            @click="pickOverlapCandidate(item)"
        >
          <strong>{{ item.name }}</strong>
          <span>{{ [item.address?.city, item.address?.description].filter(Boolean).join(" ") || "点击查看详情" }}</span>
        </button>
      </div>
    </el-dialog>

    <toilet-detail-drawer
        v-model:visible="detailVisible"
        :toilet="detailToilet"
        :distance-meters="detailDistanceMeters"
        @navigate="navigateToToilet"
        @edit="editToilet"
        @quick-patch="handleQuickPatch"
    />
  </section>
</template>

<style scoped>
.search-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(350px, 0.95fr);
  gap: 12px;
  height: clamp(460px, calc(100vh - 210px), 720px);
  margin-top: 10px;
}

.map-column,
.result-column {
  min-width: 0;
  min-height: 0;
}

.map-column {
  position: relative;
  height: 100%;
  border: 1px solid var(--itp-border);
  border-radius: 8px;
  overflow: hidden;
}

.map-floating-controls {
  position: absolute;
  right: 12px;
  top: 12px;
  z-index: 25;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.result-column {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 10px;
  height: 100%;
  overflow: hidden;
  padding: 12px;
  border: 1px solid var(--itp-border);
  border-radius: 8px;
  background: var(--itp-surface);
}

.result-toolbar {
  display: grid;
  gap: 8px;
}

.search-top-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
}

.region-selector {
  width: 100%;
}

.result-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--itp-text-muted);
  font-size: 12px;
}

.result-limit-note {
  color: var(--itp-text-muted);
  font-size: 11px;
}

.map-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  color: var(--itp-text-muted);
  font-size: 11px;
}

.map-legend span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.legend-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.legend-dot.male { background: #2f80ed; }
.legend-dot.female { background: #f26ba7; }
.legend-dot.neutral { background: #29a36a; }
.legend-dot.mixed { background: #8b6bdc; }

.legend-ring {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  border: 2px solid transparent;
}

.legend-ring.accessible { border-color: #16a34a; }
.legend-ring.unreviewed { border-color: #f59e0b; }

.mobile-filter-button {
  display: none;
}

.mobile-filter-overlay {
  position: fixed;
  inset: 0;
  z-index: 1500;
  display: flex;
  align-items: flex-end;
  background: rgba(15, 23, 42, 0.45);
}

.mobile-filter-sheet {
  width: 100%;
  max-height: 82vh;
  overflow-y: auto;
  padding: 16px;
  border-radius: 16px 16px 0 0;
  background: var(--itp-surface);
}

.mobile-filter-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.mobile-filter-header h3 {
  margin: 0;
  font-size: 16px;
}

.mobile-filter-header p {
  margin: 2px 0 0;
  color: var(--itp-text-muted);
  font-size: 12px;
}

.overlap-list {
  display: grid;
  gap: 8px;
}

.overlap-item {
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  text-align: left;
  border: 1px solid var(--itp-border);
  border-radius: 8px;
  background: var(--itp-surface-soft);
  cursor: pointer;
}

.overlap-item:hover {
  border-color: var(--el-color-primary);
}

.overlap-item span {
  color: var(--itp-text-muted);
  font-size: 12px;
}

@media (max-width: 920px) {
  .search-layout {
    grid-template-columns: 1fr;
    height: auto;
  }

  .map-column {
    height: 360px;
  }

  .result-column {
    height: auto;
    max-height: none;
    overflow: visible;
  }

  .desktop-filter-panel {
    display: none;
  }

  .mobile-filter-button {
    position: fixed;
    left: 16px;
    bottom: 20px;
    z-index: 1200;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 10px 16px;
    border: 1px solid var(--itp-border-strong);
    border-radius: 999px;
    background: var(--itp-surface);
    color: var(--el-text-color-primary);
    box-shadow: var(--itp-shadow);
    font-size: 14px;
    cursor: pointer;
  }
}
</style>
