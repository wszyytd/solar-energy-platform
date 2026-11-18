<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { serviceAreas, assets } from '../api/energy/catalog.js'
import { importAPI, importStatus, canRetryImport, isActiveImport } from '../api/energy/imports.js'
import { session } from '../stores/session.js'
import { validateFile } from '../utils/data.js'

defineOptions({ name: 'EnergyImport' })
const canWrite = computed(() => session.role === 'admin')
const formats = ref([])
const rows = ref([])
const total = ref(0)
const page = ref(1)
const search = ref('')
const statusFilter = ref('')
const loading = ref(false)
const loadError = ref('')
const pageSize = 6
const uploadOpen = ref(false)
const submitting = ref(false)
const fileInput = ref(null)
const dragging = ref(false)
const selectedFile = ref(null)
const formError = ref('')
const form = reactive({ format: 'PV_WORKBOOK', serviceAreaId: 'area-1', assetId: '', sourceUnit: '' })
const targetAssets = computed(() => assets.filter(asset => asset.areaId === form.serviceAreaId))
const currentFormat = computed(() => formats.value.find(format => format.code === form.format))
const detailOpen = ref(false)
const detail = ref(null)
const detailLoading = ref(false)
const detailError = ref('')
const selectedExecutionId = ref('')
const selectedExecution = computed(() => detail.value?.executions.find(run => run.id === selectedExecutionId.value))
const errorRows = ref([])
const errorTotal = ref(0)
const errorPage = ref(1)
const errorLoading = ref(false)
const errorsFailure = ref('')
const retrying = ref(false)
let disposed = false
let listSequence = 0
let detailSequence = 0
let errorSequence = 0
let pollTimer
let refreshing = false
const areaName = id => serviceAreas.find(area => area.id === id)?.name || id
const formatName = code => formats.value.find(format => format.code === code)?.label || code
const dateTime = value => value ? new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value)) : '—'
const statusInfo = status => importStatus[status] || { label: status, tone: 'info' }
const countLabels = [['parsed', '解析数'], ['rawAdded', '原始新增'], ['standardAdded', '标准新增'], ['duplicate', '重复数'], ['conflict', '冲突数'], ['failed', '失败数']]
const hasActiveTask = () => rows.value.some(row => isActiveImport(row.status)) || (detailOpen.value && detail.value && isActiveImport(detail.value.status))

function schedulePoll() {
  clearTimeout(pollTimer)
  if (disposed || document.hidden || !hasActiveTask()) return
  pollTimer = setTimeout(async () => {
    if (disposed || refreshing) return
    refreshing = true
    await loadList(true)
    if (detailOpen.value && detail.value) await loadDetail(detail.value.id, false)
    refreshing = false
    schedulePoll()
  }, 1100)
}

async function loadList(silent = false) {
  const sequence = ++listSequence
  if (!silent) loading.value = true
  loadError.value = ''
  try {
    const response = await importAPI.listImports({ search: search.value.trim(), status: statusFilter.value, page: page.value, pageSize })
    if (disposed || sequence !== listSequence) return
    rows.value = response.rows; total.value = response.total
  } catch (error) {
    if (!disposed && sequence === listSequence) { loadError.value = error.message; rows.value = [] }
  } finally {
    if (!disposed && sequence === listSequence) { loading.value = false; if (!refreshing) schedulePoll() }
  }
}

function applyFilter() { page.value = 1; loadList() }
function resetFilters() { search.value = ''; statusFilter.value = ''; page.value = 1; loadList() }

async function loadErrors() {
  const sequence = ++errorSequence
  if (!detail.value || !selectedExecutionId.value) return
  errorLoading.value = true; errorsFailure.value = ''
  try {
    const response = await importAPI.listImportErrors(detail.value.id, { executionId: selectedExecutionId.value, page: errorPage.value, pageSize: 4 })
    if (disposed || sequence !== errorSequence) return
    errorRows.value = response.rows; errorTotal.value = response.total
  } catch (error) {
    if (!disposed && sequence === errorSequence) errorsFailure.value = error.message
  } finally { if (!disposed && sequence === errorSequence) errorLoading.value = false }
}

async function loadDetail(id, selectLatest = false) {
  const sequence = ++detailSequence
  if (selectLatest) detailLoading.value = true
  detailError.value = ''
  try {
    const response = await importAPI.getImport(id)
    if (disposed || sequence !== detailSequence) return
    const previousStatus = detail.value?.status
    detail.value = response.data
    if (selectLatest || !selectedExecutionId.value) {
      selectedExecutionId.value = response.data.executions.at(-1).id
      errorPage.value = 1; await loadErrors()
    } else if (previousStatus !== response.data.status) await loadErrors()
  } catch (error) {
    if (!disposed && sequence === detailSequence) detailError.value = error.message
  } finally {
    if (!disposed && sequence === detailSequence) { detailLoading.value = false; if (!refreshing) schedulePoll() }
  }
}

function openDetail(task) {
  detail.value = task; detailOpen.value = true; selectedExecutionId.value = ''; errorRows.value = []; errorTotal.value = 0
  loadDetail(task.id, true)
}
function changeExecution() { errorPage.value = 1; loadErrors() }
function closeDetail() { detailSequence++; errorSequence++; detail.value = null; selectedExecutionId.value = ''; detailLoading.value = false; schedulePoll() }

function openUpload() { formError.value = ''; selectedFile.value = null; uploadOpen.value = true }
function pickFile(file) {
  dragging.value = false
  if (!file) return
  const message = validateFile(file, form.format)
  if (message) { formError.value = message; selectedFile.value = null; return }
  selectedFile.value = file; formError.value = ''
}
function handleDrop(event) {
  if (event.dataTransfer.files.length !== 1) { dragging.value = false; formError.value = '请一次选择一个文件'; return }
  pickFile(event.dataTransfer.files[0])
}
async function submitUpload() {
  formError.value = validateFile(selectedFile.value, form.format)
  if (formError.value) return
  submitting.value = true
  try {
    const response = await importAPI.submitImport({ ...form, file: selectedFile.value }, { role: session.role, assetCatalog: assets })
    if (disposed) return
    uploadOpen.value = false
    ElMessage.success(response.reused ? '内容重复，已定位到原模拟任务' : '模拟任务已提交，提交不等于处理完成')
    statusFilter.value = ''; search.value = ''; page.value = 1
    await loadList(); openDetail(response.data)
  } catch (error) { if (!disposed) formError.value = error.message }
  finally { submitting.value = false }
}
async function retryTask(task) {
  retrying.value = true
  try {
    const response = await importAPI.retryImport(task.id, { role: session.role })
    if (disposed) return
    ElMessage.success('已创建新的模拟执行，旧执行记录保留')
    await loadList(); openDetail(response.data)
  } catch (error) { if (!disposed) ElMessage.error(error.message) }
  finally { retrying.value = false }
}
async function addDemo(status) {
  try {
    const response = await importAPI.addDemoTask({ role: session.role, status })
    if (disposed) return
    statusFilter.value = ''; search.value = ''; page.value = 1
    await loadList(); openDetail(response.data)
  } catch (error) { if (!disposed) ElMessage.error(error.message) }
}
watch(() => form.serviceAreaId, () => { form.assetId = '' })
watch(() => form.format, () => { form.assetId = ''; form.sourceUnit = ''; selectedFile.value = null; formError.value = '' })
function visibilityChanged() { schedulePoll() }
onMounted(async () => {
  document.addEventListener('visibilitychange', visibilityChanged)
  try { const response = await importAPI.getFormats(); if (!disposed) formats.value = response.data }
  catch (error) { if (!disposed) loadError.value = error.message }
  if (!disposed) loadList()
})
onBeforeUnmount(() => { disposed = true; listSequence++; detailSequence++; errorSequence++; clearTimeout(pollTimer); document.removeEventListener('visibilitychange', visibilityChanged) })
</script>

<template>
  <div class="import-page">
    <div class="page-heading">
      <div><div class="eyebrow">ENERGY DATA / IMPORT</div><h1 class="page-title">数据导入</h1><p class="page-subtitle">让每一份源数据，都有清晰可追溯的处理记录。</p></div>
      <div class="heading-actions" v-if="canWrite">
        <el-dropdown @command="addDemo" trigger="click"><el-button>载入演示任务 <span class="button-chevron">⌄</span></el-button><template #dropdown><el-dropdown-menu><el-dropdown-item command="PARTIAL">部分成功 · 含错误分页</el-dropdown-item><el-dropdown-item command="FAILED">失败 · 单位缺失</el-dropdown-item><el-dropdown-item command="INTERRUPTED">中断 · 可重新执行</el-dropdown-item></el-dropdown-menu></template></el-dropdown>
        <el-button type="primary" @click="openUpload"><AppIcon name="upload" :size="17" />上传数据</el-button>
      </div>
      <el-tag v-else effect="plain" type="info">查看者 · 只读权限</el-tag>
    </div>

    <div class="format-grid">
      <div class="format-card"><div class="format-symbol pv-symbol"><AppIcon name="sun" :size="23" /></div><div><strong>光伏小时数据</strong><p>Excel 工作簿 <span>·</span> pv-hourly-v1</p></div><span class="extension-label">.xlsx</span></div>
      <div class="format-card"><div class="format-symbol energy-symbol"><AppIcon name="activity" :size="23" /></div><div><strong>区间用能数据</strong><p>Excel 工作簿 <span>·</span> energy-hourly-v1</p></div><span class="extension-label">.xlsx</span></div>
      <div class="format-card"><div class="format-symbol json-symbol"><AppIcon name="file" :size="23" /></div><div><strong>逆变器采样数据</strong><p>JSON 序列 <span>·</span> inverter-5m-v1</p></div><span class="extension-label">.json</span></div>
    </div>

    <div class="import-notice"><span class="notice-dot"></span><span>模拟环境：文件仅在浏览器内校验与计算指纹，不上传、不解析、不写入数据库。以下处理数量均为演示值。</span></div>
    <section class="panel task-panel">
      <div class="panel-header"><div><h2 class="section-title">导入任务</h2><span class="muted small-text">上传、解析与标准化，全程可追溯</span></div><span class="table-total">共 {{ total }} 个任务</span></div>
      <div class="table-toolbar">
        <el-input v-model="search" class="task-search" clearable placeholder="搜索文件名或任务编号" aria-label="搜索导入任务" @keyup.enter="applyFilter" @clear="applyFilter"><template #prefix><AppIcon name="search" :size="17" /></template></el-input>
        <el-select v-model="statusFilter" placeholder="全部状态" clearable aria-label="任务状态" class="status-select" @change="applyFilter"><el-option v-for="(state, key) in importStatus" :key="key" :label="state.label" :value="key" /></el-select>
        <el-button @click="applyFilter">查询</el-button><el-button text @click="resetFilters">重置</el-button>
        <span class="toolbar-spacer"></span><el-button text @click="loadList()" :loading="loading"><AppIcon name="refresh" :size="16" />刷新</el-button>
      </div>
      <el-alert v-if="loadError" :title="loadError" type="error" show-icon :closable="false" class="section-alert"><template #default><el-button text @click="loadList()">重新加载</el-button></template></el-alert>
      <el-table :data="rows" v-loading="loading" class="import-table" :header-cell-style="{ background: '#f7f9fa' }" empty-text="暂无匹配任务，调整筛选或上传数据后查看" @row-dblclick="openDetail">
        <el-table-column label="文件 / 任务编号" min-width="265"><template #default="{ row }"><div class="file-cell"><span class="file-mark" :class="{ json: row.format === 'INVERTER_JSON' }"><AppIcon name="file" :size="19" /></span><div><button class="file-link" @click="openDetail(row)">{{ row.fileName }}</button><div class="task-id mono">{{ row.id }}</div></div></div></template></el-table-column>
        <el-table-column label="来源 / 格式" min-width="150"><template #default="{ row }"><span>{{ areaName(row.serviceAreaId) }}</span><div class="cell-secondary">{{ formatName(row.format) }}</div></template></el-table-column>
        <el-table-column label="任务状态" width="120"><template #default="{ row }"><el-tag :type="statusInfo(row.status).tone" effect="light" round><span class="status-dot" />{{ statusInfo(row.status).label }}</el-tag></template></el-table-column>
        <el-table-column label="已解析" width="100" align="right"><template #default="{ row }"><span class="count-number">{{ row.counts.parsed.toLocaleString() }}</span><span class="count-unit"> 条</span></template></el-table-column>
        <el-table-column label="提交时间" width="140"><template #default="{ row }"><span class="time-cell">{{ dateTime(row.createdAt) }}</span><div class="cell-secondary">北京时间</div></template></el-table-column>
        <el-table-column label="操作" width="120" fixed="right"><template #default="{ row }"><el-button link type="primary" @click="openDetail(row)">详情</el-button><el-button v-if="canWrite && canRetryImport(row.status)" link type="primary" :loading="retrying" @click="retryTask(row)">重试</el-button></template></el-table-column>
      </el-table>
      <div class="table-footer"><span class="muted small-text">任务完成后停止刷新 · 无估算进度</span><el-pagination v-model:current-page="page" :page-size="pageSize" :total="total" layout="prev, pager, next" @current-change="loadList()" /></div>
    </section>
    <div class="import-bottom-note"><AppIcon name="info" :size="16" /><span>单文件上限 20 MiB。重复内容定位到原任务；重试生成新的执行记录，不覆盖历史。</span></div>

    <el-dialog v-model="uploadOpen" title="上传数据" width="560px" class="upload-dialog" :close-on-click-modal="!submitting" :close-on-press-escape="!submitting" :show-close="!submitting" destroy-on-close>
      <p class="dialog-subtitle">选择数据格式与归属，再提交导入任务。</p>
      <el-alert title="MOCK · 文件不会发送到服务器" type="info" :closable="false" show-icon><template #default>仅演示格式校验、重复识别与任务状态流转；文件内容不作真实解析。</template></el-alert>
      <el-form label-position="top" class="upload-form" :disabled="submitting" @submit.prevent="submitUpload">
        <el-form-item label="数据格式" required><el-select v-model="form.format" style="width:100%" aria-label="数据格式"><el-option v-for="format in formats" :key="format.code" :value="format.code" :label="`${format.label} / ${format.version}`" /></el-select></el-form-item>
        <el-form-item label="服务区" required><el-select v-model="form.serviceAreaId" style="width:100%" aria-label="导入服务区"><el-option v-for="area in serviceAreas" :key="area.id" :value="area.id" :label="area.name" /></el-select></el-form-item>
        <el-form-item v-if="form.format === 'INVERTER_JSON'" label="目标资产" required><el-select v-model="form.assetId" style="width:100%" placeholder="选择当前服务区下的目标资产" aria-label="JSON 目标资产"><el-option v-for="asset in targetAssets" :key="asset.id" :value="asset.id" :label="`${asset.name} · ${asset.code}`" /></el-select><div class="field-hint">单位来自 JSON 文件的各序列，不提供统一覆盖。</div></el-form-item>
        <el-form-item v-if="form.format === 'PV_WORKBOOK'" label="来源单位"><el-radio-group v-model="form.sourceUnit"><el-radio-button value="">暂未确认</el-radio-button><el-radio-button value="W">W</el-radio-button><el-radio-button value="kW">kW</el-radio-button></el-radio-group><div class="field-hint">只在确知时填写。未确认单位的演示数据仅进入 RAW，不展示为标准曲线。</div></el-form-item>
        <el-form-item label="数据文件" required><div class="dropzone" :class="{ 'is-dragging': dragging, 'has-file': selectedFile }" @dragover.prevent="dragging = true" @dragleave.prevent="dragging = false" @drop.prevent="handleDrop"><input ref="fileInput" type="file" :accept="currentFormat?.extension || '.xlsx'" aria-label="选择导入文件" :disabled="submitting" @change="pickFile($event.target.files[0])" /><AppIcon :name="selectedFile ? 'file' : 'upload'" :size="30" /><strong>{{ selectedFile?.name || '点击选择文件，或拖拽到这里' }}</strong><span>{{ selectedFile ? `${(selectedFile.size / 1024).toFixed(1)} KiB · 点击重新选择` : `仅支持 ${currentFormat?.extension || '.xlsx'}，单个文件不超过 20 MiB` }}</span></div></el-form-item>
      </el-form>
      <el-alert v-if="formError" :title="formError" type="error" :closable="false" show-icon />
      <template #footer><el-button :disabled="submitting" @click="uploadOpen = false">取消</el-button><el-button type="primary" :loading="submitting" @click="submitUpload">提交模拟任务</el-button></template>
    </el-dialog>

    <el-drawer v-model="detailOpen" title="导入任务详情" size="min(760px, 100%)" @closed="closeDetail">
      <div v-loading="detailLoading" class="detail-content">
        <el-alert v-if="detailError" :title="detailError" type="error" :closable="false" show-icon />
        <template v-if="detail">
          <div class="detail-file"><span class="file-mark"><AppIcon name="file" :size="24" /></span><div><h2>{{ detail.fileName }}</h2><p class="mono muted">{{ detail.id }}</p></div><el-tag :type="statusInfo(detail.status).tone" round>{{ statusInfo(detail.status).label }}</el-tag></div>
          <div class="detail-meta"><div><span>服务区</span><strong>{{ areaName(detail.serviceAreaId) }}</strong></div><div><span>注册格式</span><strong class="mono">{{ detail.formatVersion }}</strong></div><div><span>来源单位</span><strong>{{ detail.format === 'INVERTER_JSON' ? '文件序列提供' : detail.sourceUnit || (detail.format === 'PV_WORKBOOK' ? '未确认 · 仅 RAW' : '格式契约提供') }}</strong></div><div><span>提交时间 · 北京时间</span><strong>{{ dateTime(detail.createdAt) }}</strong></div></div>
          <div class="execution-heading"><h3>执行历史 <span>{{ detail.executions.length }}</span></h3><el-select v-model="selectedExecutionId" @change="changeExecution" aria-label="切换执行历史" class="execution-select"><el-option v-for="(run, index) in [...detail.executions].reverse()" :key="run.id" :value="run.id" :label="`第 ${detail.executions.length - index} 次执行 · ${statusInfo(run.status).label}`" /></el-select></div>
          <template v-if="selectedExecution">
            <div class="execution-caption"><span class="mono">{{ selectedExecution.id }}</span><span>{{ dateTime(selectedExecution.createdAt) }} 开始</span></div>
            <div v-if="isActiveImport(selectedExecution.status)" class="running-callout"><span class="running-indicator"></span><div><strong>{{ statusInfo(selectedExecution.status).label }}</strong><span>已解析 {{ selectedExecution.counts.parsed }} 条；任务总量未知，仅展示实际状态与处理数量。</span></div></div>
            <div class="count-grid"><div v-for="[key, label] in countLabels" :key="key" class="count-card" :class="{ 'count-warning': ['conflict', 'failed'].includes(key) && selectedExecution.counts[key] > 0 }"><span>{{ label }}</span><strong>{{ selectedExecution.counts[key].toLocaleString() }}</strong><small>条</small></div></div>
            <p class="detail-footnote">各计数描述不同处理阶段，不要求相加等于解析数。当前数值为演示值。</p>
            <div class="errors-heading"><h3>错误与来源定位</h3><el-tag v-if="errorTotal" type="warning" size="small">{{ errorTotal }} 条</el-tag></div>
            <el-alert v-if="errorsFailure" :title="errorsFailure" type="error" :closable="false" show-icon><template #default><el-button text @click="loadErrors">重新加载</el-button></template></el-alert>
            <el-table :data="errorRows" v-loading="errorLoading" size="small" class="errors-table" empty-text="本次执行暂无错误记录"><el-table-column label="来源位置" min-width="150" prop="location" /><el-table-column label="错误说明" min-width="260"><template #default="{ row }"><span class="error-code mono">{{ row.code }}</span><p class="error-description">{{ row.message }}</p></template></el-table-column></el-table>
            <div v-if="errorTotal > 4" class="error-pagination"><el-pagination v-model:current-page="errorPage" :page-size="4" :total="errorTotal" layout="total, prev, pager, next" @current-change="loadErrors" /></div>
          </template>
          <div class="detail-tip"><AppIcon name="info" :size="17" /><span>重试不会覆盖旧执行，可通过上方菜单切换查看每次计数和错误。</span></div>
        </template>
      </div>
      <template #footer><el-button @click="detailOpen = false">关闭</el-button><el-button v-if="canWrite && detail && canRetryImport(detail.status)" type="primary" :loading="retrying" @click="retryTask(detail)">重新执行</el-button></template>
    </el-drawer>
  </div>
</template>

<style scoped>
.heading-actions{display:flex;gap:10px;align-items:center}.heading-actions .el-button :deep(span),.table-toolbar>.el-button :deep(span){display:flex;align-items:center;gap:7px}.button-chevron{font-size:16px;margin-left:6px}.format-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-bottom:20px}.format-card{display:flex;align-items:center;gap:13px;padding:20px;background:#fff;border:1px solid #e5eaeb;border-radius:12px;min-width:0}.format-symbol{width:44px;height:44px;border-radius:11px;display:grid;place-items:center;flex-shrink:0}.pv-symbol{background:#fff6df;color:#b88825}.energy-symbol{background:#e6f4ef;color:#18866f}.json-symbol{background:#edf1fb;color:#657bab}.format-card strong{font-size:14px;font-weight:600;color:#263d42}.format-card p{font-size:11px;color:#829096;margin:7px 0 0;white-space:nowrap}.format-card p span{padding:0 3px}.extension-label{margin-left:auto;font-size:11px;background:#f5f7f8;color:#89979b;border-radius:5px;padding:4px 6px}.import-notice{display:flex;align-items:center;gap:9px;background:#f0f7f4;border:1px solid #dcebe5;border-radius:8px;padding:11px 14px;font-size:12px;color:#5c7770;margin-bottom:22px;line-height:1.6}.notice-dot{width:6px;height:6px;background:#68a08b;border-radius:50%;flex-shrink:0}.task-panel{overflow:hidden}.panel-header{display:flex;align-items:center;justify-content:space-between}.section-title{margin-bottom:7px}.small-text{font-size:12px}.table-total{font-size:12px;color:#89979b;background:#f5f7f8;padding:5px 9px;border-radius:6px}.table-toolbar{padding:0 22px 20px;display:flex;align-items:center;gap:10px}.task-search{width:280px}.status-select{width:135px}.toolbar-spacer{flex:1}.table-toolbar .el-button+.el-button{margin-left:0}.section-alert{margin:0 20px 16px;width:auto}.import-table :deep(.el-table__cell){padding:19px 0}.import-table :deep(th.el-table__cell){padding:12px 0;font-size:12px;color:#819095;font-weight:500}.import-table :deep(.el-table__cell:first-child .cell){padding-left:24px}.file-cell{display:flex;gap:12px;align-items:center}.file-mark{width:36px;height:42px;display:grid;place-items:center;border:1px solid #d9e8e2;border-radius:7px;color:#358e75;background:#f4faf7;flex-shrink:0}.file-mark.json{background:#f4f6fc;color:#7184b2;border-color:#e2e7f2}.file-link{background:none;border:0;cursor:pointer;color:#35494d;font-size:13px;font-weight:600;text-align:left;padding:0}.file-link:hover{color:#168d78}.task-id{font-size:10px;color:#98a3a7;margin-top:5px;letter-spacing:.1px}.cell-secondary{font-size:11px;color:#9aa4a8;line-height:1.5;margin-top:5px}.status-dot{width:5px;height:5px;border-radius:50%;background:currentColor;display:inline-block;margin-right:5px;vertical-align:2px}.count-number{font-size:14px;font-variant-numeric:tabular-nums;color:#3b5055;font-weight:600}.count-unit{font-size:11px;color:#91a0a5}.time-cell{font-size:12px;color:#566c71}.table-footer{padding:15px 21px;display:flex;align-items:center;justify-content:space-between}.import-bottom-note{display:flex;align-items:center;gap:7px;margin:18px 0;color:#91a0a4;font-size:11px}.dialog-subtitle{margin:-10px 0 18px;font-size:13px;color:#7f9194}.upload-form{margin-top:22px}.field-hint{font-size:11px;color:#8b9a9e;line-height:1.6;margin-top:8px}.dropzone{width:100%;min-height:150px;border:1px dashed #cbdcd7;border-radius:10px;background:#f9fcfb;position:relative;display:flex;flex-direction:column;gap:10px;align-items:center;justify-content:center;text-align:center;color:#398e79;padding:16px;box-sizing:border-box}.dropzone input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}.dropzone strong{font-size:13px;font-weight:500;color:#55776b;overflow-wrap:anywhere;max-width:100%}.dropzone>span{font-size:11px;color:#95a69f}.dropzone.is-dragging{border-color:#178b79;background:#edf8f2}.dropzone.has-file{border-style:solid}.detail-file{display:flex;gap:14px;align-items:center;margin-bottom:25px}.detail-file .file-mark{width:46px;height:52px}.detail-file h2{font-size:16px;line-height:1.5;margin:0 0 5px}.detail-file p{font-size:11px;margin:0}.detail-file>.el-tag{margin-left:auto;flex-shrink:0}.detail-meta{display:grid;grid-template-columns:1fr 1fr;gap:20px;padding:21px;background:#f6f9f8;border-radius:10px}.detail-meta div{display:flex;flex-direction:column;gap:8px}.detail-meta span{font-size:11px;color:#8a9a9d}.detail-meta strong{font-size:12px;color:#496266;font-weight:500}.execution-heading{display:flex;align-items:center;justify-content:space-between;margin:28px 0 14px}.execution-heading h3,.errors-heading h3{margin:0;font-size:14px;color:#334c51}.execution-heading h3 span{display:inline-block;color:#8c9c9f;font-size:11px;background:#f1f5f4;border-radius:4px;padding:3px 6px;margin-left:6px}.execution-select{width:210px}.execution-caption{display:flex;justify-content:space-between;font-size:10px;color:#94a4a6;margin:0 0 16px}.count-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.count-card{border:1px solid #e5ece9;border-radius:9px;padding:16px;background:#fff}.count-card>span{font-size:11px;color:#82958f;display:block;margin-bottom:9px}.count-card strong{font-size:24px;letter-spacing:-.5px;font-weight:600;color:#35564a;font-variant-numeric:tabular-nums}.count-card small{font-size:10px;color:#a1ada7;margin-left:5px}.count-warning{background:#fffaf2;border-color:#f3e7d2}.count-warning strong{color:#b28843}.detail-footnote{font-size:10px;color:#9baba7;line-height:1.6;margin:11px 0 25px}.errors-heading{display:flex;align-items:center;gap:8px;margin-bottom:14px}.error-code{display:block;font-size:10px;color:#b5873f;margin:3px 0 5px}.error-description{margin:0;font-size:11px;color:#718584;line-height:1.7}.errors-table :deep(th.el-table__cell){font-size:11px;background:#f7f9f8;color:#8a9d98;font-weight:500}.errors-table :deep(td.el-table__cell){font-size:11px;padding:13px 0;color:#647a74;vertical-align:top}.error-pagination{display:flex;justify-content:flex-end;margin-top:12px}.detail-tip{margin-top:24px;font-size:11px;color:#8c9e98;display:flex;align-items:center;gap:7px;line-height:1.7}.detail-tip>svg{flex-shrink:0}.running-callout{display:flex;align-items:center;gap:11px;background:#eef7f4;border-radius:8px;padding:13px;margin-bottom:13px;color:#398d75}.running-indicator{width:7px;height:7px;flex-shrink:0;background:#3a9d7e;border-radius:50%;animation:pulse 1.4s infinite}.running-callout strong{font-size:12px;display:block}.running-callout div>span{font-size:10px;color:#83a296;display:block;margin-top:5px}@keyframes pulse{50%{opacity:.3}}@media(max-width:1200px){.format-card{padding:16px 12px;gap:10px}.extension-label{display:none}.format-card p{font-size:10px}}@media(max-width:850px){.format-grid{grid-template-columns:1fr;gap:10px}.format-card{padding:13px 16px}.extension-label{display:block}.table-toolbar{flex-wrap:wrap}.task-search{width:100%}.toolbar-spacer{display:none}.table-footer{align-items:flex-start;gap:10px;flex-direction:column}.heading-actions{margin-top:15px}.execution-caption{gap:8px;flex-direction:column}.detail-file h2{font-size:13px}.count-card{padding:12px}.count-card strong{font-size:22px}.count-grid{gap:7px}}
</style>
