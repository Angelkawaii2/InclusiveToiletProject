<script lang="ts" setup>
import {computed, onMounted, ref, watch} from "vue";
import {Check, Delete, Download, RefreshLeft} from "@element-plus/icons-vue";
import {ElMessage, ElNotification} from "element-plus";
import {buildLocalExportBundle, createLocalExportFilename} from "@/domain/toilet/v6";
import {getCurrentLocationCache} from "@/domain/geo/currentLocation";
import {queueOfflineGeocode} from "@/domain/geo/offlineGeocodeQueue";
import {useLocalToiletCacheStore} from "@/stores/localToiletCacheStore";
import {useToiletDatasetStore} from "@/stores/toiletDatasetStore";
import {useWorkspaceStore} from "@/stores/workspaceStore";
import {downloadJsonFile} from "@/Utils/downloadJson";
import {useToiletDraft} from "@/composables/useToiletDraft";
import ToiletEditorForm from "@/components/toilet/ToiletEditorForm.vue";

const localCache = useLocalToiletCacheStore();
const dataset = useToiletDatasetStore();
const workspace = useWorkspaceStore();

const captureMode = ref<"quick" | "full">("quick");
const hasCapturedLocation = ref(false);
const editorRef = ref<InstanceType<typeof ToiletEditorForm> | null>(null);

const {
  draft,
  resetForCreate,
  rememberCaptureDefaults,
  applyPreset,
  applyNaturalText,
  cycleFacility,
  toNewRecord,
} = useToiletDraft();

const previewRecord = computed(() => toNewRecord({
  reviewed: captureMode.value === "full",
  source: captureMode.value === "quick" ? "local-quick-capture" : "local-create-form",
}));

function applyInitialLocation() {
  if (workspace.captureInitialCoords) {
    draft.lat = workspace.captureInitialCoords.lat;
    draft.lon = workspace.captureInitialCoords.lon;
    draft.accuracy = null;
    hasCapturedLocation.value = true;
    editorRef.value?.triggerAsyncReverseGeocode(draft.lat, draft.lon, true);
    void editorRef.value?.refreshMap(true);
    return;
  }
  const cached = getCurrentLocationCache();
  if (cached) {
    draft.lat = cached.lat;
    draft.lon = cached.lon;
    draft.accuracy = cached.accuracy;
    hasCapturedLocation.value = true;
    editorRef.value?.triggerAsyncReverseGeocode(draft.lat, draft.lon, false);
    void editorRef.value?.refreshMap(true);
  }
}

onMounted(() => {
  applyInitialLocation();
});

watch(() => workspace.captureInitialCoords, (coords) => {
  if (!coords) return;
  applyInitialLocation();
});

function handleReset() {
  resetForCreate();
  hasCapturedLocation.value = false;
  applyInitialLocation();
}

function saveRecordToBrowser() {
  if (captureMode.value === "quick" && !hasCapturedLocation.value) {
    ElNotification({
      title: "尚未保存",
      message: "请先定位或在地图点击选点，避免保存到默认坐标",
      type: "warning",
      duration: 4500,
    });
    return;
  }
  const record = toNewRecord({
    reviewed: captureMode.value === "full",
    source: captureMode.value === "quick" ? "local-quick-capture" : "local-create-form",
  });
  if (!localCache.addToilet(record, {origin: "localCreate", changeKind: "none"})) {
    ElNotification({
      title: "保存失败",
      message: localCache.storageError || "无法保存到浏览器缓存，请检查存储空间后重试",
      type: "error",
      duration: 0,
    });
    return;
  }
  // Sync immediately into active dataset so the new point shows up on the homepage map & list
  dataset.updateToilet(record);
  dataset.updateRecordOrigin(record.id, "localCreate");
  if (!record.address?.description) {
    void queueOfflineGeocode(record.id, record.location.lat, record.location.lon);
  }
  workspace.selectToilet(record);
  rememberCaptureDefaults();
  handleReset();
  ElNotification({
    title: "保存成功",
    message: `已保存为${record.audit.reviewed ? "正式记录" : "待 Review 草稿"}并实时同步到地图，当前缓存 ${localCache.count} 条`,
    type: "success",
    duration: 4500,
  });
}

function downloadRecord() {
  const record = toNewRecord({reviewed: true, source: "local-create-form"});
  downloadJsonFile(record, `${record.id}.json`);
  rememberCaptureDefaults();
  handleReset();
  ElMessage.success("记录已导出，表单已重置");
}

function downloadCachedRecords() {
  if (localCache.count === 0) {
    ElMessage.warning("浏览器缓存中还没有记录");
    return;
  }
  downloadJsonFile(buildLocalExportBundle(localCache.toilets), createLocalExportFilename());
  ElMessage.success(`已聚合导出 ${localCache.count} 条缓存记录`);
}

function clearCachedRecords() {
  localCache.clear();
  ElMessage.success("已清空浏览器缓存记录");
}
</script>

<template>
  <section class="workspace-page capture-page">
    <div class="capture-topbar">
      <el-segmented v-model="captureMode" :options="[
        {label: '快速采集（10-15秒）', value: 'quick'},
        {label: '完整采集', value: 'full'}
      ]"/>
      <div class="topbar-actions">
        <el-tag :type="captureMode === 'quick' ? 'warning' : 'success'" effect="plain">
          {{ captureMode === 'quick' ? '保存后待 Review' : '保存即已核验' }}
        </el-tag>
        <el-button type="danger" plain size="small" @click="handleReset">
          <el-icon><RefreshLeft /></el-icon>
          重置
        </el-button>
      </div>
    </div>

    <div class="capture-body" :class="{'with-preview': captureMode === 'full'}">
      <toilet-editor-form
          ref="editorRef"
          :draft="draft"
          mode="create"
          :compact="captureMode === 'quick'"
          :has-captured-location="hasCapturedLocation"
          :apply-preset="applyPreset"
          :apply-natural-text="applyNaturalText"
          :cycle-facility="cycleFacility"
          @location-captured="hasCapturedLocation = true"
      >
        <template #actions>
          <div class="capture-save-bar">
            <span class="cache-hint">已缓存 {{ localCache.count }} 条，保存后会立即显示在首页地图</span>
            <div class="save-buttons">
              <el-button v-if="captureMode === 'full'" type="primary" plain @click="downloadRecord">
                <el-icon><Download /></el-icon>
                仅导出 JSON
              </el-button>
              <el-button
                  type="success"
                  size="large"
                  :disabled="captureMode === 'quick' && !hasCapturedLocation"
                  @click="saveRecordToBrowser"
              >
                <el-icon><Check /></el-icon>
                {{ captureMode === 'quick' ? '保存并继续采集' : '保存到浏览器缓存' }}
              </el-button>
            </div>
          </div>

          <div v-if="captureMode === 'full'" class="cache-toolbar">
            <span>缓存管理：{{ localCache.count }} 条</span>
            <div class="cache-toolbar-actions">
              <el-button size="small" :disabled="localCache.count === 0" @click="downloadCachedRecords">
                <el-icon><Download /></el-icon>
                批量导出缓存
              </el-button>
              <el-button size="small" :disabled="localCache.count === 0" type="danger" plain @click="clearCachedRecords">
                <el-icon><Delete /></el-icon>
                清空缓存
              </el-button>
            </div>
          </div>
        </template>
      </toilet-editor-form>

      <aside v-if="captureMode === 'full'" class="preview-panel">
        <h3>v6 实时预览</h3>
        <pre>{{ JSON.stringify(previewRecord, null, 2) }}</pre>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.capture-page {
  display: grid;
  gap: 14px;
}

.capture-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.capture-body {
  display: grid;
  gap: 16px;
}

.capture-body.with-preview {
  grid-template-columns: minmax(0, 1fr) 320px;
}

.capture-save-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding-top: 12px;
  border-top: 1px solid var(--itp-border);
}

.cache-hint {
  color: var(--itp-text-muted);
  font-size: 13px;
}

.save-buttons {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.cache-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px dashed var(--itp-border);
  color: var(--itp-text-muted);
  font-size: 13px;
}

.cache-toolbar-actions {
  display: flex;
  gap: 8px;
}

.preview-panel {
  align-self: start;
  padding: 14px;
  border: 1px solid var(--itp-border);
  border-radius: 8px;
  background: var(--itp-surface-soft);
}

.preview-panel h3 {
  margin: 0 0 10px;
  font-size: 15px;
}

.preview-panel pre {
  max-height: 540px;
  margin: 0;
  padding: 10px;
  overflow: auto;
  border-radius: 6px;
  background: var(--itp-surface);
  font-size: 12px;
  line-height: 1.45;
}

@media (max-width: 980px) {
  .capture-body.with-preview {
    grid-template-columns: 1fr;
  }
}
</style>
