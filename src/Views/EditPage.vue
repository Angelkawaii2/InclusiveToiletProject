<script lang="ts" setup>
import {computed, ref, watch} from "vue";
import {Check, Edit} from "@element-plus/icons-vue";
import {ElNotification} from "element-plus";
import {useWorkspaceStore} from "@/stores/workspaceStore";
import {useToiletDatasetStore} from "@/stores/toiletDatasetStore";
import {useLocalToiletCacheStore} from "@/stores/localToiletCacheStore";
import {useSettingStore} from "@/stores/settingsStore";
import {useToiletDraft} from "@/composables/useToiletDraft";
import ToiletEditorForm from "@/components/toilet/ToiletEditorForm.vue";

const props = defineProps<{
  embedded?: boolean;
  reviewFlow?: boolean;
}>();

const emit = defineEmits<{
  saved: [];
  cancel: [];
  reviewed: [];
  skipped: [];
}>();

const workspace = useWorkspaceStore();
const dataset = useToiletDatasetStore();
const localCache = useLocalToiletCacheStore();
const settings = useSettingStore();
const editorRef = ref<InstanceType<typeof ToiletEditorForm> | null>(null);

const {
  draft,
  loadFromToilet,
  applyPreset,
  applyNaturalText,
  cycleFacility,
  applyToRecord,
} = useToiletDraft();

const hasSelection = computed(() => Boolean(workspace.selectedToilet));

function reloadDraft() {
  const item = workspace.selectedToilet;
  if (!item) return;
  loadFromToilet(item, settings.autoReviewOnEdit);
  void editorRef.value?.refreshMap(true);
}

function saveDraft() {
  const item = workspace.selectedToilet;
  if (!item) return;
  const baseUpdatedAt = localCache.getMetadata(item.id)?.baseUpdatedAt ?? item.audit.updatedAt;
  const updated = applyToRecord(item, {
    forceReviewed: props.reviewFlow,
    autoReviewOnEdit: settings.autoReviewOnEdit,
  });
  if (!localCache.saveEditedToilet(updated, baseUpdatedAt, dataset.getRecordOrigin(item.id), item)) {
    ElNotification({
      title: "保存失败",
      message: localCache.storageError || "无法保存到浏览器缓存，原记录未被修改",
      type: "error",
      duration: 0,
    });
    return;
  }
  dataset.updateToilet(updated);
  workspace.selectToilet(updated);
  ElNotification({
    title: "保存成功",
    message: `${updated.name} 已保存到浏览器缓存，并标记为本地已修改`,
    type: "success",
    duration: 4500,
  });
  if (props.reviewFlow) {
    emit("reviewed");
  } else {
    emit("saved");
  }
}

watch(() => workspace.selectedToilet?.id, () => {
  if (!workspace.selectedToilet) return;
  reloadDraft();
}, {immediate: true});
</script>

<template>
  <section class="workspace-page">
    <div v-if="hasSelection && workspace.selectedToilet" class="edit-form-shell">
      <div class="edit-selected-state">
        <el-icon><Edit /></el-icon>
        <div>
          <h3>{{ workspace.selectedToilet.name }}</h3>
          <p>
            {{ [workspace.selectedToilet.address?.province, workspace.selectedToilet.address?.city, workspace.selectedToilet.address?.description].filter(Boolean).join(" ") || "暂无地址描述" }}
          </p>
        </div>
      </div>

      <toilet-editor-form
          ref="editorRef"
          :draft="draft"
          mode="edit"
          :exclude-duplicate-id="workspace.selectedToilet.id"
          :apply-preset="applyPreset"
          :apply-natural-text="applyNaturalText"
          :cycle-facility="cycleFacility"
      >
        <template #actions>
          <div class="form-actions">
            <el-button @click="props.reviewFlow ? emit('skipped') : emit('cancel')">
              {{ props.reviewFlow ? "跳过" : "取消" }}
            </el-button>
            <el-button @click="reloadDraft">重置草稿</el-button>
            <el-button type="primary" @click="saveDraft">
              <el-icon><Check /></el-icon>
              {{ props.reviewFlow ? "完成并下一条" : "保存修改" }}
            </el-button>
          </div>
        </template>
      </toilet-editor-form>
    </div>
  </section>
</template>

<style scoped>
.edit-form-shell {
  display: grid;
  gap: 14px;
}

.edit-selected-state {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 14px 16px;
  border: 1px dashed var(--itp-border-strong);
  border-radius: 8px;
  background: var(--itp-surface-soft);
}

.edit-selected-state .el-icon {
  font-size: 24px;
  color: var(--itp-primary);
}

.edit-selected-state h3 {
  margin: 0 0 4px;
  font-size: 16px;
}

.edit-selected-state p {
  margin: 0;
  color: var(--itp-text-muted);
  font-size: 13px;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--itp-border);
}
</style>
