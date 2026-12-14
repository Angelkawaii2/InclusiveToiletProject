<script lang="ts" setup>
import {ref} from "vue";
import {RefreshLeft} from "@element-plus/icons-vue";
import {
  ACCESS_RESTRICTION_OPTIONS,
  FACILITY_OPTIONS,
  TOILET_KIND_OPTIONS,
  type AccessRestriction,
  type FacilityKey,
  type ToiletKind,
} from "@/domain/toilet/v6";
import type {RecordChangeKind, RecordOrigin} from "@/domain/toilet/recordState";
import type {SortMode, TriStateFilter} from "@/composables/useToiletQuery";
import FilterLabel from "@/components/filters/FilterLabel.vue";

const props = defineProps<{
  hasUserLocation: boolean;
  activeFilterCount: number;
  selectedKinds: ToiletKind[];
  selectedRestrictions: AccessRestriction[];
  requiredFacilities: FacilityKey[];
  activeFilter: "all" | "active" | "inactive";
  accessibleFilter: TriStateFilter;
  separateStallFilter: TriStateFilter;
  lockedFilter: TriStateFilter;
  alwaysOpenFilter: TriStateFilter;
  reviewedFilter: "all" | "yes" | "no";
  originFilter: "all" | RecordOrigin;
  changeFilter: "all" | RecordChangeKind;
  radiusMeters: number;
  onlyInViewport: boolean;
  sortBy: SortMode;
}>();

const emit = defineEmits<{
  "update:selectedKinds": [value: ToiletKind[]];
  "update:selectedRestrictions": [value: AccessRestriction[]];
  "update:requiredFacilities": [value: FacilityKey[]];
  "update:activeFilter": [value: "all" | "active" | "inactive"];
  "update:accessibleFilter": [value: TriStateFilter];
  "update:separateStallFilter": [value: TriStateFilter];
  "update:lockedFilter": [value: TriStateFilter];
  "update:alwaysOpenFilter": [value: TriStateFilter];
  "update:reviewedFilter": [value: "all" | "yes" | "no"];
  "update:originFilter": [value: "all" | RecordOrigin];
  "update:changeFilter": [value: "all" | RecordChangeKind];
  "update:radiusMeters": [value: number];
  "update:onlyInViewport": [value: boolean];
  "update:sortBy": [value: SortMode];
  toggleKind: [kind: ToiletKind];
  toggleFacility: [key: FacilityKey];
  togglePublicOnly: [];
  reset: [];
}>();

const advancedOpen = ref<string[]>([]);

function isPublicOnly() {
  return props.selectedRestrictions.length === 1 && props.selectedRestrictions[0] === "public";
}
</script>

<template>
  <div class="filter-bar">
    <!-- Quick filter chips -->
    <div class="quick-chips">
      <button
          type="button"
          class="quick-chip"
          :class="{active: accessibleFilter === 'yes'}"
          @click="emit('update:accessibleFilter', accessibleFilter === 'yes' ? 'all' : 'yes')"
      >
        有无障碍
      </button>
      <button
          type="button"
          class="quick-chip"
          :class="{active: selectedKinds.includes('allGender')}"
          @click="emit('toggleKind', 'allGender')"
      >
        无性别/单间
      </button>
      <button
          type="button"
          class="quick-chip"
          :class="{active: alwaysOpenFilter === 'yes'}"
          @click="emit('update:alwaysOpenFilter', alwaysOpenFilter === 'yes' ? 'all' : 'yes')"
      >
        24 小时
      </button>
      <button
          type="button"
          class="quick-chip"
          :class="{active: requiredFacilities.includes('parkingAllowed')}"
          @click="emit('toggleFacility', 'parkingAllowed')"
      >
        可停车
      </button>
      <button
          type="button"
          class="quick-chip"
          :class="{active: isPublicOnly()}"
          @click="emit('togglePublicOnly')"
      >
        公共开放
      </button>
      <button
          type="button"
          class="quick-chip"
          :class="{active: lockedFilter === 'no'}"
          @click="emit('update:lockedFilter', lockedFilter === 'no' ? 'all' : 'no')"
      >
        未上锁
      </button>
      <button
          type="button"
          class="quick-chip"
          :class="{active: reviewedFilter === 'yes'}"
          @click="emit('update:reviewedFilter', reviewedFilter === 'yes' ? 'all' : 'yes')"
      >
        已核验
      </button>
      <button
          type="button"
          class="quick-chip"
          :class="{active: onlyInViewport}"
          @click="emit('update:onlyInViewport', !onlyInViewport)"
      >
        仅看视野内
      </button>
    </div>

    <!-- Sort & radius bar -->
    <div class="sort-radius-row">
      <el-select
          size="small"
          :model-value="sortBy"
          aria-label="排序方式"
          @update:model-value="emit('update:sortBy', $event)"
      >
        <el-option label="排序：距离最近" value="distance" :disabled="!hasUserLocation"/>
        <el-option label="排序：最近更新" value="updated"/>
        <el-option label="排序：核验优先" value="reviewed"/>
      </el-select>

      <el-select
          size="small"
          :model-value="radiusMeters"
          :disabled="!hasUserLocation"
          aria-label="距离范围"
          @update:model-value="emit('update:radiusMeters', $event)"
      >
        <el-option label="距离：不限" :value="0"/>
        <el-option label="500 米内" :value="500"/>
        <el-option label="1 公里内" :value="1000"/>
        <el-option label="3 公里内" :value="3000"/>
      </el-select>

      <el-button v-if="activeFilterCount > 0" size="small" text type="danger" @click="emit('reset')">
        <el-icon><RefreshLeft /></el-icon>
        清空({{ activeFilterCount }})
      </el-button>
    </div>

    <!-- Collapsible advanced & facility filters -->
    <el-collapse v-model="advancedOpen" class="advanced-collapse">
      <el-collapse-item name="more" title="更多筛选与设施条件">
        <el-form label-position="top">
          <div class="advanced-grid">
            <el-form-item label="卫生间类型">
              <el-select
                  :model-value="selectedKinds"
                  clearable
                  collapse-tags
                  collapse-tags-tooltip
                  multiple
                  size="small"
                  placeholder="全部类型"
                  @update:model-value="emit('update:selectedKinds', $event)"
              >
                <el-option v-for="item in TOILET_KIND_OPTIONS" :key="item.value" :label="item.label" :value="item.value"/>
              </el-select>
            </el-form-item>

            <el-form-item>
              <template #label>
                <FilterLabel label="进入限制" description="按卫生间所在区域的进入条件筛选。"/>
              </template>
              <el-select
                  :model-value="selectedRestrictions"
                  clearable
                  collapse-tags
                  collapse-tags-tooltip
                  multiple
                  size="small"
                  placeholder="全部限制"
                  @update:model-value="emit('update:selectedRestrictions', $event)"
              >
                <el-option v-for="item in ACCESS_RESTRICTION_OPTIONS" :key="item.value" :label="item.label" :value="item.value"/>
              </el-select>
            </el-form-item>

            <el-form-item label="单独隔间">
              <el-select size="small" :model-value="separateStallFilter" @update:model-value="emit('update:separateStallFilter', $event)">
                <el-option label="全部" value="all"/>
                <el-option label="是" value="yes"/>
                <el-option label="否" value="no"/>
                <el-option label="未知" value="unknown"/>
              </el-select>
            </el-form-item>

            <el-form-item label="是否上锁">
              <el-select size="small" :model-value="lockedFilter" @update:model-value="emit('update:lockedFilter', $event)">
                <el-option label="全部" value="all"/>
                <el-option label="是" value="yes"/>
                <el-option label="否" value="no"/>
                <el-option label="未知" value="unknown"/>
              </el-select>
            </el-form-item>

            <el-form-item label="是否启用">
              <el-select size="small" :model-value="activeFilter" @update:model-value="emit('update:activeFilter', $event)">
                <el-option label="全部" value="all"/>
                <el-option label="启用" value="active"/>
                <el-option label="停用" value="inactive"/>
              </el-select>
            </el-form-item>

            <el-form-item label="数据来源">
              <el-select size="small" :model-value="originFilter" @update:model-value="emit('update:originFilter', $event)">
                <el-option label="全部来源" value="all"/>
                <el-option label="内置数据" value="bundled"/>
                <el-option label="文件导入" value="fileImport"/>
                <el-option label="本地新增" value="localCreate"/>
              </el-select>
            </el-form-item>

            <el-form-item label="本地状态">
              <el-select size="small" :model-value="changeFilter" @update:model-value="emit('update:changeFilter', $event)">
                <el-option label="全部状态" value="all"/>
                <el-option label="未修改" value="none"/>
                <el-option label="已修改" value="modified"/>
              </el-select>
            </el-form-item>
          </div>

          <div class="facility-filter-block">
            <span class="facility-filter-label">必须具备的设施：</span>
            <div class="quick-chips">
              <button
                  v-for="facility in FACILITY_OPTIONS"
                  :key="facility.key"
                  type="button"
                  class="quick-chip small"
                  :class="{active: requiredFacilities.includes(facility.key)}"
                  @click="emit('toggleFacility', facility.key)"
              >
                {{ facility.shortLabel }}
              </button>
            </div>
          </div>
        </el-form>
      </el-collapse-item>
    </el-collapse>
  </div>
</template>

<style scoped>
.filter-bar {
  display: grid;
  gap: 8px;
  padding: 8px;
  border: 1px solid var(--itp-border);
  border-radius: 8px;
  background: var(--itp-surface-soft);
}

.quick-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.quick-chip {
  padding: 4px 10px;
  border: 1px solid var(--itp-border-strong);
  border-radius: 999px;
  background: var(--itp-surface);
  color: var(--itp-text-muted);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.14s ease;
}

.quick-chip.small {
  padding: 3px 8px;
  font-size: 11px;
}

.quick-chip.active {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  font-weight: 600;
}

.sort-radius-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.sort-radius-row .el-select {
  flex: 1 1 115px;
  min-width: 110px;
}

.advanced-collapse {
  border-top: 0;
  border-bottom: 0;
}

.advanced-collapse :deep(.el-collapse-item__header) {
  height: 30px;
  font-size: 12px;
  background: transparent;
  border-bottom: 0;
}

.advanced-collapse :deep(.el-collapse-item__wrap) {
  background: transparent;
  border-bottom: 0;
}

.advanced-collapse :deep(.el-collapse-item__content) {
  padding-bottom: 4px;
}

.advanced-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.advanced-grid :deep(.el-form-item) {
  margin-bottom: 0;
}

.advanced-grid :deep(.el-form-item__label) {
  height: auto;
  padding-bottom: 2px;
  line-height: 1.2;
  font-size: 11px;
}

.facility-filter-block {
  display: grid;
  gap: 6px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--itp-border);
}

.facility-filter-label {
  font-size: 11px;
  color: var(--itp-text-muted);
}
</style>
