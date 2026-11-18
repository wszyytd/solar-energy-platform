<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { assets, metrics } from '../api/energy/catalog.js'
import { buildTelemetry } from '../api/energy/query.js'
import { exportStore } from '../api/energy/exports.js'
import { session } from '../stores/session.js'
import { delay, downloadText } from '../utils/data.js'

defineOptions({ name: 'EnergyExport' })
const route = useRoute()
const router = useRouter()
const task = ref(null)
const lookupId = ref('')
const loading = ref(false)
const downloading = ref(false)
const error = ref(null)
const scenario = ref('success')
let timer = null
let requestSequence = 0
let alive = true

const statusMap = {
  QUEUED: { label: '排队中', type: 'info', description: '申请已接收，等待生成导出文件。' },
  RUNNING: { label: '生成中', type: 'warning', description: '正在按所选数据范围生成 CSV 文件。' },
  SUCCESS: { label: '已完成', type: 'success', description: 'CSV 已准备好，可以下载本次查询的数据快照。' },
  FAILED: { label: '失败', type: 'danger', description: '本次文件生成失败，请查看下方原因。' },
  INTERRUPTED: { label: '已中断', type: 'warning', description: '本次执行已中断，原查询条件保持不变。' },
}
const status = computed(() => statusMap[task.value?.status] || statusMap.QUEUED)
const pending = computed(() => ['QUEUED', 'RUNNING'].includes(task.value?.status))
const canRetry = computed(() => ['FAILED', 'INTERRUPTED'].includes(task.value?.status) && task.value?.failureCode !== 'SNAPSHOT_CHANGED')
const snapshotChanged = computed(() => task.value?.failureCode === 'SNAPSHOT_CHANGED')
const currentStep = computed(() => task.value?.status === 'SUCCESS' ? 3 : task.value?.status === 'QUEUED' ? 1 : 2)

function time(value) {
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value))
}
function stopPolling() { if (timer) clearTimeout(timer); timer = null }
function showError(cause) { error.value = { message: cause.message || '导出操作失败，请重试', code: cause.code || 400 }; task.value = null }
function poll(id) {
  stopPolling()
  if (!alive || !pending.value) return
  timer = setTimeout(() => {
    if (!alive || task.value?.id !== id) return
    try { task.value = exportStore.get(id, session.role); if (pending.value) poll(id) }
    catch (cause) { showError(cause) }
  }, 450)
}
async function createTask(query, selectedScenario = 'success') {
  const sequence = ++requestSequence
  const owner = session.role
  stopPolling(); loading.value = true; error.value = null; task.value = null
  try {
    await delay(180)
    if (!alive || sequence !== requestSequence || owner !== session.role) return
    const result = buildTelemetry(query)
    task.value = exportStore.create(query, {
      owner, rows: result.rows, scenario: selectedScenario,
      assetName: assets.find(asset => asset.id === query.assetId)?.name || query.assetId,
      metricName: metrics.find(metric => metric.id === query.metricId)?.name || query.metricId,
    })
    lookupId.value = task.value.id
    const id = task.value.id
    // Consume the creation parameters once. A remount, identity switch or refresh
    // now resolves this task ID instead of silently creating another task.
    await router.replace({ path: '/energy/export', query: { id } })
    if (alive && sequence === requestSequence) poll(id)
  } catch (cause) { if (sequence === requestSequence) showError(cause) }
  finally { if (sequence === requestSequence) loading.value = false }
}
async function lookup(id = lookupId.value) {
  const value = String(id || '').trim()
  if (!value) { ElMessage.warning('请输入任务编号'); return }
  const sequence = ++requestSequence
  stopPolling(); loading.value = true; error.value = null; task.value = null
  try {
    await delay(220)
    if (!alive || sequence !== requestSequence) return
    task.value = exportStore.get(value, session.role)
    lookupId.value = value
    poll(value)
  } catch (cause) { if (sequence === requestSequence) showError(cause) }
  finally { if (sequence === requestSequence) loading.value = false }
}
function retry() {
  try { error.value = null; task.value = exportStore.retry(task.value.id, session.role); poll(task.value.id) }
  catch (cause) { ElMessage.error(cause.message) }
}
async function download() {
  downloading.value = true
  try {
    // The in-memory adapter rechecks ownership and completion before creating CSV.
    const result = exportStore.download(task.value.id, session.role)
    downloadText(result.filename, result.body, result.contentType)
    ElMessage.success(`已下载 ${result.rowCount} 行合成演示数据`)
  } catch (cause) { ElMessage.error(cause.message) }
  finally { downloading.value = false }
}
function backToQuery() {
  router.push({ path: '/energy/history', query: task.value ? { ...task.value.query } : {} })
}
function applyRoute() {
  ++requestSequence; stopPolling(); error.value = null; task.value = null; loading.value = false
  const keys = ['assetId', 'metricId', 'start', 'end', 'layer']
  if (route.query.id) { lookup(String(route.query.id)); return }
  if (!keys.some(key => route.query[key])) return
  if (!keys.every(key => typeof route.query[key] === 'string' && route.query[key])) {
    error.value = { code: 400, message: '导出条件不完整，请从历史查询选择资产、指标、时间范围和数据层后重新申请。' }
    return
  }
  createTask(Object.fromEntries(keys.map(key => [key, route.query[key]])))
}
watch(() => route.fullPath, applyRoute, { immediate: true })
watch(() => session.role, () => {
  const id = typeof route.query.id === 'string' ? route.query.id : task.value?.id
  ++requestSequence; stopPolling(); task.value = null; loading.value = false
  if (id) lookup(id)
  else if (route.query.assetId) error.value = { code: 409, message: '演示身份已切换。原申请已停止，请返回历史查询确认权限后重新申请。' }
})
onBeforeUnmount(() => { alive = false; ++requestSequence; stopPolling() })
</script>

<template>
  <div class="export-view">
    <header class="page-heading">
      <div>
        <div class="eyebrow">DATA EXPORT</div>
        <h1 class="page-title">导出任务<span class="title-dot"></span></h1>
        <p class="page-subtitle">把查询结果带走，让每一份数据都有据可循。</p>
      </div>
      <el-button @click="backToQuery"><AppIcon name="arrow-left" :size="16" />返回历史查询</el-button>
    </header>

    <div class="export-notice">
      <span class="notice-icon"><AppIcon name="info" :size="18" /></span>
      <div><strong>当前为交互原型 · MOCK</strong><p>任务与权限均为浏览器内存模拟，下载内容为合成数据。尚未接入后端任务接口与 JWT 鉴权。</p></div>
    </div>

    <div class="export-layout">
      <section class="panel task-panel" aria-live="polite" v-loading="loading">
        <div class="panel-header">
          <div><h2 class="section-title">{{ task ? '本次导出' : '导出详情' }}</h2><p class="muted panel-caption">{{ task ? '当前任务的数据范围与执行状态' : '从历史查询发起，或输入任务编号查看' }}</p></div>
          <el-tag v-if="task" :type="status.type" effect="light">{{ status.label }}</el-tag>
          <span v-else class="tag">CSV</span>
        </div>

        <div v-if="error" class="error-result">
          <span class="error-symbol"><AppIcon :name="error.code === 403 ? 'shield' : 'info'" :size="32" /></span>
          <span class="error-code">{{ error.code === 403 ? 'ACCESS RESTRICTED' : 'REQUEST UNAVAILABLE' }}</span>
          <h3>{{ error.code === 403 ? '这份任务不属于当前身份' : error.code === 404 ? '没有找到这个任务' : '暂时未能创建导出' }}</h3>
          <p>{{ error.message }}</p>
          <el-button type="primary" @click="backToQuery">返回历史查询</el-button>
          <span class="muted result-note">权限错误仅为界面演示；真实权限由 Java 后端强制校验。</span>
        </div>

        <template v-else-if="task">
          <div class="task-body">
            <div class="task-identity">
              <span class="file-icon"><AppIcon name="file" :size="26" /><small>CSV</small></span>
              <div class="identity-text"><span class="muted">任务编号</span><strong class="mono">{{ task.id }}</strong><p>{{ status.description }}</p></div>
            </div>

            <div class="execution-steps" aria-label="导出执行阶段">
              <div v-for="(label, index) in ['提交申请', '生成文件', '下载 CSV']" :key="label" class="execution-step" :class="{ done: currentStep > index + 1 || task.status === 'SUCCESS', current: currentStep === index + 1 && task.status !== 'SUCCESS' }">
                <span class="step-marker"><AppIcon v-if="currentStep > index + 1 || task.status === 'SUCCESS'" name="check" :size="13" /><template v-else>{{ index + 1 }}</template></span>
                <span>{{ label }}</span>
              </div>
            </div>

            <div v-if="pending" class="pending-message"><span class="pulse-dot"></span>模拟任务正在执行，状态将自动更新。没有总进度，不显示估算百分比。</div>
            <el-alert v-if="task.error" :title="task.error" :type="snapshotChanged ? 'warning' : 'error'" :closable="false" show-icon class="task-error" />

            <dl class="task-details">
              <div><dt>目标资产</dt><dd>{{ task.assetName }}</dd></div>
              <div><dt>导出指标</dt><dd>{{ task.metricName }}</dd></div>
              <div class="full-row"><dt>时间范围 <span>· 北京时间</span></dt><dd>{{ time(task.query.start) }}<span class="range-arrow">→</span>{{ time(task.query.end) }}<small>前闭后开区间 [start, end)</small></dd></div>
              <div><dt>数据层级</dt><dd><el-tag :type="task.query.layer === 'RAW' ? 'warning' : 'success'" size="small" effect="plain">{{ task.query.layer === 'RAW' ? 'RAW · 原始数据' : 'STANDARD · 标准数据' }}</el-tag></dd></div>
              <div><dt>文件数据行数</dt><dd>{{ task.rowCount === null ? '生成后显示' : `${task.rowCount.toLocaleString()} 行` }}</dd></div>
              <div><dt>申请时间</dt><dd>{{ time(task.createdAt) }}</dd></div>
              <div><dt>执行次数</dt><dd>第 {{ task.attempt }} 次</dd></div>
            </dl>
            <div v-if="task.status === 'SUCCESS' && task.rowCount === 0" class="zero-note">当前范围没有有效采样点。CSV 仅包含表头，不补零、不生成额外数据。</div>
            <div class="task-actions">
              <div><AppIcon name="shield" :size="16" /><span>仅当前演示身份可访问</span></div>
              <el-button v-if="task.status === 'SUCCESS'" type="primary" :loading="downloading" @click="download"><AppIcon name="download" :size="17" />下载 CSV</el-button>
              <el-button v-else-if="snapshotChanged" type="primary" @click="backToQuery">重新查询并申请</el-button>
              <el-button v-else-if="canRetry" type="primary" @click="retry"><AppIcon name="refresh" :size="16" />重试生成</el-button>
              <el-button v-else disabled>{{ task.status === 'QUEUED' ? '等待执行' : '正在生成' }}</el-button>
            </div>
          </div>
        </template>

        <div v-else class="export-empty">
          <div class="empty-art"><span class="art-orbit"></span><span class="art-file"><AppIcon name="download" :size="32" /><span>CSV</span></span><span class="art-dot one"></span><span class="art-dot two"></span></div>
          <div class="eyebrow">YOUR DATA, READY TO GO</div>
          <h3>下一份数据，从一次查询开始</h3>
          <p>选好资产、指标和时间范围，申请导出后<br>就能在这里查看状态并下载 CSV。</p>
          <el-button type="primary" @click="backToQuery">前往历史查询<AppIcon name="arrow-right" :size="16" /></el-button>
          <div class="empty-flow"><span><b>01</b>筛选数据</span><i>→</i><span><b>02</b>申请导出</span><i>→</i><span><b>03</b>下载 CSV</span></div>
        </div>
      </section>

      <aside class="export-aside">
        <section class="panel lookup-panel">
          <div class="aside-heading"><AppIcon name="search" :size="18" /><h2 class="section-title">按编号查看</h2></div>
          <p class="muted">已有任务编号？输入后查看执行状态。</p>
          <form @submit.prevent="lookup()">
            <label for="export-task-id">导出任务编号</label>
            <el-input id="export-task-id" v-model="lookupId" placeholder="例如 EXP-…" clearable :maxlength="80" aria-label="导出任务编号" />
            <el-button native-type="submit" :loading="loading" class="lookup-button">查看任务<AppIcon name="arrow-right" :size="16" /></el-button>
          </form>
          <p class="lookup-hint">原型仅支持本次页面会话创建的任务；刷新后清空，不支持跨设备查询。</p>
        </section>

        <section class="export-guide">
          <h3><AppIcon name="info" :size="18" />关于导出</h3>
          <ul>
            <li><span class="guide-mark"></span><div><strong>与查询条件保持一致</strong><p>资产、指标、时间区间和数据层级沿用历史查询，缺失点不会补零。</p></div></li>
            <li><span class="guide-mark"></span><div><strong>Excel 友好的 CSV</strong><p>使用 UTF-8 BOM，保留单位、质量和来源，并标记合成演示数据。</p></div></li>
            <li><span class="guide-mark"></span><div><strong>暂无历史任务列表</strong><p>后端当前仅支持按编号查详情。本页不使用浏览器缓存伪装后台历史。</p></div></li>
          </ul>
        </section>

        <section class="demo-checks">
          <div><span class="demo-label">原型验收</span><el-button link type="primary" @click="lookup('DEMO-403')">演示无权限</el-button></div>
          <template v-if="task && !pending">
            <label for="export-scenario">模拟执行结果</label>
            <div class="scenario-row"><el-select id="export-scenario" v-model="scenario" aria-label="模拟执行结果"><el-option label="正常完成" value="success" /><el-option label="生成失败" value="failure" /><el-option label="执行中断" value="interrupted" /><el-option label="数据快照变化" value="snapshot" /></el-select><el-button @click="createTask({ ...task.query }, scenario)">新建演示</el-button></div>
          </template>
        </section>
      </aside>
    </div>

    <div class="export-footnote"><AppIcon name="shield" :size="15" /><span>MOCK 模式不访问生产数据。真实联调时，CSV 下载需携带认证并先检查 HTTP 状态及 JSON 业务错误。</span></div>
  </div>
</template>

<style scoped>
.export-view{max-width:1440px;margin:0 auto}.page-heading{display:flex;align-items:center;justify-content:space-between;gap:20px}.page-heading .el-button{gap:7px}.page-title{display:flex;align-items:center;gap:10px}.title-dot{width:7px;height:7px;background:#49a286;border-radius:50%;display:inline-block}.export-notice{display:flex;gap:12px;padding:16px 18px;margin:24px 0;background:#f0f6f3;border:1px solid #dae9e0;border-radius:12px;color:#4b6a5e}.notice-icon{width:27px;height:27px;display:grid;place-items:center;flex-shrink:0;color:#3a8067}.export-notice strong{font-size:12px;font-weight:650}.export-notice p{font-size:12px;margin:5px 0 0;line-height:1.7}.export-layout{display:grid;grid-template-columns:minmax(0,1fr) 318px;gap:22px;align-items:start}.task-panel{overflow:hidden;min-height:580px}.panel-header{padding:24px 26px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #edf0ed}.panel-caption{font-size:12px;margin:7px 0 0}.task-body{padding:26px}.task-identity{display:flex;gap:16px;align-items:center}.file-icon{height:64px;width:58px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;background:#eaf4ee;color:#247457;border-radius:12px;flex-shrink:0}.file-icon small{font-size:9px;letter-spacing:2px;font-weight:700}.identity-text{min-width:0}.identity-text>span{font-size:11px}.identity-text strong{display:block;font-size:15px;color:#263c32;margin-top:5px;word-break:break-all}.identity-text p{font-size:12px;line-height:1.6;color:#859088;margin:6px 0 0}.execution-steps{display:flex;margin:28px 0;background:#f7f9f7;padding:17px 18px;border-radius:10px;gap:12px}.execution-step{display:flex;align-items:center;gap:8px;flex:1;color:#9ca59f;font-size:12px;position:relative;white-space:nowrap}.execution-step:not(:last-child):after{content:'';height:1px;background:#dce4df;flex:1;margin-left:8px}.step-marker{display:grid;place-items:center;width:23px;height:23px;background:#e9eeea;border-radius:50%;font-size:11px;flex-shrink:0}.execution-step.done{color:#31775a}.execution-step.done .step-marker{background:#dcece3;color:#2c7854}.execution-step.current{color:#2c7854;font-weight:600}.execution-step.current .step-marker{color:white;background:#348367}.pending-message{display:flex;align-items:center;gap:9px;font-size:12px;line-height:1.7;color:#79877d;padding:0 0 18px}.pulse-dot{height:6px;width:6px;background:#3c9b77;border-radius:50%;flex-shrink:0;animation:pulse 1.5s infinite}.task-error{margin-bottom:20px}.task-details{display:grid;grid-template-columns:1fr 1fr;margin:0;gap:23px 26px}.task-details>div{min-width:0}.task-details dt{font-size:12px;color:#929b95;margin-bottom:8px}.task-details dt span{font-size:10px}.task-details dd{margin:0;color:#39473f;font-size:13px;line-height:1.7;overflow-wrap:anywhere}.task-details .full-row{grid-column:1/-1}.range-arrow{padding:0 12px;color:#a5afa8}.task-details dd small{display:block;font-size:11px;color:#a0a9a3;margin-top:4px}.task-actions{border-top:1px solid #edf0ed;margin-top:28px;padding-top:22px;display:flex;justify-content:space-between;gap:14px;align-items:center}.task-actions>div{display:flex;gap:7px;align-items:center;font-size:11px;color:#8c9890}.task-actions .el-button{gap:7px}.zero-note{background:#f8faf8;color:#7e8e82;padding:12px;border-radius:8px;font-size:12px;margin-top:20px}.export-aside{display:grid;gap:20px}.lookup-panel{padding:23px}.aside-heading{display:flex;align-items:center;gap:9px;color:#527363}.lookup-panel>.muted{font-size:12px;line-height:1.8;margin:12px 0 20px}.lookup-panel label,.demo-checks>label{font-size:11px;color:#89968d;display:block;margin-bottom:8px}.lookup-button{width:100%;margin-top:12px;display:flex;justify-content:space-between;color:#396c54;background:#f5f9f6;border-color:#dbe7df}.lookup-hint{font-size:11px;line-height:1.9;color:#a0a9a2;border-top:1px solid #edf0ed;padding-top:15px;margin:17px 0 0}.export-guide{padding:24px;border-radius:14px;background:#edf2ec;border:1px solid #e2e9e0}.export-guide h3{display:flex;gap:9px;align-items:center;color:#466450;font-size:13px;margin:0 0 22px;font-weight:600}.export-guide ul{list-style:none;padding:0;margin:0;display:grid;gap:20px}.export-guide li{display:flex;gap:10px}.guide-mark{height:5px;width:5px;background:#8da48c;border-radius:50%;flex-shrink:0;margin-top:6px}.export-guide strong{font-size:12px;color:#4b6251;font-weight:600}.export-guide p{font-size:11px;line-height:1.9;color:#849280;margin:6px 0 0}.export-empty{text-align:center;padding:39px 25px 33px}.empty-art{height:138px;width:180px;position:relative;margin:0 auto 20px;display:grid;place-items:center}.art-orbit{width:130px;height:130px;position:absolute;border:1px dashed #dce7df;border-radius:50%}.art-file{height:82px;width:68px;border:1px solid #d5e5da;box-shadow:0 8px 25px #dce9df66;transform:rotate(-6deg);color:#39815d;background:#f5f9f4;border-radius:11px;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:7px}.art-file>span{font-size:10px;letter-spacing:2px;font-weight:600}.art-dot{position:absolute;border-radius:50%;background:#c0d5c5}.art-dot.one{width:8px;height:8px;right:26px;top:22px}.art-dot.two{width:5px;height:5px;left:20px;bottom:31px;background:#e0d7bc}.export-empty .eyebrow{font-size:9px;letter-spacing:2px;color:#94a28f}.export-empty h3{font-size:20px;font-weight:550;color:#374c3c;margin:12px 0}.export-empty p{font-size:13px;line-height:1.9;color:#929c94;margin:0 0 25px}.export-empty .el-button{gap:12px}.empty-flow{display:flex;align-items:center;justify-content:center;gap:16px;margin-top:38px;border-top:1px solid #f0f2ef;padding-top:25px;font-size:11px;color:#8c988f}.empty-flow span{white-space:nowrap}.empty-flow b{font-size:10px;font-weight:500;background:#f1f5f0;color:#829880;padding:4px 5px;border-radius:4px;margin-right:7px}.empty-flow i{font-style:normal;color:#c6cec7}.error-result{padding:60px 30px 45px;text-align:center;display:flex;flex-direction:column;align-items:center}.error-symbol{height:72px;width:72px;background:#f8eee7;color:#b58b69;border-radius:50%;display:grid;place-items:center;margin-bottom:22px}.error-code{letter-spacing:1.5px;font-size:9px;color:#b29c86}.error-result h3{font-size:20px;color:#515a50;margin:15px 0}.error-result>p{font-size:13px;line-height:1.9;color:#8d978e;max-width:370px;margin:0 0 25px}.result-note{font-size:10px;margin-top:22px;line-height:1.8}.demo-checks{padding:0 3px}.demo-checks>div:first-child{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}.demo-label{font-size:10px;color:#9ba89e;letter-spacing:1px}.demo-checks .el-button{font-size:11px}.scenario-row{display:flex;gap:8px}.scenario-row .el-select{flex:1;min-width:0}.export-footnote{display:flex;gap:7px;justify-content:center;align-items:center;font-size:10px;color:#a3ada5;margin-top:25px;line-height:1.8}.export-footnote svg{flex-shrink:0}@keyframes pulse{50%{opacity:.3}}@media(prefers-reduced-motion:reduce){.pulse-dot{animation:none}}@media(max-width:1200px){.export-layout{grid-template-columns:minmax(0,1fr) 280px}.task-body,.panel-header{padding:22px}.task-details{gap:20px}.task-identity{gap:12px}.execution-steps{padding:15px 12px;gap:8px}.execution-step{font-size:11px;gap:5px}.execution-step:not(:last-child):after{margin-left:3px}}@media(max-width:1000px){.export-layout{grid-template-columns:1fr}.export-aside{grid-template-columns:1fr 1fr;align-items:start}.demo-checks{grid-column:1/-1}.task-panel{min-height:0}.export-empty{padding-bottom:30px}}@media(max-width:640px){.page-heading{align-items:flex-start}.page-heading>.el-button{font-size:11px;padding:8px}.export-notice{margin-top:20px;padding:13px}.export-aside{grid-template-columns:1fr}.task-body,.panel-header{padding:19px}.task-details{grid-template-columns:1fr}.task-details .full-row{grid-column:auto}.range-arrow{padding:0 5px}.task-actions{align-items:flex-start}.task-actions>div{font-size:10px}.empty-flow{gap:9px;font-size:10px}.empty-flow b{display:none}.identity-text strong{font-size:12px}.execution-step{font-size:10px}.execution-steps{padding:13px 10px}.export-footnote{align-items:flex-start}.export-empty h3{font-size:18px}}
</style>
