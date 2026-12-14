<script lang="ts" setup>
import {nextTick, ref, watch} from "vue";
import {Edit, Position, View} from "@element-plus/icons-vue";
import {TOILET_KIND_LABEL_MAP, type ToiletKind, type ToiletPlace} from "@/domain/toilet/v6";
import {formatDistanceMeters} from "@/domain/geo/distance";

const props = defineProps<{
  items: ToiletPlace[];
  selectedId: string;
  distanceById: Map<string, number>;
  hasUserLocation: boolean;
}>();

const emit = defineEmits<{
  select: [item: ToiletPlace];
  view: [item: ToiletPlace];
  navigate: [item: ToiletPlace];
  edit: [item: ToiletPlace];
}>();

const listContainer = ref<HTMLElement | null>(null);

function getKindLabel(kind: ToiletKind) {
  return TOILET_KIND_LABEL_MAP.get(kind) || kind;
}

function getKindTagType(kind: ToiletKind) {
  if (kind === "male") return "primary";
  if (kind === "female") return "danger";
  if (kind === "familyAccessible" || kind === "allGender") return "success";
  return "info";
}

function formatAddress(item: ToiletPlace) {
  if (!item.address) return "地址未知";
  return [
    item.address.province,
    item.address.city,
    item.address.description,
  ].filter(Boolean).join(" ") || "地址未知";
}

function getDistanceText(id: string) {
  if (!props.hasUserLocation) return "";
  return formatDistanceMeters(props.distanceById.get(id));
}

function formatShortDate(ts?: number) {
  if (!ts || !Number.isFinite(ts)) return "";
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function formatFreshnessSummary(item: ToiletPlace) {
  const parts: string[] = [];
  if (item.audit.sourceUpdatedAt) parts.push(`源 ${formatShortDate(item.audit.sourceUpdatedAt)}`);
  if (item.audit.importedAt) parts.push(`导 ${formatShortDate(item.audit.importedAt)}`);
  parts.push(`更 ${formatShortDate(item.audit.updatedAt)}`);
  return parts.join(" · ");
}

watch(() => props.selectedId, async (id) => {
  if (!id || !listContainer.value) return;
  await nextTick();
  const escaped = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(id) : id;
  const el = listContainer.value.querySelector(`[data-toilet-id="${escaped}"]`);
  el?.scrollIntoView({behavior: "smooth", block: "nearest"});
});
</script>

<template>
  <div v-if="items.length === 0" class="empty-result">
    <h3>暂无匹配点位</h3>
    <p>可尝试放宽筛选条件、切换区域，或拖动地图后点击“搜索”。</p>
  </div>

  <div v-else ref="listContainer" class="result-list">
    <article
        v-for="item in items"
        :key="item.id"
        :data-toilet-id="item.id"
        :class="['result-item', {active: selectedId === item.id}]"
        @click="emit('select', item)"
    >
      <div class="item-header">
        <h3>{{ item.name || "未命名卫生间" }}</h3>
        <span v-if="hasUserLocation" class="distance">{{ getDistanceText(item.id) }}</span>
      </div>

      <div class="tag-row">
        <el-tag v-for="kind in item.kinds" :key="kind" :type="getKindTagType(kind)" size="small">
          {{ getKindLabel(kind) }}
        </el-tag>
        <el-tag v-if="item.accessibility.hasAccessibleToilet" size="small" type="success">无障碍</el-tag>
        <el-tag v-if="item.openingHours?.isAlwaysOpen" size="small" type="success" effect="plain">24h</el-tag>
        <el-tag v-if="item.facilities.parkingAllowed" size="small" type="info">可停车</el-tag>
        <el-tag v-if="item.audit.reviewed" size="small" type="success" effect="plain">已核验</el-tag>
        <el-tag v-if="item.audit.isMock" size="small" type="warning" effect="plain">Mock</el-tag>
      </div>

      <p class="address">{{ formatAddress(item) }}</p>
      <p class="freshness-meta">{{ formatFreshnessSummary(item) }}</p>

      <div class="item-actions">
        <el-button size="small" @click.stop="emit('view', item)">
          <el-icon><View /></el-icon>
          详情
        </el-button>
        <el-button size="small" type="success" @click.stop="emit('navigate', item)">
          <el-icon><Position /></el-icon>
          前往
        </el-button>
        <el-button size="small" type="primary" plain @click.stop="emit('edit', item)">
          <el-icon><Edit /></el-icon>
          编辑
        </el-button>
      </div>
    </article>
  </div>
</template>

<style scoped>
.empty-result {
  padding: 28px 14px;
  text-align: center;
  color: var(--itp-text-muted);
}

.empty-result h3 {
  margin: 0 0 6px;
  font-size: 16px;
}

.empty-result p {
  margin: 0;
  font-size: 13px;
}

.result-list {
  display: grid;
  gap: 8px;
  align-content: start;
  overflow-y: auto;
  padding-right: 2px;
}

.result-item {
  display: grid;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid var(--itp-border);
  border-radius: 8px;
  background: var(--itp-surface-soft);
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.result-item:hover {
  border-color: var(--el-color-primary-light-5);
}

.result-item.active {
  border-color: var(--el-color-primary);
  box-shadow: 0 0 0 2px var(--el-color-primary-light-8);
}

.item-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.item-header h3 {
  margin: 0;
  font-size: 14px;
  line-height: 1.35;
}

.distance {
  flex: 0 0 auto;
  color: var(--el-color-primary);
  font-size: 12px;
  font-weight: 600;
}

.tag-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.address {
  margin: 0;
  color: var(--itp-text-muted);
  font-size: 12px;
  line-height: 1.4;
}

.freshness-meta {
  margin: 0;
  color: var(--itp-text-muted);
  font-size: 11px;
  opacity: 0.85;
}

.item-actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
</style>
