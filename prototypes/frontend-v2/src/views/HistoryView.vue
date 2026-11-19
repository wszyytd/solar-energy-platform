<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import * as echarts from 'echarts/core'
import { LineChart, BarChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { serviceAreas, assets, assetMetrics, DEMO_DATE } from '../api/energy/catalog.js'
import { buildTelemetry, historyRouteSelection } from '../api/energy/query.js'
import { session } from '../stores/session.js'
import { beijingISO, delay } from '../utils/data.js'

defineOptions({ name: 'EnergyHistory' })
echarts.use([LineChart, BarChart, GridComponent, TooltipComponent, CanvasRenderer])
const router = useRouter()
const route = useRoute()
const areaId = ref('area-1'), assetId = ref('pv-1'), metricId = ref('active-power')
const dates = ref([DEMO_DATE, '2026-11-17']), layer = ref('STANDARD'), granularity = ref('hour')
const result = ref(null), loading = ref(false), error = ref(''), activeTab = ref('trend'), page = ref(1)
const chartElement = ref(null)
const focusedTimestamp = ref(''), focusHint = ref(''), focusWarning = ref(false)
const areaAssets = computed(() => assets.filter(a => a.areaId === areaId.value))
const availableMetrics = computed(() => assetMetrics(assetId.value))
const selectedAsset = computed(() => assets.find(a => a.id === assetId.value))
const selectedMetric = computed(() => availableMetrics.value.find(m => m.id === metricId.value))
const stats = computed(() => result.value?.statistics)
const unit = computed(() => result.value?.meta.unit || selectedMetric.value?.unit || '')
const isEnergy = computed(() => selectedMetric.value?.kind === 'interval')
const visibleRows = computed(() => result.value?.rows.slice((page.value - 1) * 8, page.value * 8) || [])
const hasRows = computed(() => !!result.value?.rows.length)
let chart, resizeObserver, requestEpoch = 0, selectionEpoch = 0, disposed = false
let requestedFocus = '', requestedTab = ''

const qualityNames = { VALID: '有效', UNVERIFIED: '未确认', MISSING: '缺失', PARTIAL: '部分覆盖' }
const num = (value, digits = 1) => value == null ? '—' : Number(value).toLocaleString('zh-CN', { maximumFractionDigits: digits, minimumFractionDigits: digits })
const stamp = value => value ? value.replace('T', ' ').replace('+08:00', '') : '—'
const beijingTime = value => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value))

function invalidate() {
  requestEpoch++
  loading.value = false
  result.value = null
  error.value = ''
  page.value = 1
  requestedFocus = ''
  requestedTab = ''
  focusedTimestamp.value = ''
  focusHint.value = ''
  focusWarning.value = false
  chart?.dispose()
  chart = undefined
}
watch(areaId, () => { assetId.value = ''; metricId.value = '' })
watch(assetId, () => { metricId.value = assetMetrics(assetId.value)[0]?.id || '' })
watch([areaId, assetId, metricId, dates, layer, granularity], invalidate, { deep: true })
watch(() => session.role, role => {
  if (role !== 'admin' && layer.value === 'RAW') {
    layer.value = 'STANDARD'
    ElMessage.info('当前演示角色没有 RAW 权限，已切回标准层，请重新查询')
  }
})

function applyEvidenceFocus(data) {
  if (requestedTab === 'details') activeTab.value = 'details'
  focusedTimestamp.value = ''
  focusHint.value = ''
  focusWarning.value = false
  if (!requestedFocus) return
  activeTab.value = 'details'
  const time = Date.parse(requestedFocus)
  if (!/(?:Z|[+-]\d{2}:\d{2})$/.test(requestedFocus) || !Number.isFinite(time)) {
    focusWarning.value = true
    focusHint.value = '溯源定位时间缺少有效时区或格式错误；当前仅展示所选范围的真实记录。'
    return
  }
  if (time < Date.parse(data.meta.start) || time >= Date.parse(data.meta.end)) {
    focusWarning.value = true
    focusHint.value = '溯源定位时间不在当前查询范围内；请调整筛选，不会生成替代记录。'
    return
  }
  const index = data.rows.findIndex(row => Date.parse(row.timestamp) === time)
  if (index >= 0) {
    const row = data.rows[index]
    focusedTimestamp.value = row.timestamp
    page.value = Math.floor(index / 8) + 1
    focusHint.value = `已定位至 ${beijingTime(time)}（北京时间） · 来源 ${row.source} · 第 ${page.value} 页`
    return
  }
  const nextIndex = data.rows.findIndex(row => Date.parse(row.timestamp) > time)
  const nearestIndex = nextIndex >= 0 ? nextIndex : data.rows.length - 1
  page.value = nearestIndex >= 0 ? Math.floor(nearestIndex / 8) + 1 : 1
  focusWarning.value = true
  focusHint.value = `${beijingTime(time)}（北京时间）没有原始采样记录；${data.rows.length ? `已展示相邻采样所在的第 ${page.value} 页` : '当前范围也没有其他记录'}。缺失不补零，不伪造记录。`
}

function focusRowClass({ row }) {
  return row.timestamp === focusedTimestamp.value ? 'evidence-focused-row' : ''
}

async function runQuery() {
  const epoch = ++requestEpoch
  loading.value = true
  error.value = ''
  page.value = 1
  try {
    if (!dates.value?.[0] || !dates.value?.[1]) throw new Error('请选择开始和结束日期')
    if (layer.value === 'RAW' && session.role !== 'admin') throw new Error('当前演示角色没有 RAW 层查看权限')
    await delay(360)
    const data = buildTelemetry({
      assetId: assetId.value, metricId: metricId.value,
      start: beijingISO(dates.value[0]), end: beijingISO(dates.value[1]),
      layer: layer.value, granularity: granularity.value,
    })
    if (disposed || epoch !== requestEpoch) return
    result.value = data
    applyEvidenceFocus(data)
  } catch (e) {
    if (disposed || epoch !== requestEpoch) return
    result.value = null
    error.value = e.message || '查询失败，请稍后重试'
  } finally {
    if (!disposed && epoch === requestEpoch) {
      loading.value = false
      await nextTick()
      renderChart()
    }
  }
}

async function chooseScenario(kind) {
  const selection = ++selectionEpoch
  areaId.value = kind === 'empty' ? 'area-2' : 'area-1'
  await nextTick()
  if (disposed || selection !== selectionEpoch) return
  assetId.value = kind === 'energy' ? 'meter-1' : kind === 'empty' ? 'pv-2' : 'pv-1'
  dates.value = [DEMO_DATE, '2026-11-17']
  layer.value = 'STANDARD'
  granularity.value = 'hour'
  await nextTick()
  if (disposed || selection !== selectionEpoch) return
  metricId.value = kind === 'energy' ? 'interval-energy' : 'active-power'
  await nextTick()
  if (disposed || selection !== selectionEpoch) return
  await runQuery()
}

async function applyRouteSelection() {
  const selection = ++selectionEpoch
  invalidate()
  try {
    const target = historyRouteSelection(route.query, assets)
    areaId.value = target.areaId
    await nextTick()
    if (disposed || selection !== selectionEpoch) return
    assetId.value = target.assetId
    dates.value = target.dates
    layer.value = target.layer
    granularity.value = 'hour'
    await nextTick()
    if (disposed || selection !== selectionEpoch) return
    metricId.value = target.metricId
    await nextTick()
    if (disposed || selection !== selectionEpoch) return
    requestedFocus = typeof route.query.focus === 'string' ? route.query.focus : ''
    requestedTab = typeof route.query.tab === 'string' ? route.query.tab : ''
    await runQuery()
  } catch (cause) {
    if (disposed || selection !== selectionEpoch) return
    error.value = cause.message || '链接中的查询参数无效，请重新选择筛选条件'
  }
}

function requestExport() {
  if (!hasRows.value) return ElMessage.warning('当前筛选没有可导出的数据')
  const { assetId, metricId, start, end, layer } = result.value.meta
  router.push({ path: '/energy/export', query: { assetId, metricId, start, end, layer } })
}

function renderChart() {
  if (disposed || activeTab.value !== 'trend' || !chartElement.value || !hasRows.value || layer.value === 'RAW') return
  chart?.dispose()
  chart = echarts.init(chartElement.value)
  const data = result.value
  const energy = data.meta.kind === 'interval'
  chart.setOption({
    animationDuration: 550,
    textStyle: { fontFamily: 'Inter, "Microsoft YaHei", sans-serif', color: '#7d8b8e' },
    grid: { left: 18, right: 24, top: 28, bottom: 12, containLabel: true },
    tooltip: {
      trigger: 'axis', backgroundColor: '#fff', borderColor: '#e1ebe7', borderWidth: 1,
      padding: [12, 16], textStyle: { color: '#24423e', fontSize: 12 },
      extraCssText: 'border-radius:10px;box-shadow:0 6px 30px rgba(22,60,50,.1);',
      axisPointer: { type: energy ? 'shadow' : 'line', lineStyle: { color: '#99cabc', type: 'dashed' } },
      formatter(items) {
        const p = items[0]?.data
        if (!p) return ''
        return `<div style="color:#7d8b8e;margin-bottom:8px">${stamp(p.timestamp)} · 北京时间</div><div style="font-weight:600;font-size:15px">${p.value[1] == null ? '缺失' : num(p.value[1]) + ' ' + data.meta.unit}</div><div style="margin-top:7px;font-size:11px;color:#80908b">质量：${qualityNames[p.quality]} · 模拟数据</div>`
      },
    },
    xAxis: {
      type: 'time', min: Date.parse(data.meta.start), max: Date.parse(data.meta.end), splitNumber: 8,
      axisLine: { lineStyle: { color: '#e7eeea' } }, axisTick: { show: false },
      axisLabel: { color: '#889591', fontSize: 11, margin: 16, hideOverlap: true, formatter: value => Date.parse(data.meta.end) - Date.parse(data.meta.start) > 86_400_000 ? new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).format(new Date(value)) : beijingTime(value) },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value', name: data.meta.unit, nameTextStyle: { color: '#8a9893', padding: [0, 0, 8, 4], align: 'left' },
      axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { color: '#889591', fontSize: 11 },
      splitLine: { lineStyle: { color: '#edf2ef', type: 'dashed' } },
    },
    series: [{
      name: selectedMetric.value?.name, type: energy ? 'bar' : 'line',
      data: data.chartPoints.map(p => ({ ...p, value: [Date.parse(p.timestamp), p.value] })),
      connectNulls: false, smooth: false, symbol: 'circle', symbolSize: 5, showSymbol: false,
      barMaxWidth: 30, lineStyle: { color: '#1b967d', width: 2.7 },
      itemStyle: { color: '#299e86', borderRadius: [3, 3, 0, 0] },
      emphasis: { focus: 'series', itemStyle: { color: '#16856e', borderColor: '#fff', borderWidth: 2 } },
      areaStyle: energy ? undefined : { color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: 'rgba(35,158,126,.20)' }, { offset: 1, color: 'rgba(35,158,126,.015)' }]) },
    }],
  })
}

watch(activeTab, async () => { await nextTick(); renderChart() })
watch(() => route.query, applyRouteSelection)
onMounted(async () => {
  resizeObserver = new ResizeObserver(() => chart?.resize())
  const parent = document.querySelector('.history-view')
  if (parent) resizeObserver.observe(parent)
  await applyRouteSelection()
})
onBeforeUnmount(() => { disposed = true; requestEpoch++; selectionEpoch++; chart?.dispose(); resizeObserver?.disconnect() })
</script>

<template>
  <div class="history-view">
    <div class="page-heading">
      <div><div class="eyebrow">ENERGY DATA / ANALYTICS</div><h1 class="page-title">历史查询</h1><p class="page-subtitle">从每一个采样点，读懂能源的变化。</p></div>
      <div class="heading-actions"><el-button @click="chooseScenario('pv')"><AppIcon name="refresh" :size="15" />重置筛选</el-button><el-button type="primary" :disabled="!hasRows || loading" @click="requestExport"><AppIcon name="download" :size="16" />导出 CSV</el-button></div>
    </div>

    <section class="panel filter-panel" aria-label="历史数据筛选">
      <div class="filter-grid">
        <label class="filter-field"><span>服务区</span><el-select v-model="areaId" placeholder="选择服务区" aria-label="服务区"><el-option v-for="area in serviceAreas" :key="area.id" :value="area.id" :label="area.name" /></el-select></label>
        <label class="filter-field"><span>查询资产</span><el-select v-model="assetId" placeholder="选择资产" aria-label="查询资产"><el-option v-for="asset in areaAssets" :key="asset.id" :value="asset.id" :label="asset.name" /></el-select></label>
        <label class="filter-field"><span>数据指标</span><el-select v-model="metricId" placeholder="选择指标" aria-label="数据指标" :disabled="!assetId"><el-option v-for="metric in availableMetrics" :key="metric.id" :value="metric.id" :label="`${metric.name} (${metric.unit})`" /></el-select></label>
        <label class="filter-field date-field"><span>时间范围 <small>北京时间</small></span><el-date-picker v-model="dates" type="daterange" value-format="YYYY-MM-DD" format="YYYY/MM/DD" start-placeholder="开始日期" end-placeholder="结束日期" range-separator="—" :clearable="false" aria-label="查询时间范围" /></label>
      </div>
      <div class="filter-bottom"><div class="range-note"><AppIcon name="info" :size="14" />包含开始时刻，不含结束时刻；单次最多查询 31 天。</div><el-button type="primary" :loading="loading" @click="runQuery"><AppIcon v-if="!loading" name="search" :size="16" />查询数据</el-button></div>
    </section>

    <div class="demo-scenarios"><span class="demo-label"><i />模拟数据</span><span class="scenario-hint">试试这些场景</span><button :class="{ selected: assetId === 'pv-1' }" @click="chooseScenario('pv')">光伏功率</button><button :class="{ selected: assetId === 'meter-1' }" @click="chooseScenario('energy')">用能与缺失</button><button :class="{ selected: assetId === 'pv-2' }" @click="chooseScenario('empty')">无数据时段</button><span class="fixture-date">样例日期 2026.11.16</span></div>

    <div class="stats-grid" aria-label="查询统计">
      <article class="stat-card featured"><div class="stat-label">最新历史值 <span class="stat-symbol"><AppIcon name="activity" :size="16" /></span></div><div class="stat-value">{{ num(stats?.latest?.value) }}<small>{{ unit }}</small></div><div class="stat-foot"><span class="soft-status">{{ stats?.latest ? '历史采样' : '无数据' }}</span><span>{{ stats?.latest ? stamp(stats.latest.timestamp).slice(5, 16) : '等待查询结果' }}</span></div></article>
      <article class="stat-card"><div class="stat-label">{{ isEnergy ? '已覆盖区间用电量' : '区间最大值' }}<span class="stat-symbol"><AppIcon name="trending-up" :size="16" /></span></div><div class="stat-value">{{ num(isEnergy ? stats?.totalEnergy : stats?.max) }}<small>{{ unit }}</small></div><div class="stat-foot">{{ isEnergy ? '仅累计已有区间，不补算缺失量' : '按实际采样值统计，不累计为电量' }}</div></article>
      <article class="stat-card"><div class="stat-label">{{ isEnergy ? '区间最大 / 最小值' : '区间最小值' }}<span class="stat-symbol"><AppIcon name="trending-down" :size="16" /></span></div><div class="stat-value" :class="{ 'dual-value': isEnergy }">{{ isEnergy ? `${num(stats?.max)} / ${num(stats?.min)}` : num(stats?.min) }}<small>{{ unit }}</small></div><div class="stat-foot">{{ isEnergy ? '单个有效区间的用电量' : '零值保留，缺失值不补零' }}</div></article>
      <article class="stat-card"><div class="stat-label">有效数据条数<span class="stat-symbol"><AppIcon name="database" :size="16" /></span></div><div class="stat-value">{{ stats ? stats.count : '—' }}<small>条</small></div><div class="stat-foot">覆盖率 <strong>{{ stats?.coverage == null ? '—' : `${num(stats.coverage)}%` }}</strong><span v-if="stats?.missingCount" class="missing-dot">缺失 {{ stats.missingCount }} 个区间</span><span v-else-if="!isEnergy">采样覆盖率未定义</span></div></article>
    </div>

    <section class="panel results-panel">
      <div class="result-header"><div class="result-tabs"><button :class="{ active: activeTab === 'trend' }" @click="activeTab = 'trend'"><AppIcon name="chart" :size="16" />趋势分析</button><button :class="{ active: activeTab === 'details' }" @click="activeTab = 'details'"><AppIcon name="list" :size="16" />数据明细<span v-if="stats" class="count-bubble">{{ stats.count }}</span></button></div><div class="layer-switch"><span>数据层级</span><el-radio-group v-model="layer" size="small"><el-radio-button value="STANDARD">标准</el-radio-button><el-radio-button value="RAW" :disabled="session.role !== 'admin'">RAW</el-radio-button></el-radio-group></div></div>
      <div v-if="focusHint && !loading" class="focus-notice" :class="{ warning: focusWarning }" role="status" aria-live="polite"><AppIcon name="info" :size="16" /><span>{{ focusHint }}</span></div>
      <div v-if="loading" class="query-loading"><el-skeleton :rows="7" animated /><span>正在读取模拟数据…</span></div>
      <div v-else-if="error" class="query-empty"><div class="empty-symbol error-symbol"><AppIcon name="info" :size="28" /></div><h3>这次查询未完成</h3><p>{{ error }}</p><el-button @click="runQuery">重新查询</el-button></div>
      <div v-else-if="!result" class="query-empty"><div class="empty-symbol"><AppIcon name="search" :size="28" /></div><h3>筛选已更新</h3><p>点击「查询数据」，读取当前资产和时间范围的记录。</p><el-button type="primary" @click="runQuery">查询数据</el-button></div>
      <div v-else-if="!hasRows" class="query-empty"><div class="empty-symbol"><AppIcon name="chart" :size="28" /></div><h3>这段时间，还没有数据</h3><p>当前资产在所选时间范围内没有记录。调整筛选，或先导入一份数据。</p><div class="empty-actions"><el-button @click="chooseScenario('pv')">查看光伏示例</el-button><el-button type="primary" @click="router.push('/energy/import')">前往数据导入</el-button></div></div>
      <template v-else>
        <div v-if="layer === 'RAW'" class="raw-notice"><AppIcon name="info" :size="16" />RAW 层保留来源值和原始单位；未确认数据不绘制为已校验的标准曲线。当前仅展示明细。</div>
        <div v-if="activeTab === 'trend' && layer === 'STANDARD'" class="chart-content">
          <div class="chart-heading"><div><h2>{{ isEnergy ? '用能变化趋势' : selectedMetric?.name === '交流电压' ? '电压变化趋势' : '光伏功率趋势' }}<span class="standard-tag">标准数据</span></h2><p>{{ selectedAsset?.name }}<span class="asset-code">{{ selectedAsset?.code }}</span></p></div><div class="chart-controls"><span class="series-label"><i />{{ selectedMetric?.name }}</span><el-radio-group v-if="isEnergy" v-model="granularity" size="small" @change="nextTick(runQuery)"><el-radio-button value="hour">小时</el-radio-button><el-radio-button value="day">日</el-radio-button></el-radio-group><span v-else class="sampling-label">实际采样时刻</span></div></div>
          <div ref="chartElement" class="energy-chart" role="img" :aria-label="`${selectedAsset?.name}${selectedMetric?.name}趋势图，${stats.count}条有效记录，最大${stats.max}${unit}`" />
          <div class="chart-footer"><span><i class="green-dot" />{{ isEnergy ? `已有区间 ${stats.count} 条，缺失 ${stats.missingCount} 个区间；缺口不补零。` : '按实际采样时间展示；瞬时指标不累计为电量。' }}</span><span>北京时间 UTC+08:00</span></div>
        </div>
        <div v-else class="details-content"><div class="detail-intro"><span>{{ layer === 'RAW' ? '原始采样记录' : '标准采样记录' }}<small>按采样时间升序 · 每页 8 条</small></span><span class="data-source-badge">模拟数据 / {{ layer }}</span></div><el-table :data="visibleRows" :row-class-name="focusRowClass" style="width:100%" empty-text="暂无记录"><el-table-column prop="timestamp" label="采样时间（北京时间）" min-width="205"><template #default="{ row }"><span class="mono table-time">{{ stamp(row.timestamp) }}</span></template></el-table-column><el-table-column label="数值" min-width="110"><template #default="{ row }"><strong class="table-value">{{ num(row.value) }}</strong></template></el-table-column><el-table-column prop="unit" label="单位" width="85" /><el-table-column label="质量" width="110"><template #default="{ row }"><span class="quality-pill" :class="{ unverified: row.quality === 'UNVERIFIED' }"><i />{{ qualityNames[row.quality] }}</span></template></el-table-column><el-table-column prop="source" label="来源位置" min-width="235" /></el-table><div class="table-bottom"><span>共 {{ stats.count }} 条有效记录<span v-if="stats.missingCount"> · 缺失区间不作为零值记录</span></span><el-pagination v-model:current-page="page" :page-size="8" :total="stats.count" layout="prev, pager, next" small background /></div></div>
      </template>
    </section>
    <div class="history-footnote"><AppIcon name="info" :size="14" /><span>「历史采样」不代表设备在线。当前页面为本地交互原型，统计与曲线均来自合成样例；未连接真实后端。</span></div>
  </div>
</template>

<style scoped>
.history-view { min-width: 0; }
.heading-actions { display:flex; gap:10px; align-items:center; }
.heading-actions :deep(.el-button), .filter-bottom :deep(.el-button) { display:inline-flex; gap:7px; }
.filter-panel { padding:23px 25px 17px; }
.filter-grid { display:grid; grid-template-columns: 1fr 1.3fr 1.1fr 1.8fr; gap:20px; }
.filter-field { display:flex; min-width:0; flex-direction:column; gap:10px; color:#52675f; font-size:12px; font-weight:500; }
.filter-field>span { display:flex; gap:8px; align-items:center; }
.filter-field small { font-size:10px; color:#98a49f; font-weight:400; }
.filter-field :deep(.el-select), .filter-field :deep(.el-date-editor) { width:100%; }
.date-field :deep(.el-date-editor) { height:36px; box-sizing:border-box; }
.filter-bottom { display:flex; align-items:center; justify-content:space-between; margin-top:19px; padding-top:16px; border-top:1px solid #f0f3f1; }
.range-note { display:flex; align-items:center; gap:7px; font-size:11px; color:#93a09a; }
.demo-scenarios { display:flex; align-items:center; gap:11px; margin:17px 0 19px; color:#96a29c; font-size:11px; }
.demo-label { display:flex; align-items:center; gap:5px; color:#a78c43; border-right:1px solid #dfe7e1; padding-right:11px; }
.demo-label i { width:5px; height:5px; border-radius:50%; background:#c5a75a; }
.demo-scenarios button { border:1px solid transparent; background:transparent; color:#7e8f86; padding:4px 9px; cursor:pointer; border-radius:5px; font:inherit; }
.demo-scenarios button:hover, .demo-scenarios button.selected { background:#e6efea; color:#357f68; }
.fixture-date { margin-left:auto; font-family:Arial,sans-serif; }
.stats-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:16px; margin-bottom:22px; }
.stat-card { background:#fff; border:1px solid #e5ebe6; border-radius:10px; padding:19px 20px 18px; }
.stat-card.featured { background:linear-gradient(120deg,#f0f7f3,#f7faf7); border-color:#d6e9de; }
.stat-label { display:flex; align-items:center; justify-content:space-between; color:#7c8c83; font-size:12px; line-height:23px; }
.stat-symbol { display:inline-flex; color:#a2b5aa; }
.featured .stat-symbol { color:#62a88a; }
.stat-value { font-family:Inter,"Segoe UI",Arial,sans-serif; font-size:32px; font-weight:600; letter-spacing:-1px; line-height:1.35; margin:9px 0 10px; color:#263f34; white-space:nowrap; }
.featured .stat-value { color:#248264; }
.stat-value small { font-size:12px; font-weight:400; color:#8b9991; margin-left:8px; letter-spacing:0; }
.stat-value.dual-value { font-size:27px; }
.stat-foot { display:flex; align-items:center; gap:7px; color:#9aa59e; font-size:10px; min-height:19px; flex-wrap:wrap; }
.stat-foot strong { color:#697f70; font-size:11px; font-weight:500; }
.soft-status { border-radius:3px; background:#e5efe7; color:#629275; font-size:9px; padding:2px 5px; }
.missing-dot { color:#b89448; }
.results-panel { overflow:hidden; }
.result-header { height:62px; padding:0 25px; display:flex; align-items:center; justify-content:space-between; border-bottom:1px solid #ecf0ed; gap:15px; }
.result-tabs { display:flex; gap:29px; height:100%; }
.result-tabs button { display:flex; align-items:center; gap:7px; position:relative; border:0; background:transparent; color:#8b9990; cursor:pointer; padding:0; font:inherit; font-size:13px; }
.result-tabs button.active { color:#238268; font-weight:600; }
.result-tabs button.active:after { content:''; position:absolute; bottom:0; left:0; right:0; height:2px; background:#27997b; border-radius:3px 3px 0 0; }
.count-bubble { background:#f0f4f1; color:#8da091; font-size:10px; padding:2px 6px; border-radius:4px; margin-left:2px; }
.layer-switch { display:flex; align-items:center; gap:9px; color:#96a198; font-size:11px; }
.chart-content { padding:24px 25px 0; }
.chart-heading { display:flex; justify-content:space-between; align-items:center; gap:16px; }
.chart-heading h2 { margin:0; font-size:15px; font-weight:600; color:#314b3c; display:flex; align-items:center; gap:10px; }
.chart-heading p { margin:8px 0 0; font-size:11px; color:#95a096; }
.standard-tag { padding:3px 6px; background:#edf6f0; color:#6a9f7c; font-size:9px; font-weight:400; border-radius:3px; }
.asset-code { margin-left:10px; font-size:10px; color:#b0bab1; font-family:Consolas,monospace; }
.chart-controls { display:flex; align-items:center; gap:19px; font-size:10px; color:#91a095; }
.series-label { display:flex; align-items:center; gap:6px; }
.series-label i { width:14px; height:3px; background:#299b7d; border-radius:2px; }
.sampling-label { border-left:1px solid #e6ece7; padding-left:17px; }
.energy-chart { width:100%; height:300px; margin-top:14px; }
.chart-footer { display:flex; justify-content:space-between; gap:16px; border-top:1px solid #f0f3ef; padding:16px 0; color:#9ba79c; font-size:10px; }
.chart-footer>span:first-child { display:flex; align-items:center; gap:7px; }
.green-dot { width:5px; height:5px; border-radius:50%; background:#8cb89a; flex-shrink:0; }
.history-footnote { display:flex; align-items:center; justify-content:center; gap:6px; margin-top:21px; color:#a5afa7; font-size:10px; }
.query-empty { min-height:370px; display:flex; flex-direction:column; align-items:center; justify-content:center; padding:35px 20px; text-align:center; }
.empty-symbol { width:64px; height:64px; border-radius:18px; background:#eff6f1; color:#73a48b; display:grid; place-items:center; margin-bottom:5px; }
.error-symbol { color:#c5924d; background:#fbf5e9; }
.query-empty h3 { margin:18px 0 8px; color:#526e5a; font-size:17px; font-weight:500; }
.query-empty p { margin:0 0 24px; color:#98a69a; font-size:12px; max-width:470px; line-height:1.8; }
.empty-actions { display:flex; gap:9px; }
.query-loading { padding:45px 35px; height:370px; color:#a0afa3; font-size:12px; }
.query-loading span { display:block; margin-top:20px; }
.raw-notice { margin:20px 25px 0; padding:11px 14px; display:flex; align-items:center; gap:8px; color:#a38951; background:#fcf7eb; border:1px solid #f1e7cb; border-radius:6px; font-size:11px; line-height:1.7; }
.focus-notice { margin:18px 25px 0; padding:11px 14px; display:flex; align-items:center; gap:8px; color:#317c62; background:#eef8f1; border:1px solid #cfe8d7; border-radius:6px; font-size:12px; line-height:1.7; }
.focus-notice.warning { color:#a38951; background:#fcf7eb; border-color:#f1e7cb; }
.focus-notice :deep(svg) { flex-shrink:0; }
:deep(.el-table .evidence-focused-row td.el-table__cell) { background:#e6f5ec !important; }
:deep(.el-table .evidence-focused-row td.el-table__cell:first-child) { box-shadow:inset 3px 0 #239976; }
.details-content { padding:22px 25px 2px; }
.detail-intro { display:flex; align-items:center; justify-content:space-between; color:#526e5b; font-size:12px; margin-bottom:20px; }
.detail-intro small { color:#a1ada3; margin-left:14px; font-size:10px; }
.data-source-badge { color:#a7b0a6; font-size:10px; }
.table-time { font-size:11px; color:#6f8174; }
.table-value { color:#3c6150; font-weight:500; }
.quality-pill { display:inline-flex; align-items:center; gap:5px; color:#619b79; font-size:10px; background:#eff7f0; padding:3px 7px; border-radius:4px; }
.quality-pill i { width:4px; height:4px; border-radius:50%; background:currentColor; }
.quality-pill.unverified { color:#b89750; background:#fbf6ea; }
.table-bottom { display:flex; align-items:center; justify-content:space-between; margin:18px 0; font-size:11px; color:#a0aa9d; }
@media(min-width:1600px) { .energy-chart { height:360px; } }
@media(max-width:1200px) { .filter-grid { grid-template-columns:1fr 1.3fr; gap:16px; } .stat-card { padding:16px; } .stat-value { font-size:28px; } .stat-value.dual-value { font-size:22px; } .stat-foot { font-size:9px; } }
@media(max-width:850px) { .stats-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } .chart-heading { align-items:flex-start; } .chart-controls { flex-direction:column; align-items:flex-end; gap:8px; } .scenario-hint,.fixture-date { display:none; } .history-footnote { line-height:1.6; text-align:center; } .layer-switch>span { display:none; } }
@media(max-width:580px) { .filter-grid { grid-template-columns:1fr; } .heading-actions { margin-top:15px; } .range-note { max-width:65%; line-height:1.6; } .filter-panel { padding:18px; } .result-header { padding:0 17px; } .result-tabs { gap:14px; } .result-tabs button { font-size:12px; } .chart-content { padding:20px 12px 0; } .asset-code { display:none; } .chart-footer { flex-direction:column; gap:7px; line-height:1.7; } .demo-scenarios { gap:3px; } .demo-label { padding-right:8px; } .stat-card { padding:14px; } .details-content { padding:18px 12px; } .detail-intro small { display:none; } .table-bottom { gap:10px; flex-wrap:wrap; } }
</style>
