<script lang="ts" setup>
import {computed, nextTick, ref, watch} from "vue";
import {Aim, Camera, Close, Edit, Location, MagicStick, Microphone, WarningFilled} from "@element-plus/icons-vue";
import {ElMessage} from "element-plus";
import {
  ACCESS_RESTRICTION_OPTIONS,
  CAPTURE_PRESETS,
  FACILITY_OPTIONS,
  TOILET_KIND_OPTIONS,
  type CapturePreset,
  type FacilityKey,
  type ToiletPlace,
} from "@/domain/toilet/v6";
import {findNearbyToilets, formatDistanceMeters} from "@/domain/geo/distance";
import {reverseGeocode} from "@/domain/geo/reverseGeocode";
import {processCaptureImage, resolveMediaUrl} from "@/domain/media/imageProcessor";
import {useGeoLocation} from "@/composables/useGeoLocation";
import {useVoiceInput} from "@/composables/useVoiceInput";
import {useToiletDatasetStore} from "@/stores/toiletDatasetStore";
import {useWorkspaceStore} from "@/stores/workspaceStore";
import type {ToiletDraft} from "@/composables/useToiletDraft";
import ToiletMap from "@/components/map/ToiletMap.vue";

const props = withDefaults(defineProps<{
  draft: ToiletDraft;
  mode: "create" | "edit";
  compact?: boolean;
  excludeDuplicateId?: string;
  hasCapturedLocation?: boolean;
  applyPreset: (preset: CapturePreset) => void;
  applyNaturalText: (text: string) => string[];
  cycleFacility: (key: FacilityKey) => void;
}>(), {
  compact: false,
  excludeDuplicateId: "",
  hasCapturedLocation: true,
});

const emit = defineEmits<{
  locationCaptured: [];
}>();

const dataset = useToiletDatasetStore();
const workspace = useWorkspaceStore();
const {isLocating, locate} = useGeoLocation();
const voice = useVoiceInput();

const mapRef = ref<InstanceType<typeof ToiletMap> | null>(null);
const crosshairPick = ref(false);
const naturalInput = ref("");
const isGeocoding = ref(false);
const isProcessingPhoto = ref(false);
const resolvedMediaUrls = ref<Record<string, string>>({});
let geocodeToken = 0;

async function syncMediaPreviews() {
  const next: Record<string, string> = {...resolvedMediaUrls.value};
  for (const item of props.draft.media) {
    if (!next[item.url]) {
      const resolved = await resolveMediaUrl(item.url);
      if (resolved) next[item.url] = resolved;
    }
  }
  resolvedMediaUrls.value = next;
}

watch(() => props.draft.media.map((m) => m.url).join("|"), () => {
  void syncMediaPreviews();
}, {immediate: true});

async function handlePhotoUpload(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files || []);
  if (files.length === 0) return;
  isProcessingPhoto.value = true;
  try {
    let added = 0;
    for (const file of files.slice(0, 6)) {
      const processed = await processCaptureImage(file);
      if (!props.draft.media.some((m) => m.id === processed.asset.id)) {
        props.draft.media.push(processed.asset);
        added += 1;
      }
    }
    await syncMediaPreviews();
    if (added > 0) ElMessage.success(`已压缩并离线暂存 ${added} 张现场照片（已剥离 EXIF）`);
  } catch {
    ElMessage.error("照片处理失败，请重试");
  } finally {
    isProcessingPhoto.value = false;
    input.value = "";
  }
}

function removePhoto(index: number) {
  props.draft.media.splice(index, 1);
}

function toggleVoiceInput() {
  if (voice.isListening.value) {
    voice.stop();
    return;
  }
  const started = voice.start({
    onInterim(text) {
      naturalInput.value = text;
    },
    onFinal(text) {
      naturalInput.value = text;
      handleApplyNaturalInput();
    },
  });
  if (!started && voice.errorMessage.value) {
    ElMessage.warning(voice.errorMessage.value);
  }
}

const nearbyDuplicates = computed(() => {
  if (!props.hasCapturedLocation && props.mode === "create") return [];
  return findNearbyToilets(
      {lat: Number(props.draft.lat), lon: Number(props.draft.lon)},
      dataset.toilets,
      100,
      props.excludeDuplicateId || undefined,
      3
  );
});

async function refreshMap(focus = true) {
  await nextTick();
  const lat = Number(props.draft.lat);
  const lon = Number(props.draft.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  mapRef.value?.setPoints([{
    lat,
    lon,
    kinds: props.draft.kinds,
    hasAccessible: props.draft.hasAccessibleToilet,
    reviewed: props.draft.reviewed,
  }]);
  mapRef.value?.setUserLocation(props.hasCapturedLocation ? {
    lat,
    lon,
    accuracy: props.draft.accuracy,
  } : null);
  if (focus) mapRef.value?.focusPoint(lon, lat);
}

function triggerAsyncReverseGeocode(lat: number, lon: number, overwriteExisting = false) {
  const token = ++geocodeToken;
  isGeocoding.value = true;
  void reverseGeocode(lat, lon)
      .then((address) => {
        if (token !== geocodeToken || !address) return;
        if (overwriteExisting || !props.draft.country) props.draft.country = address.country || props.draft.country;
        if (overwriteExisting || !props.draft.province) props.draft.province = address.province || props.draft.province;
        if (overwriteExisting || !props.draft.city) props.draft.city = address.city || props.draft.city;
        if (overwriteExisting || !props.draft.description) props.draft.description = address.description || props.draft.description;
      })
      .catch(() => undefined)
      .finally(() => {
        if (token === geocodeToken) isGeocoding.value = false;
      });
}

function handleMapCoordinateChange(location: { lon: number; lat: number }) {
  props.draft.lat = location.lat;
  props.draft.lon = location.lon;
  emit("locationCaptured");
  triggerAsyncReverseGeocode(location.lat, location.lon, false);
}

async function locateCurrentPosition(updateCoordinates = true) {
  const location = await locate({
    forceRefresh: true,
    timeout: 12_000,
    reason: props.mode === "create" ? "采集定位" : "编辑定位",
  });
  if (!location) return;
  mapRef.value?.setUserLocation(location);
  if (updateCoordinates) {
    props.draft.lat = location.lat;
    props.draft.lon = location.lon;
    props.draft.accuracy = location.accuracy;
    emit("locationCaptured");
    void refreshMap(true);
    ElMessage.success("已填入当前位置，正在后台反查地址");
    triggerAsyncReverseGeocode(location.lat, location.lon, true);
  }
}

function handleApplyNaturalInput() {
  const text = naturalInput.value.trim();
  if (!text) return;
  const matched = props.applyNaturalText(text);
  if (matched.length === 0) {
    ElMessage.info("未识别出结构化字段，可继续手动勾选");
    return;
  }
  ElMessage.success(`已预填：${matched.join("、")}`);
}

function handleApplyPreset(preset: CapturePreset) {
  props.applyPreset(preset);
  ElMessage.success(`已套用「${preset.label}」预设`);
}

function switchToEditDuplicate(toilet: ToiletPlace) {
  workspace.editToilet(toilet);
}

function getFacilityStateClass(value: boolean | null) {
  if (value === true) return "is-yes";
  if (value === false) return "is-no";
  return "is-unknown";
}

function getFacilityStatePrefix(value: boolean | null) {
  if (value === true) return "✓ ";
  if (value === false) return "✕ ";
  return "";
}

watch(
    [() => props.draft.lat, () => props.draft.lon, () => props.draft.kinds, () => props.compact],
    () => void refreshMap(false),
    {deep: true, flush: "post"}
);

defineExpose({
  refreshMap,
  locateCurrentPosition,
  triggerAsyncReverseGeocode,
});
</script>

<template>
  <div class="editor-form-root">
    <!-- One-line natural language prefill & presets -->
    <section v-if="mode === 'create'" class="assist-bar">
      <div class="nl-input-row">
        <el-input
            v-model="naturalInput"
            clearable
            placeholder="一句话预填，例如：万象城B1女厕 有无障碍 服务台拿钥匙 24小时 可停车"
            @keyup.enter="handleApplyNaturalInput"
        >
          <template #prefix>
            <el-icon><MagicStick /></el-icon>
          </template>
        </el-input>
        <el-button
            v-if="voice.isSupported"
            :type="voice.isListening.value ? 'danger' : 'default'"
            plain
            :title="voice.isListening.value ? '点击停止语音识别' : '语音口述自动预填'"
            @click="toggleVoiceInput"
        >
          <el-icon><Microphone /></el-icon>
          {{ voice.isListening.value ? '聆听中…' : '语音' }}
        </el-button>
        <el-button type="primary" plain :disabled="!naturalInput.trim()" @click="handleApplyNaturalInput">
          智能预填
        </el-button>
      </div>
      <div class="preset-row">
        <span class="preset-label">场景预设：</span>
        <el-tooltip v-for="preset in CAPTURE_PRESETS" :key="preset.id" :content="preset.description" placement="top">
          <el-button size="small" round @click="handleApplyPreset(preset)">
            {{ preset.label }}
          </el-button>
        </el-tooltip>
      </div>
    </section>

    <!-- Nearby duplicate warning -->
    <section v-if="nearbyDuplicates.length > 0" class="duplicate-alert">
      <div class="duplicate-header">
        <el-icon><WarningFilled /></el-icon>
        <strong>附近 100 米内已有 {{ nearbyDuplicates.length }} 条记录，请确认是否重复</strong>
      </div>
      <div class="duplicate-list">
        <div v-for="match in nearbyDuplicates" :key="match.toilet.id" class="duplicate-item">
          <div class="duplicate-meta">
            <span>{{ match.toilet.name }}</span>
            <el-tag size="small" type="warning" effect="plain">{{ formatDistanceMeters(match.distanceMeters) }}</el-tag>
          </div>
          <el-button size="small" type="primary" link @click="switchToEditDuplicate(match.toilet)">
            <el-icon><Edit /></el-icon>
            改为编辑
          </el-button>
        </div>
      </div>
    </section>

    <!-- Location & map picker -->
    <section class="location-card" :class="{'is-ready': hasCapturedLocation}">
      <div class="location-card-top">
        <div>
          <strong>{{ hasCapturedLocation ? '位置坐标' : '第一步：定位或在地图选点' }}</strong>
          <p class="location-sub">
            <span>{{ draft.lat.toFixed(6) }}, {{ draft.lon.toFixed(6) }}</span>
            <span v-if="draft.city || draft.province || draft.description">
              · {{ [draft.province, draft.city, draft.description].filter(Boolean).join(" ") }}
            </span>
            <span v-if="isGeocoding">（反查地址中…）</span>
          </p>
        </div>
        <div class="location-actions">
          <el-button
              size="small"
              :type="crosshairPick ? 'warning' : 'default'"
              plain
              @click="crosshairPick = !crosshairPick"
          >
            <el-icon><Aim /></el-icon>
            {{ crosshairPick ? '准星选点中' : '准星选点' }}
          </el-button>
          <el-button type="primary" :loading="isLocating" @click="locateCurrentPosition(true)">
            <el-icon><Location /></el-icon>
            {{ hasCapturedLocation ? '重新定位' : '使用当前位置' }}
          </el-button>
        </div>
      </div>
      <div class="editor-map-canvas" :class="{'is-compact': compact}">
        <toilet-map
            ref="mapRef"
            basemap-style="mono"
            editable-marker
            :crosshair-pick="crosshairPick"
            :cluster-points="false"
            @coordinate-change="handleMapCoordinateChange"
        />
      </div>
      <p class="map-hint">
        {{ crosshairPick ? "拖动地图使中心红针指向目标位置即可选点。" : "点击地图任意位置或拖动红色大头钉即可精确调整坐标。" }}
      </p>
    </section>

    <el-form label-position="top" class="editor-fields">
      <!-- Core fields (shown in both compact and full modes) -->
      <div class="field-grid">
        <el-form-item :label="compact ? '名称或一句话描述' : '名称'">
          <el-input v-model="draft.name" placeholder="例如：静安寺站 B1 客服中心旁"/>
        </el-form-item>
        <el-form-item v-if="!compact" label="别名 / 俗称（逗号分隔，方便搜索）">
          <el-input v-model="draft.aliasesText" placeholder="例如：万象城南门厕所，1号口公厕"/>
        </el-form-item>
        <el-form-item label="进入限制">
          <el-select v-model="draft.restriction">
            <el-option v-for="item in ACCESS_RESTRICTION_OPTIONS" :key="item.value" :label="item.label" :value="item.value"/>
          </el-select>
        </el-form-item>
        <el-form-item label="24 小时开放">
          <el-radio-group v-model="draft.isAlwaysOpen">
            <el-radio-button :value="null">未知</el-radio-button>
            <el-radio-button :value="true">是</el-radio-button>
            <el-radio-button :value="false">否</el-radio-button>
          </el-radio-group>
        </el-form-item>
      </div>

      <el-form-item label="卫生间类型">
        <el-checkbox-group v-model="draft.kinds" class="kind-checkbox-group">
          <el-checkbox-button v-for="item in TOILET_KIND_OPTIONS" :key="item.value" :value="item.value">
            {{ item.label }}
          </el-checkbox-button>
        </el-checkbox-group>
      </el-form-item>

      <!-- Accessibility quick row -->
      <div class="field-grid tri-grid">
        <el-form-item label="无障碍卫生间">
          <el-radio-group v-model="draft.hasAccessibleToilet">
            <el-radio-button :value="null">未知</el-radio-button>
            <el-radio-button :value="true">有</el-radio-button>
            <el-radio-button :value="false">无</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="单独隔间">
          <el-radio-group v-model="draft.isSeparateStall">
            <el-radio-button :value="null">未知</el-radio-button>
            <el-radio-button :value="true">是</el-radio-button>
            <el-radio-button :value="false">否</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="是否上锁">
          <el-radio-group v-model="draft.isLocked">
            <el-radio-button :value="null">未知</el-radio-button>
            <el-radio-button :value="true">是</el-radio-button>
            <el-radio-button :value="false">否</el-radio-button>
          </el-radio-group>
        </el-form-item>
      </div>

      <!-- Tri-state interactive facility chips -->
      <el-form-item label="设施情况（点击循环切换：未知 → 有 → 无）">
        <div class="facility-chips">
          <button
              v-for="facility in FACILITY_OPTIONS"
              :key="facility.key"
              type="button"
              class="facility-chip"
              :class="getFacilityStateClass(draft.facilities[facility.key])"
              @click="cycleFacility(facility.key)"
          >
            {{ getFacilityStatePrefix(draft.facilities[facility.key]) }}{{ facility.shortLabel }}
          </button>
        </div>
      </el-form-item>

      <!-- Photo capture & offline preview (useful in both quick capture and Review/Edit) -->
      <el-form-item label="现场照片草稿（端侧压缩为 WebP 并清除 EXIF，离线存 IndexedDB，方便 Review 看图补全）">
        <div class="photo-strip">
          <label class="photo-upload-btn" :class="{disabled: isProcessingPhoto}">
            <el-icon><Camera /></el-icon>
            <span>{{ isProcessingPhoto ? '压缩中…' : '拍照 / 选图' }}</span>
            <input
                type="file"
                accept="image/*"
                capture="environment"
                multiple
                :disabled="isProcessingPhoto"
                @change="handlePhotoUpload"
            />
          </label>
          <div v-for="(item, idx) in draft.media" :key="item.id" class="photo-thumb">
            <img v-if="resolvedMediaUrls[item.url]" :src="resolvedMediaUrls[item.url]" :alt="item.caption || '现场照片'"/>
            <span v-else class="photo-placeholder">加载中</span>
            <button type="button" class="photo-remove" title="移除照片" @click="removePhoto(idx)">
              <el-icon><Close /></el-icon>
            </button>
          </div>
        </div>
      </el-form-item>

      <!-- Full mode extra sections -->
      <template v-if="!compact">
        <div class="field-grid">
          <el-form-item label="状态">
            <el-switch v-model="draft.isActive" active-text="启用" inactive-text="停用"/>
          </el-form-item>
          <el-form-item v-if="mode === 'edit'" label="人工 Review">
            <el-switch v-model="draft.reviewed" active-text="已确认" inactive-text="未确认"/>
          </el-form-item>
          <el-form-item label="纬度">
            <el-input-number v-model="draft.lat" :precision="6" :step="0.0001" controls-position="right"/>
          </el-form-item>
          <el-form-item label="经度">
            <el-input-number v-model="draft.lon" :precision="6" :step="0.0001" controls-position="right"/>
          </el-form-item>
        </div>

        <div class="field-grid">
          <el-form-item label="国家">
            <el-input v-model="draft.country" placeholder="例如：中国"/>
          </el-form-item>
          <el-form-item label="省份">
            <el-input v-model="draft.province" placeholder="例如：上海市"/>
          </el-form-item>
          <el-form-item label="城市">
            <el-input v-model="draft.city" placeholder="例如：上海市"/>
          </el-form-item>
          <el-form-item label="位置描述">
            <el-input v-model="draft.description" placeholder="例如：一楼服务台右侧通道"/>
          </el-form-item>
        </div>

        <div class="field-grid">
          <el-form-item label="开放时间说明">
            <el-input v-model="draft.openingText" placeholder="例如：每日 08:00-22:00"/>
          </el-form-item>
          <el-form-item label="解锁方式">
            <el-input v-model="draft.unlockMethod" placeholder="例如：联系服务台 / 刷卡"/>
          </el-form-item>
        </div>

        <div class="field-grid">
          <el-form-item label="通行备注">
            <el-input v-model="draft.accessNotes" type="textarea" :rows="2"/>
          </el-form-item>
          <el-form-item label="无障碍备注">
            <el-input v-model="draft.accessibilityNotes" type="textarea" :rows="2"/>
          </el-form-item>
        </div>

        <el-form-item label="新增现场观察 / 备注（可选）">
          <el-input v-model="draft.newObservationText" placeholder="例如：现场实测轮椅可顺畅进入，地面较干爽"/>
        </el-form-item>
      </template>

      <slot name="actions"/>
    </el-form>
  </div>
</template>

<style scoped>
.editor-form-root {
  display: grid;
  gap: 14px;
}

.assist-bar {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--itp-border);
  border-radius: 8px;
  background: var(--itp-surface-soft);
}

.nl-input-row {
  display: flex;
  gap: 8px;
}

.preset-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.preset-label {
  color: var(--itp-text-muted);
  font-size: 12px;
}

.duplicate-alert {
  padding: 12px 14px;
  border: 1px solid rgba(230, 162, 60, 0.5);
  border-radius: 8px;
  background: rgba(230, 162, 60, 0.1);
}

.duplicate-header {
  display: flex;
  align-items: center;
  gap: 6px;
  color: #b45309;
  font-size: 13px;
}

.duplicate-list {
  display: grid;
  gap: 6px;
  margin-top: 8px;
}

.duplicate-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 10px;
  border-radius: 6px;
  background: var(--itp-surface);
  font-size: 13px;
}

.duplicate-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.location-card {
  display: grid;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--itp-border);
  border-radius: 8px;
  background: var(--itp-surface);
}

.location-card.is-ready {
  border-color: rgba(21, 128, 61, 0.35);
}

.location-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.location-sub {
  margin: 4px 0 0;
  color: var(--itp-text-muted);
  font-size: 12px;
}

.location-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.editor-map-canvas {
  height: 280px;
  overflow: hidden;
  border-radius: 8px;
}

.editor-map-canvas.is-compact {
  height: 220px;
}

.editor-map-canvas :deep(.map-shell),
.editor-map-canvas :deep(.map-container) {
  min-height: 220px;
}

.map-hint {
  margin: 0;
  color: var(--itp-text-muted);
  font-size: 12px;
}

.editor-fields {
  padding: 14px;
  border: 1px solid var(--itp-border);
  border-radius: 8px;
  background: var(--itp-surface);
}

.field-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.tri-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.kind-checkbox-group {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.facility-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.facility-chip {
  padding: 5px 11px;
  border: 1px solid var(--itp-border-strong);
  border-radius: 999px;
  background: var(--itp-surface-soft);
  color: var(--itp-text-muted);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.facility-chip.is-yes {
  border-color: #16a34a;
  background: rgba(22, 163, 74, 0.14);
  color: #15803d;
  font-weight: 600;
}

.facility-chip.is-no {
  border-color: #dc2626;
  background: rgba(220, 38, 38, 0.1);
  color: #b91c1c;
  text-decoration: line-through;
}

.photo-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.photo-upload-btn {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 84px;
  height: 84px;
  border: 1px dashed var(--itp-border-strong);
  border-radius: 8px;
  background: var(--itp-surface-soft);
  color: var(--itp-text-muted);
  font-size: 11px;
  cursor: pointer;
}

.photo-upload-btn:hover {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
}

.photo-upload-btn input {
  display: none;
}

.photo-thumb {
  position: relative;
  width: 84px;
  height: 84px;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--itp-border);
  background: var(--itp-surface-soft);
}

.photo-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.photo-placeholder {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  font-size: 11px;
  color: var(--itp-text-muted);
}

.photo-remove {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 50%;
  background: rgba(15, 23, 42, 0.72);
  color: #fff;
  cursor: pointer;
  padding: 0;
}

@media (max-width: 760px) {
  .field-grid,
  .tri-grid {
    grid-template-columns: 1fr;
  }

  .nl-input-row {
    flex-direction: column;
  }
}
</style>
