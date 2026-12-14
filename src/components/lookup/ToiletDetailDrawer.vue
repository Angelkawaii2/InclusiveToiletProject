<script lang="ts" setup>
import {computed, ref, watch} from "vue";
import {Check, Close, Edit, Position} from "@element-plus/icons-vue";
import {
  ACCESS_RESTRICTION_LABEL_MAP,
  FACILITY_OPTIONS,
  TOILET_KIND_LABEL_MAP,
  type AccessRestriction,
  type ToiletKind,
  type ToiletPlace,
} from "@/domain/toilet/v6";
import {NAVIGATION_PROVIDER_OPTIONS, type NavigationProvider} from "@/domain/geo/navigation";
import {formatDistanceMeters} from "@/domain/geo/distance";
import {resolveMediaUrl} from "@/domain/media/imageProcessor";

export type QuickPatchAction =
  | { type: "verify" }
  | { type: "deprecate" }
  | { type: "toggleAccessible" }
  | { type: "toggleAlwaysOpen" }
  | { type: "toggleUnlocked" }
  | { type: "toggleParking" };

const props = defineProps<{
  visible: boolean;
  toilet: ToiletPlace | null;
  distanceMeters?: number | null;
}>();

const emit = defineEmits<{
  "update:visible": [value: boolean];
  navigate: [toilet: ToiletPlace, provider?: NavigationProvider];
  edit: [toilet: ToiletPlace];
  quickPatch: [toilet: ToiletPlace, action: QuickPatchAction];
}>();

const resolvedPhotos = ref<Record<string, string>>({});

watch(() => props.toilet?.media?.map((m) => m.url).join("|") || "", async () => {
  const media = props.toilet?.media || [];
  if (media.length === 0) return;
  const next: Record<string, string> = {...resolvedPhotos.value};
  for (const item of media) {
    if (!next[item.url]) {
      const resolved = await resolveMediaUrl(item.url);
      if (resolved) next[item.url] = resolved;
    }
  }
  resolvedPhotos.value = next;
}, {immediate: true});

const knownFacilities = computed(() => {
  if (!props.toilet) return [];
  return FACILITY_OPTIONS
      .map((item) => ({
        ...item,
        value: props.toilet?.facilities?.[item.key] ?? null,
      }))
      .filter((item) => item.value !== null);
});

function formatDate(ts?: number) {
  if (!ts || !Number.isFinite(ts)) return "未知";
  return new Date(ts).toLocaleDateString("zh-CN", {year: "numeric", month: "2-digit", day: "2-digit"});
}

function formatDateTime(ts?: number) {
  if (!ts || !Number.isFinite(ts)) return "未知";
  return new Date(ts).toLocaleString("zh-CN");
}

const freshnessWarning = computed(() => {
  const item = props.toilet;
  if (!item || item.audit.reviewed) return "";
  const refTs = item.audit.sourceUpdatedAt ?? item.audit.updatedAt;
  if (!refTs) return "该记录尚未经过人工核验，现场情况可能已有变化。";
  const ageDays = Math.floor((Date.now() - refTs) / 86_400_000);
  if (ageDays >= 365) {
    const years = (ageDays / 365).toFixed(1);
    return `数据源时间为 ${formatDate(refTs)}（距今约 ${years} 年），尚未人工核验，请以现场为准。`;
  }
  return "该记录为导入/采集数据，尚未经过人工核验。";
});
function formatBoolean(value: boolean | null | undefined, yes = "是", no = "否") {
  if (value === null || value === undefined) return "未知";
  return value ? yes : no;
}

function getKindLabel(kind: ToiletKind) {
  return TOILET_KIND_LABEL_MAP.get(kind) || kind;
}

function getRestrictionLabel(restriction: AccessRestriction) {
  return ACCESS_RESTRICTION_LABEL_MAP.get(restriction) || restriction;
}

function getBooleanTagType(value: boolean | null | undefined, positiveType = "success") {
  if (value === null || value === undefined) return "info";
  return value ? positiveType : "warning";
}

function formatAddress(item: ToiletPlace | null) {
  if (!item?.address) return "地址未知";
  return [
    item.address.country,
    item.address.province,
    item.address.city,
    item.address.description,
  ].filter(Boolean).join(" ") || "地址未知";
}
</script>

<template>
  <el-drawer
      :model-value="visible"
      class="detail-drawer"
      size="min(420px, 92vw)"
      direction="rtl"
      @update:model-value="emit('update:visible', $event)"
  >
    <template #header>
      <div>
        <h3 class="drawer-title">{{ toilet?.name || "卫生间详情" }}</h3>
        <p class="drawer-subtitle">{{ formatAddress(toilet) }}</p>
      </div>
    </template>

    <div v-if="toilet" class="detail-panel">
      <section class="detail-summary">
        <div class="tag-row">
          <el-tag v-for="kind in toilet.kinds" :key="kind" size="small">{{ getKindLabel(kind) }}</el-tag>
          <el-tag :type="toilet.isActive ? 'success' : 'danger'" size="small">
            {{ toilet.isActive ? "启用" : "停用" }}
          </el-tag>
          <el-tag :type="getBooleanTagType(toilet.accessibility.hasAccessibleToilet)" size="small">
            无障碍：{{ formatBoolean(toilet.accessibility.hasAccessibleToilet, "有", "无") }}
          </el-tag>
          <el-tag :type="toilet.audit.reviewed ? 'success' : 'warning'" size="small">
            {{ toilet.audit.reviewed ? "已 Review" : "待 Review" }}
          </el-tag>
          <el-tag v-if="distanceMeters !== null && distanceMeters !== undefined" type="primary" effect="plain" size="small">
            距你 {{ formatDistanceMeters(distanceMeters) }}
          </el-tag>
        </div>
        <p v-if="toilet.aliases?.length" class="aliases-line">
          别名：{{ toilet.aliases.join(" / ") }}
        </p>
      </section>

      <section class="quick-feedback-card">
        <div class="quick-feedback-header">
          <strong>路过 1 秒打卡 / 快速纠错</strong>
          <span>修改会保存到本地并可一键贡献给社区</span>
        </div>
        <div class="quick-feedback-primary">
          <el-button
              size="small"
              :type="toilet.audit.reviewed && toilet.isActive ? 'success' : 'primary'"
              @click="emit('quickPatch', toilet, {type: 'verify'})"
          >
            <el-icon><Check /></el-icon>
            {{ toilet.audit.reviewed && toilet.isActive ? "已确认可用" : "现场确认可用" }}
          </el-button>
          <el-button
              size="small"
              type="danger"
              plain
              @click="emit('quickPatch', toilet, {type: 'deprecate'})"
          >
            <el-icon><Close /></el-icon>
            {{ toilet.isActive ? "已拆除 / 找不到" : "已标停用" }}
          </el-button>
        </div>
        <div class="quick-feedback-chips">
          <button
              type="button"
              class="qf-chip"
              :class="{active: toilet.accessibility.hasAccessibleToilet === true}"
              @click="emit('quickPatch', toilet, {type: 'toggleAccessible'})"
          >
            {{ toilet.accessibility.hasAccessibleToilet === true ? "✓ 有无障碍" : "+ 标为有无障碍" }}
          </button>
          <button
              type="button"
              class="qf-chip"
              :class="{active: toilet.openingHours?.isAlwaysOpen === true}"
              @click="emit('quickPatch', toilet, {type: 'toggleAlwaysOpen'})"
          >
            {{ toilet.openingHours?.isAlwaysOpen === true ? "✓ 24小时" : "+ 标为24小时" }}
          </button>
          <button
              type="button"
              class="qf-chip"
              :class="{active: toilet.accessibility.isLocked === false}"
              @click="emit('quickPatch', toilet, {type: 'toggleUnlocked'})"
          >
            {{ toilet.accessibility.isLocked === false ? "✓ 未上锁" : "+ 标为未上锁" }}
          </button>
          <button
              type="button"
              class="qf-chip"
              :class="{active: toilet.facilities.parkingAllowed === true}"
              @click="emit('quickPatch', toilet, {type: 'toggleParking'})"
          >
            {{ toilet.facilities.parkingAllowed === true ? "✓ 可停车" : "+ 标为可停车" }}
          </button>
        </div>
      </section>

      <section v-if="toilet.media?.length" class="detail-section">
        <h4>现场照片（{{ toilet.media.length }}）</h4>
        <div class="detail-photos">
          <a
              v-for="photo in toilet.media"
              :key="photo.id"
              :href="resolvedPhotos[photo.url] || photo.url"
              target="_blank"
              rel="noopener noreferrer"
              class="detail-photo-item"
          >
            <img v-if="resolvedPhotos[photo.url]" :src="resolvedPhotos[photo.url]" :alt="photo.caption || '现场照片'"/>
          </a>
        </div>
      </section>

      <section class="detail-section">
        <h4>位置与通行</h4>
        <dl>
          <div>
            <dt>坐标</dt>
            <dd>{{ toilet.location.lat.toFixed(6) }}, {{ toilet.location.lon.toFixed(6) }}</dd>
          </div>
          <div>
            <dt>进入限制</dt>
            <dd>{{ getRestrictionLabel(toilet.access.restriction) }}</dd>
          </div>
          <div>
            <dt>开放时间</dt>
            <dd>
              {{ toilet.openingHours?.isAlwaysOpen === true ? "24 小时开放" : (toilet.openingHours?.text || "未知") }}
            </dd>
          </div>
          <div v-if="toilet.access.notes">
            <dt>通行备注</dt>
            <dd>{{ toilet.access.notes }}</dd>
          </div>
        </dl>
      </section>

      <section class="detail-section">
        <h4>无障碍信息</h4>
        <dl>
          <div>
            <dt>无障碍卫生间</dt>
            <dd>{{ formatBoolean(toilet.accessibility.hasAccessibleToilet, "有", "无") }}</dd>
          </div>
          <div>
            <dt>单独隔间</dt>
            <dd>{{ formatBoolean(toilet.accessibility.isSeparateStall) }}</dd>
          </div>
          <div>
            <dt>是否上锁</dt>
            <dd>{{ formatBoolean(toilet.accessibility.isLocked) }}</dd>
          </div>
          <div v-if="toilet.accessibility.unlockMethod">
            <dt>解锁方式</dt>
            <dd>{{ toilet.accessibility.unlockMethod }}</dd>
          </div>
          <div v-if="toilet.accessibility.notes">
            <dt>无障碍备注</dt>
            <dd>{{ toilet.accessibility.notes }}</dd>
          </div>
        </dl>
      </section>

      <section class="detail-section">
        <h4>设施情况</h4>
        <div v-if="knownFacilities.length > 0" class="tag-row">
          <el-tag
              v-for="item in knownFacilities"
              :key="item.key"
              size="small"
              :type="item.value ? 'success' : 'info'"
              :effect="item.value ? 'light' : 'plain'"
          >
            {{ item.value ? "✓ " : "✕ " }}{{ item.label }}
          </el-tag>
        </div>
        <p v-else class="muted-text">暂无详细设施记录，欢迎现场编辑补充。</p>
      </section>

      <section v-if="toilet.observations?.length" class="detail-section">
        <h4>现场观察（{{ toilet.observations.length }}）</h4>
        <ul class="observation-list">
          <li v-for="obs in toilet.observations" :key="obs.id">
            <p>{{ obs.text }}</p>
            <span>{{ new Date(obs.createdAt).toLocaleDateString() }}</span>
          </li>
        </ul>
      </section>

      <section class="detail-section">
        <h4>数据时效与来源</h4>
        <el-alert
            v-if="freshnessWarning"
            :title="freshnessWarning"
            type="warning"
            show-icon
            :closable="false"
            style="margin-bottom: 10px;"
        />
        <dl>
          <div>
            <dt>人工核验</dt>
            <dd>
              <el-tag :type="toilet.audit.reviewed ? 'success' : 'warning'" size="small">
                {{ toilet.audit.reviewed ? "已人工核验" : "未核验" }}
              </el-tag>
            </dd>
          </div>
          <div v-if="toilet.audit.sourceUpdatedAt">
            <dt>数据源时间</dt>
            <dd>{{ formatDate(toilet.audit.sourceUpdatedAt) }}</dd>
          </div>
          <div v-if="toilet.audit.importedAt">
            <dt>导入时间</dt>
            <dd>{{ formatDateTime(toilet.audit.importedAt) }}</dd>
          </div>
          <div>
            <dt>最近更新</dt>
            <dd>{{ formatDateTime(toilet.audit.updatedAt) }}</dd>
          </div>
          <div v-if="toilet.audit.source">
            <dt>数据来源</dt>
            <dd>{{ toilet.audit.source }}</dd>
          </div>
        </dl>
      </section>

      <div class="drawer-actions">
        <el-dropdown split-button type="success" @click="emit('navigate', toilet)">
          <el-icon><Position /></el-icon>
          前往
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item
                  v-for="item in NAVIGATION_PROVIDER_OPTIONS"
                  :key="item.value"
                  @click="emit('navigate', toilet, item.value)"
              >
                {{ item.label }}
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <el-button type="primary" @click="emit('edit', toilet)">
          <el-icon><Edit /></el-icon>
          编辑
        </el-button>
      </div>
    </div>
  </el-drawer>
</template>

<style scoped>
.drawer-title {
  margin: 0;
  font-size: 17px;
}

.drawer-subtitle {
  margin: 4px 0 0;
  color: var(--itp-text-muted);
  font-size: 12px;
}

.detail-panel {
  display: grid;
  gap: 16px;
}

.tag-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.aliases-line {
  margin: 8px 0 0;
  color: var(--itp-text-muted);
  font-size: 12px;
}

.detail-section h4 {
  margin: 0 0 8px;
  font-size: 14px;
}

.detail-section dl {
  display: grid;
  gap: 6px;
  margin: 0;
}

.detail-section dl > div {
  display: grid;
  grid-template-columns: 86px minmax(0, 1fr);
  gap: 8px;
  font-size: 13px;
}

.detail-section dt {
  color: var(--itp-text-muted);
}

.detail-section dd {
  margin: 0;
  word-break: break-word;
}

.muted-text {
  margin: 0;
  color: var(--itp-text-muted);
  font-size: 13px;
}

.observation-list {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.observation-list li {
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--itp-surface-soft);
  font-size: 13px;
}

.observation-list p {
  margin: 0 0 4px;
}

.observation-list span {
  color: var(--itp-text-muted);
  font-size: 11px;
}

.drawer-actions {
  position: sticky;
  bottom: 0;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--itp-border);
  background: var(--el-bg-color);
}

.quick-feedback-card {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--itp-border);
  border-radius: 8px;
  background: var(--itp-surface-soft);
}

.quick-feedback-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
}

.quick-feedback-header span {
  color: var(--itp-text-muted);
  font-size: 11px;
}

.quick-feedback-primary,
.quick-feedback-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.qf-chip {
  padding: 3px 9px;
  border: 1px solid var(--itp-border-strong);
  border-radius: 999px;
  background: var(--itp-surface);
  color: var(--itp-text-muted);
  font-size: 11px;
  cursor: pointer;
}

.qf-chip.active {
  border-color: #16a34a;
  background: rgba(22, 163, 74, 0.12);
  color: #15803d;
  font-weight: 600;
}

.detail-photos {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.detail-photo-item {
  display: block;
  width: 96px;
  height: 96px;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--itp-border);
}

.detail-photo-item img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
