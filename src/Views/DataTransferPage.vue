<script lang="ts" setup>
import {computed, ref} from "vue";
import {Check, CopyDocument, Download, Promotion, UploadFilled} from "@element-plus/icons-vue";
import {ElMessage, ElNotification} from "element-plus";
import {
  analyzeImportPayload,
  applyFieldMerge,
  buildDeltaBundle,
  buildGitHubIssueUrl,
  buildLocalExportBundle,
  createDeltaFilename,
  createLocalExportFilename,
  generateContributionMarkdown,
  type ImportPreviewItem,
  type ImportPreviewReport,
  type ToiletPlace,
} from "@/domain/toilet/v6";
import {downloadJsonFile} from "@/Utils/downloadJson";
import {useLocalToiletCacheStore} from "@/stores/localToiletCacheStore";
import {useToiletDatasetStore} from "@/stores/toiletDatasetStore";
import {useSettingStore} from "@/stores/settingsStore";
import type {RecordChangeKind, RecordOrigin} from "@/domain/toilet/recordState";

type ExportScope = "all" | "selected";
type ChangeFilter = "all" | RecordChangeKind;
type OriginFilter = "all" | RecordOrigin;

interface ExportRow {
  record: ToiletPlace;
  origin: RecordOrigin;
  changeKind: RecordChangeKind;
}

const dataset = useToiletDatasetStore();
const localCache = useLocalToiletCacheStore();
const settings = useSettingStore();

const exportScope = ref<ExportScope>("all");
const changeFilter = ref<ChangeFilter>("modified");
const originFilter = ref<OriginFilter>("all");
const dateRange = ref<[Date, Date] | null>(null);
const selectedIds = ref<string[]>([]);
const importInput = ref<HTMLInputElement | null>(null);
const isImporting = ref(false);
const MAX_VISIBLE_ROWS = 80;

// Collaboration / Delta contribution state
const contributorName = ref("");
const contributorNote = ref("");
const isSubmittingPr = ref(false);

// Dry-run import preview state
const previewDialogVisible = ref(false);
const previewReport = ref<ImportPreviewReport | null>(null);

const deltaBundle = computed(() => {
  const entries = localCache.entries.map((entry) => ({
    toilet: entry.toilet,
    origin: entry.sync.origin,
    baseUpdatedAt: entry.sync.baseUpdatedAt,
    baseSnapshot: entry.sync.baseSnapshot,
  }));
  return buildDeltaBundle(entries, {
    name: contributorName.value,
    note: contributorNote.value,
  });
});

const allRows = computed<ExportRow[]>(() => {
  const records = new Map<string, ToiletPlace>();
  dataset.toilets.forEach((record) => records.set(record.id, record));
  localCache.toilets.forEach((record) => records.set(record.id, record));

  return [...records.values()]
      .map((record) => {
        const metadata = localCache.getMetadata(record.id);
        return {
          record,
          origin: metadata?.origin ?? dataset.getRecordOrigin(record.id),
          changeKind: metadata?.changeKind ?? "none",
        };
      })
      .sort((a, b) => b.record.audit.updatedAt - a.record.audit.updatedAt);
});

const filteredRows = computed(() => allRows.value.filter((row) => {
  if (changeFilter.value !== "all" && row.changeKind !== changeFilter.value) return false;
  if (originFilter.value !== "all" && row.origin !== originFilter.value) return false;
  if (!dateRange.value) return true;
  const [start, end] = dateRange.value;
  const timestamp = row.record.audit.updatedAt;
  const startAt = new Date(start).setHours(0, 0, 0, 0);
  const endAt = new Date(end).setHours(23, 59, 59, 999);
  return timestamp >= startAt && timestamp <= endAt;
}));

const displayedRows = computed(() => filteredRows.value.slice(0, MAX_VISIBLE_ROWS));
const selectedVisibleIds = computed(() => {
  const visibleIds = new Set(filteredRows.value.map((row) => row.record.id));
  return selectedIds.value.filter((id) => visibleIds.has(id));
});
const allVisibleSelected = computed(() => filteredRows.value.length > 0 && selectedVisibleIds.value.length === filteredRows.value.length);
const recordsToExport = computed(() => {
  if (exportScope.value === "all") return filteredRows.value.map((row) => row.record);
  const ids = new Set(selectedVisibleIds.value);
  return filteredRows.value.filter((row) => ids.has(row.record.id)).map((row) => row.record);
});

const selectedPreviewCount = computed(() =>
    previewReport.value ? previewReport.value.items.filter((i) => i.selected).length : 0
);

function formatTime(timestamp: number) {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(timestamp);
}

function formatOrigin(origin: RecordOrigin) {
  if (origin === "fileImport") return "文件导入";
  if (origin === "localCreate") return "本地新增";
  return "内置数据";
}

function formatValuePreview(val: unknown): string {
  if (val === null || val === undefined || val === "") return "（空）";
  if (typeof val === "boolean") return val ? "是" : "否";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

function toggleAllVisible(value: boolean) {
  const visibleIds = new Set(filteredRows.value.map((row) => row.record.id));
  const preservedIds = selectedIds.value.filter((id) => !visibleIds.has(id));
  selectedIds.value = value ? [...preservedIds, ...visibleIds] : preservedIds;
}

function exportRecords() {
  if (recordsToExport.value.length === 0) {
    ElMessage.warning(exportScope.value === "selected" ? "请先选择要导出的记录" : "当前筛选条件下没有可导出的记录");
    return;
  }
  downloadJsonFile(buildLocalExportBundle(recordsToExport.value), createLocalExportFilename());
  ElMessage.success(`已聚合导出 ${recordsToExport.value.length} 条记录`);
}

function downloadDeltaBundle() {
  if (deltaBundle.value.summary.total === 0) {
    ElMessage.warning("当前浏览器没有本地新增、修改或核验记录");
    return;
  }
  downloadJsonFile(deltaBundle.value, createDeltaFilename());
  ElMessage.success(`已导出增量贡献包（${deltaBundle.value.summary.total} 条变更）`);
}

async function copyContributionMarkdown() {
  if (deltaBundle.value.summary.total === 0) {
    ElMessage.warning("暂无可复制的本地变更");
    return;
  }
  try {
    await navigator.clipboard.writeText(generateContributionMarkdown(deltaBundle.value));
    ElMessage.success("已复制贡献摘要 Markdown");
  } catch {
    ElMessage.warning("无法写入剪贴板，请直接下载增量包");
  }
}

function submitViaGitHubIssue() {
  if (deltaBundle.value.summary.total === 0) {
    ElMessage.warning("暂无可提交的本地变更");
    return;
  }
  downloadJsonFile(deltaBundle.value, createDeltaFilename());
  const url = buildGitHubIssueUrl(deltaBundle.value);
  window.open(url, "_blank", "noopener,noreferrer");
  ElNotification({
    title: "已准备 GitHub 贡献",
    message: "增量包 JSON 已自动下载，请在打开的 GitHub Issue 页面拖入该文件并点击 Submit。",
    type: "success",
    duration: 6000,
  });
}

async function submitViaPrWorker() {
  const endpoint = settings.contributionEndpoint.trim();
  if (!endpoint) {
    ElMessage.warning("请先在「设置 → 常规」中配置免账号 PR 中转地址");
    return;
  }
  if (deltaBundle.value.summary.total === 0) {
    ElMessage.warning("暂无可提交的本地变更");
    return;
  }
  isSubmittingPr.value = true;
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(deltaBundle.value),
    });
    const data = (await res.json()) as { ok?: boolean; prUrl?: string; error?: string };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    ElNotification({
      title: "PR 提交成功",
      message: data.prUrl ? `已自动创建贡献 PR：${data.prUrl}` : "已成功提交贡献 PR",
      type: "success",
      duration: 8000,
    });
    if (data.prUrl) window.open(data.prUrl, "_blank", "noopener,noreferrer");
  } catch (err) {
    ElMessage.error(`提交 PR 失败：${err instanceof Error ? err.message : "网络错误"}`);
  } finally {
    isSubmittingPr.value = false;
  }
}

async function inspectImportFiles(files: File[]) {
  if (files.length === 0) return;
  isImporting.value = true;
  const combinedItems: ImportPreviewItem[] = [];
  const combinedErrors: string[] = [];
  let creates = 0;
  let updates = 0;
  let conflicts = 0;
  let nearbyWarnings = 0;

  try {
    for (const file of files) {
      try {
        const parsed = JSON.parse(await file.text()) as unknown;
        const report = analyzeImportPayload(parsed, dataset.toilets);
        combinedItems.push(...report.items);
        combinedErrors.push(...report.errors.map((e) => `${file.name}：${e}`));
        creates += report.stats.creates;
        updates += report.stats.updates;
        conflicts += report.stats.conflicts;
        nearbyWarnings += report.stats.nearbyWarnings;
      } catch {
        combinedErrors.push(`${file.name}：无法读取 JSON 文件`);
      }
    }

    if (combinedItems.length === 0 && combinedErrors.length === 0) {
      ElMessage.warning("文件中没有可导入的记录");
      return;
    }

    previewReport.value = {
      items: combinedItems,
      errors: combinedErrors,
      stats: {total: combinedItems.length, creates, updates, conflicts, nearbyWarnings},
    };
    previewDialogVisible.value = true;
  } finally {
    isImporting.value = false;
    if (importInput.value) importInput.value.value = "";
  }
}

function confirmImportMerge() {
  const report = previewReport.value;
  if (!report) return;
  const chosen = report.items.filter((item) => item.selected);
  if (chosen.length === 0) {
    ElMessage.warning("请至少勾选一条要合入的记录");
    return;
  }
  const mergedToilets = chosen.map((item) =>
      item.status === "create"
          ? item.incoming
          : applyFieldMerge(item.existing, item.incoming, item.fieldSelections)
  );
  dataset.appendToilets(mergedToilets, `校验合入 ${mergedToilets.length} 条`, report.errors);
  previewDialogVisible.value = false;
  previewReport.value = null;
  ElMessage.success(`已成功合入 ${mergedToilets.length} 条记录，可在首页地图查看`);
}

function handleImport(event: Event) {
  const files = Array.from((event.target as HTMLInputElement).files || []);
  void inspectImportFiles(files);
}
</script>

<template>
  <section class="workspace-page transfer-page">
    <div class="workspace-hero transfer-hero">
      <div>
        <p class="workspace-eyebrow">数据导入导出与协作</p>
        <h2>贡献增量变更 &amp; 校验合并数据包</h2>
        <p>将本地新增、核验与纠错打包为轻量增量包（itp-delta-v1）一键贡献；导入前支持 Dry-run 差异预览、50m 重复预警与字段级冲突合并。</p>
      </div>
    </div>

    <!-- Community Delta Contribution Section -->
    <section class="transfer-section contrib-section">
      <div class="section-heading">
        <div>
          <h3>一键社区贡献（Delta 增量包）</h3>
          <p>
            当前本地共 <strong>{{ deltaBundle.summary.total }}</strong> 条变更：
            新增 {{ deltaBundle.summary.created }} · 修改 {{ deltaBundle.summary.updated }} ·
            现场核验 {{ deltaBundle.summary.verified }} · 停用 {{ deltaBundle.summary.deprecated }}
          </p>
        </div>
      </div>

      <div class="contrib-meta-row">
        <el-input v-model="contributorName" placeholder="贡献者昵称（可选）" clearable/>
        <el-input v-model="contributorNote" placeholder="本次采集/核验说明（可选，例如：实地核验了三坊七巷周边 5 处公厕）" clearable/>
      </div>

      <div class="contrib-actions">
        <el-button type="primary" :disabled="deltaBundle.summary.total === 0" @click="submitViaGitHubIssue">
          <el-icon><Promotion /></el-icon>
          一键提交到 GitHub Issue
        </el-button>
        <el-button
            v-if="settings.contributionEndpoint"
            type="success"
            :loading="isSubmittingPr"
            :disabled="deltaBundle.summary.total === 0"
            @click="submitViaPrWorker"
        >
          <el-icon><Promotion /></el-icon>
          免账号直提 PR
        </el-button>
        <el-button :disabled="deltaBundle.summary.total === 0" @click="downloadDeltaBundle">
          <el-icon><Download /></el-icon>
          仅下载增量包 JSON
        </el-button>
        <el-button :disabled="deltaBundle.summary.total === 0" @click="copyContributionMarkdown">
          <el-icon><CopyDocument /></el-icon>
          复制贡献摘要 Markdown
        </el-button>
      </div>
    </section>

    <!-- Dry-run Import Section -->
    <section class="transfer-section import-section">
      <div class="section-heading">
        <div>
          <h3>导入并预览数据（支持 Dry-run 校验与字段合并）</h3>
          <p>兼容 <code>itp-delta-v1</code> 增量包、项目聚合导出包、普通 v6 JSON 及旧版数据；选择文件后先预览差异，确认后再合入。</p>
        </div>
        <label class="import-button" :class="{disabled: isImporting}">
          <el-icon><UploadFilled /></el-icon>
          {{ isImporting ? "正在分析…" : "选择 JSON 文件" }}
          <input ref="importInput" accept="application/json,.json" multiple type="file" :disabled="isImporting" @change="handleImport"/>
        </label>
      </div>
    </section>

    <!-- Full Export Section -->
    <section class="transfer-section export-section">
      <div class="section-heading">
        <div>
          <h3>导出完整数据</h3>
          <p>当前可筛选 {{ filteredRows.length }} 条记录，浏览器缓存中有 {{ localCache.count }} 条本地记录。</p>
        </div>
        <el-button type="primary" :disabled="recordsToExport.length === 0" @click="exportRecords">
          <el-icon><Download /></el-icon>
          导出{{ exportScope === "all" ? "筛选结果" : "已选记录" }}（{{ recordsToExport.length }}）
        </el-button>
      </div>

      <div class="export-filters">
        <el-segmented v-model="exportScope" :options="[
          {label: '全部筛选结果', value: 'all'},
          {label: '部分勾选记录', value: 'selected'}
        ]"/>
        <el-select v-model="changeFilter" aria-label="本地状态筛选">
          <el-option label="本地状态：全部" value="all"/>
          <el-option label="仅未修改" value="none"/>
          <el-option label="仅已修改" value="modified"/>
        </el-select>
        <el-select v-model="originFilter" aria-label="数据来源筛选">
          <el-option label="数据来源：全部" value="all"/>
          <el-option label="仅内置数据" value="bundled"/>
          <el-option label="仅文件导入" value="fileImport"/>
          <el-option label="仅本地新增" value="localCreate"/>
        </el-select>
        <el-date-picker v-model="dateRange" type="daterange" range-separator="至" start-placeholder="最后编辑起始日期" end-placeholder="最后编辑结束日期"/>
      </div>

      <div class="export-list-toolbar">
        <el-checkbox :model-value="allVisibleSelected" @update:model-value="toggleAllVisible">
          选择当前筛选结果（{{ filteredRows.length }}）
        </el-checkbox>
        <span>导出日期按最后编辑时间筛选</span>
      </div>

      <el-empty v-if="filteredRows.length === 0" description="当前筛选条件下没有记录"/>
      <div v-else class="export-record-list">
        <p v-if="filteredRows.length > displayedRows.length" class="record-limit-note">
          当前列表显示前 {{ displayedRows.length }} 条，共 {{ filteredRows.length }} 条；导出仍使用完整筛选结果。
        </p>
        <article v-for="row in displayedRows" :key="row.record.id" class="export-record">
          <el-checkbox-group v-model="selectedIds" class="record-select">
            <el-checkbox :value="row.record.id"><span class="sr-only">选择 {{ row.record.name }}</span></el-checkbox>
          </el-checkbox-group>
          <div class="record-content">
            <div class="record-title-row">
              <h4>{{ row.record.name }}</h4>
              <el-tag :type="row.origin === 'localCreate' ? 'success' : 'info'" effect="plain">{{ formatOrigin(row.origin) }}</el-tag>
              <el-tag v-if="row.changeKind === 'modified'" type="warning" effect="plain">本地已修改</el-tag>
            </div>
            <p>{{ [row.record.address?.province, row.record.address?.city, row.record.address?.description].filter(Boolean).join(" ") || "暂无地址描述" }}</p>
            <span>最后编辑：{{ formatTime(row.record.audit.updatedAt) }}</span>
          </div>
        </article>
      </div>
    </section>

    <!-- Dry-run Import Preview & Field-level Merge Dialog -->
    <el-dialog
        v-model="previewDialogVisible"
        title="导入预览与字段级合并"
        width="min(860px, 94vw)"
        align-center
        destroy-on-close
    >
      <div v-if="previewReport" class="preview-dialog-body">
        <div class="preview-summary-tags">
          <el-tag type="success">新增 {{ previewReport.stats.creates }}</el-tag>
          <el-tag type="primary">更新 {{ previewReport.stats.updates }}</el-tag>
          <el-tag v-if="previewReport.stats.conflicts > 0" type="danger">冲突 {{ previewReport.stats.conflicts }}</el-tag>
          <el-tag v-if="previewReport.stats.nearbyWarnings > 0" type="warning">50m 重复预警 {{ previewReport.stats.nearbyWarnings }}</el-tag>
          <el-tag v-if="previewReport.errors.length > 0" type="danger" effect="plain">校验失败 {{ previewReport.errors.length }}</el-tag>
        </div>

        <el-alert
            v-if="previewReport.errors.length > 0"
            type="error"
            :closable="false"
            show-icon
            :title="`以下 ${previewReport.errors.length} 条记录未通过校验`"
            :description="previewReport.errors.slice(0, 5).join('；')"
        />

        <div class="preview-items-list">
          <article v-for="item in previewReport.items.slice(0, 60)" :key="item.id" class="preview-item-card">
            <div class="preview-item-head">
              <el-checkbox v-model="item.selected">
                <strong>{{ item.incoming.name }}</strong>
              </el-checkbox>
              <div class="preview-item-tags">
                <el-tag size="small" :type="item.status === 'create' ? 'success' : item.status === 'conflict' ? 'danger' : 'primary'">
                  {{ item.status === "create" ? "新增" : item.status === "conflict" ? "版本冲突" : "更新" }}
                </el-tag>
                <el-tag v-if="item.nearbyWarning" size="small" type="warning">{{ item.nearbyWarning }}</el-tag>
              </div>
            </div>

            <div v-if="item.diffs.length > 0" class="diff-table">
              <div v-for="diff in item.diffs" :key="diff.field" class="diff-row">
                <span class="diff-label">{{ diff.label }}</span>
                <span class="diff-val before">{{ formatValuePreview(diff.before) }}</span>
                <span class="diff-arrow">→</span>
                <span class="diff-val after">{{ formatValuePreview(diff.after) }}</span>
                <el-radio-group v-model="item.fieldSelections[diff.field]" size="small">
                  <el-radio-button value="incoming">采用导入</el-radio-button>
                  <el-radio-button value="existing">保留当前</el-radio-button>
                </el-radio-group>
              </div>
            </div>
          </article>
        </div>
      </div>

      <template #footer>
        <el-button @click="previewDialogVisible = false">取消</el-button>
        <el-button type="primary" :disabled="selectedPreviewCount === 0" @click="confirmImportMerge">
          <el-icon><Check /></el-icon>
          确认合入选中记录（{{ selectedPreviewCount }}）
        </el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.transfer-hero {
  background: var(--itp-edit-hero);
}

.transfer-section {
  margin-top: 16px;
  padding: 20px;
  border: 1px solid var(--itp-border);
  border-radius: 8px;
  background: var(--itp-surface);
}

.section-heading,
.export-list-toolbar,
.record-title-row,
.export-record {
  display: flex;
  align-items: center;
}

.section-heading {
  justify-content: space-between;
  gap: 18px;
  margin-bottom: 14px;
}

.section-heading h3,
.record-title-row h4 {
  margin: 0;
}

.section-heading p,
.record-content p,
.record-content span,
.export-list-toolbar span {
  color: var(--itp-text-muted);
  font-size: 13px;
}

.section-heading p,
.record-content p {
  margin: 5px 0 0;
}

.contrib-meta-row {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr);
  gap: 10px;
  margin-bottom: 12px;
}

.contrib-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.import-button {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 32px;
  padding: 7px 12px;
  border: 1px solid var(--el-color-primary);
  border-radius: 6px;
  color: var(--el-color-primary);
  cursor: pointer;
}

.import-button:hover {
  background: var(--itp-surface-soft);
}

.import-button.disabled {
  cursor: wait;
  opacity: 0.7;
}

.import-button input {
  display: none;
}

.export-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding: 14px 0;
  border-top: 1px solid var(--itp-border);
}

.export-filters .el-select {
  width: 172px;
}

.export-list-toolbar {
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-top: 1px solid var(--itp-border);
}

.export-record-list {
  display: grid;
  gap: 8px;
  max-height: 480px;
  overflow: auto;
}

.record-limit-note {
  margin: 0;
  color: var(--itp-text-muted);
  font-size: 12px;
}

.export-record {
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--itp-border);
  border-radius: 8px;
  background: var(--itp-surface-soft);
}

.record-select {
  flex: 0 0 auto;
}

.record-content {
  min-width: 0;
}

.record-title-row {
  flex-wrap: wrap;
  gap: 7px;
}

.preview-dialog-body {
  display: grid;
  gap: 12px;
}

.preview-summary-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.preview-items-list {
  display: grid;
  gap: 10px;
  max-height: 55vh;
  overflow-y: auto;
}

.preview-item-card {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--itp-border);
  border-radius: 8px;
  background: var(--itp-surface-soft);
}

.preview-item-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.preview-item-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.diff-table {
  display: grid;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px dashed var(--itp-border);
}

.diff-row {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr) 16px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}

.diff-label {
  color: var(--itp-text-muted);
  font-weight: 600;
}

.diff-val {
  padding: 2px 6px;
  border-radius: 4px;
  word-break: break-all;
}

.diff-val.before {
  background: rgba(220, 38, 38, 0.08);
}

.diff-val.after {
  background: rgba(22, 163, 74, 0.1);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
}

@media (max-width: 760px) {
  .transfer-section {
    padding: 14px;
  }

  .contrib-meta-row,
  .diff-row {
    grid-template-columns: 1fr;
  }

  .section-heading,
  .export-list-toolbar {
    align-items: flex-start;
    flex-direction: column;
  }

  .export-filters .el-select,
  .export-filters :deep(.el-date-editor) {
    width: 100%;
  }
}
</style>
