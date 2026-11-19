import { buildTelemetry } from './query.js'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const ASSETS = {
  'pv-1': { name: '屋顶光伏阵列 A', metricId: 'active-power', metricName: '有功功率' },
  'pv-2': { name: '停车棚光伏阵列', metricId: 'active-power', metricName: '有功功率' },
  'meter-1': { name: '综合楼总用能表', metricId: 'interval-energy', metricName: '区间用电量' },
  'inv-1': { name: '光伏逆变器 01', metricId: 'active-power', metricName: '有功功率' },
}

// These independent, fixed synthetic curves are NOT a prediction model,
// previously measured day, rated output, interpolation, or corrected telemetry.
const POWER_REFERENCE = [0, 0, 0, 0, 0, 0, 2.1, 9.2, 16.0, 29.0, 64.0, 85.0, 98.0, 102.0, 94.0, 92.0, 56.0, 25.0, 4.2, 0, 0, 0, 0, 0]
const ENERGY_REFERENCE = [13.0, 12.2, 11.8, 11.5, 12.1, 15.8, 23.5, 30.4, 37.2, null, null, 42.0, 38.5, 34.0, 36.5, 39.1, null, 41.3, 35.8, 28.4, 25.0, 20.5, 17.6, 14.8]
const IRRADIANCE = [0, 0, 0, 0, 0, 0, 15, 68, 185, 350, 540, 690, 780, 810, 760, 620, 420, 210, 35, 0, 0, 0, 0, 0]
const TEMPERATURE = [16.2, 15.8, 15.3, 15.0, 14.8, 15.1, 15.8, 17.0, 18.6, 20.1, 21.6, 22.8, 23.7, 24.2, 24.0, 23.3, 22.4, 21.0, 19.8, 18.9, 18.2, 17.5, 17.0, 16.6]

function dateRange(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('日期必须使用 YYYY-MM-DD 格式')
  const utc = Date.parse(`${date}T00:00:00Z`)
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 10) !== date) throw new Error('日期不存在，请选择有效的日历日期')
  return { start: `${date}T00:00:00+08:00`, end: `${new Date(utc + DAY).toISOString().slice(0, 10)}T00:00:00+08:00` }
}

function plusHour(timestamp) {
  return new Date(Date.parse(timestamp) + 9 * HOUR).toISOString().replace('.000Z', '+08:00')
}

const fixed = value => Number(value).toFixed(2).replace(/\.00$/, '')
const signed = value => `${value > 0 ? '+' : ''}${fixed(value)}%`

function groupIndices(points, select) {
  const groups = []
  for (let index = 0; index < points.length; index++) {
    const key = select(points[index])
    if (!key) continue
    const last = groups.at(-1)
    const adjacent = last && index === last.indices.at(-1) + 1 && Date.parse(points[index].timestamp) - Date.parse(points[last.indices.at(-1)].timestamp) === HOUR
    if (adjacent && last.key === key) last.indices.push(index)
    else groups.push({ key, indices: [index] })
  }
  return groups
}

function makeIssues(points, metadata) {
  const deviation = groupIndices(points, p => p.deltaPct !== null && Math.abs(p.deltaPct) >= metadata.threshold ? p.deltaPct > 0 ? 'above' : 'below' : null)
  const missing = groupIndices(points, p => p.actual === null && p.quality === 'MISSING' ? 'missing' : null)
  return [...deviation, ...missing].map(group => {
    const first = points[group.indices[0]], last = points[group.indices.at(-1)]
    const isMissing = group.key === 'missing'
    const type = isMissing ? 'MISSING' : 'DEVIATION'
    const label = group.indices.length === 1 ? first.label : `${first.label}–${last.label}`
    const maximum = isMissing ? null : Math.max(...group.indices.map(index => Math.abs(points[index].deltaPct)))
    const evidence = group.indices.map(index => {
      const p = points[index]
      return isMissing
        ? `${p.label}：原始查询标记 MISSING；没有有效记录，不补零，不生成相对偏差。来源位置：${p.source}`
        : `${p.label}：观测 ${fixed(p.actual)} ${metadata.unit}，独立合成对照 ${fixed(p.reference)} ${metadata.unit}，相对偏差 ${signed(p.deltaPct)}。来源位置：${p.source}`
    })
    return {
      id: `${metadata.assetId}-${metadata.date}-${type.toLowerCase()}-${first.label.replace(':', '')}-${last.label.replace(':', '')}-${group.key}`,
      type, severity: 'warning', status: '待排查',
      title: isMissing ? `${label} 缺少 ${group.indices.length} 个采样区间` : `${label} 采样点${group.key === 'above' ? '高于' : '低于'}独立对照`,
      explanation: isMissing
        ? '依据历史查询返回的缺失标记生成；仅说明这些区间没有有效采样，不代表设备故障或用电量为零。'
        : `这些已观测点的绝对相对偏差达到 ${fixed(metadata.threshold)}% 阈值。对照是独立固定合成序列，结果只用于规则演示，不构成性能判断、因果解释或故障诊断。`,
      evidence,
      indices: [...group.indices], start: first.timestamp, end: plusHour(last.timestamp),
      direction: isMissing ? null : group.key,
      maxDeviation: maximum,
      navigationQuery: {
        assetId: metadata.assetId, metricId: metadata.metricId, start: metadata.start, end: metadata.end,
        layer: 'STANDARD', focus: first.timestamp, tab: 'details',
      },
    }
  }).sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.type.localeCompare(b.type))
}

/**
 * Pure, deterministic development fixture. Actual values always come from
 * buildTelemetry; this module never fills, interpolates or rewrites them.
 */
export function getInsightDataset({ assetId = 'pv-1', date = '2026-11-16', threshold = 25 } = {}) {
  const asset = ASSETS[assetId]
  if (!asset) throw new Error('当前分析原型没有该资产，请选择目录中的演示资产')
  const numericThreshold = Number(threshold)
  if (!Number.isFinite(numericThreshold) || numericThreshold <= 0 || numericThreshold > 100) throw new Error('偏差阈值必须大于 0 且不超过 100（%）')
  const { start, end } = dateRange(date)
  const telemetry = buildTelemetry({ assetId, metricId: asset.metricId, start, end, layer: 'STANDARD', granularity: 'hour' })
  const metadata = {
    mock: true, mode: 'MOCK', assetId, assetName: asset.name,
    metricId: asset.metricId, metricName: asset.metricName,
    date, start, end, timezone: 'Asia/Shanghai', utcOffset: '+08:00',
    unit: telemetry.meta.unit, kind: telemetry.meta.kind, layer: 'STANDARD',
    threshold: numericThreshold, ruleVersion: 'synthetic-reference-v1',
    actualSource: '历史查询 buildTelemetry 的标准层合成样例；数值、采样时间、质量及来源逐点复用。',
    baselineSource: '独立固定合成对照序列；不是历史实测、预测结果、额定目标或插值结果。',
    weatherSource: '独立合成气象上下文：辐照 W/m²、温度 °C；不是实测天气，不参与故障归因。',
    deltaDefinition: '(观测值 − 独立合成对照值) / 独立合成对照值 × 100%；对照为零或缺失时不计算。',
    coverageDefinition: '沿用历史查询返回的覆盖率；瞬时功率采样计划未定义时为 null，不由本模块估算。',
    disclaimer: '本地 MOCK 规则解释，不是 AI 诊断或真实运行结论；偏离对照不代表设备异常，已查看不等于问题已解决。',
    warnings: [
      '原始数据仅包含 2026-11-16 的合成样例；其他日期或空资产保持空状态。',
      '连续分组仅表示相邻小时采样点命中同一规则，不代表连续监测或已确认故障。',
      '气象与观测同时展示不构成因果证据，当前没有真实气象或算法服务。',
    ],
  }
  const points = telemetry.chartPoints.map(point => {
    const hour = Number(point.timestamp.slice(11, 13))
    const reference = point.value === null ? null : (telemetry.meta.kind === 'interval' ? ENERGY_REFERENCE : POWER_REFERENCE)[hour]
    const deltaPct = point.value === null || reference === null || reference === 0 ? null : Number(((point.value - reference) / reference * 100).toFixed(4))
    return {
      timestamp: point.timestamp, label: point.timestamp.slice(11, 16),
      actual: point.value, reference, irradiance: IRRADIANCE[hour], temperature: TEMPERATURE[hour],
      quality: point.quality, deltaPct, source: point.source,
      unit: point.unit, weatherQuality: 'SYNTHETIC', referenceQuality: reference === null ? 'MISSING' : 'SYNTHETIC',
    }
  })
  const issues = makeIssues(points, metadata)
  const deviations = points.filter(p => p.deltaPct !== null).map(p => Math.abs(p.deltaPct))
  const stats = {
    observedCount: telemetry.statistics.count,
    expectedCount: telemetry.statistics.expectedCount,
    coverage: telemetry.statistics.coverage,
    peak: telemetry.statistics.max,
    latest: [...points].reverse().find(point => point.actual !== null) ?? null,
    maxDeviation: deviations.length ? Math.max(...deviations) : null,
    energyTotal: telemetry.meta.kind === 'interval' ? telemetry.statistics.totalEnergy : null,
    reviewCount: issues.length,
    missingCount: telemetry.statistics.missingCount,
  }
  return { metadata, points, issues, stats }
}

function md(value) { return String(value ?? '—').replaceAll('|', '\\|').replaceAll('\r', '').replaceAll('\n', ' ') }
function display(value, suffix = '') { return value === null || value === undefined ? '—' : `${fixed(value)}${suffix}` }

function reportGeneratedTime(value) {
  if (value === undefined) return null
  const match = typeof value === 'string' && /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.exec(value)
  const milliseconds = match ? Date.parse(value) : NaN
  const calendarDay = match ? Date.parse(`${match[1]}T00:00:00Z`) : NaN
  if (!match || !Number.isFinite(milliseconds) || !Number.isFinite(calendarDay) || new Date(calendarDay).toISOString().slice(0, 10) !== match[1]) {
    throw new Error('简报生成时间必须是包含时区的有效 ISO 时间')
  }
  return new Date(milliseconds + 8 * HOUR).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '')
}

/** Markdown evidence export, not a generated/AI diagnosis. */
export function getInsightReport(dataset, { acknowledgedIds = [], generatedAt } = {}) {
  if (!dataset?.metadata || !Array.isArray(dataset.points) || !Array.isArray(dataset.issues) || !dataset.stats) throw new Error('分析数据结构不完整')
  const generatedTime = reportGeneratedTime(generatedAt)
  const { metadata: meta, stats, points, issues } = dataset
  const acknowledged = new Set(acknowledgedIds)
  const reviewedCount = issues.filter(issue => acknowledged.has(issue.id)).length
  const lines = [
    '# 能源数据观察简报（MOCK）', '',
    '> 这是固定合成数据上的可解释规则输出，不是 AI 诊断、真实设备报告或故障结论。', '',
    '## 查询与来源', '',
    ...(generatedTime ? [`- 简报生成时间：${generatedTime}（北京时间 UTC+08:00）`] : []),
    `- 资产：${md(meta.assetName)}（${md(meta.assetId)}）`,
    `- 指标：${md(meta.metricName)}；单位：${md(meta.unit)}；数据层：STANDARD`,
    `- 时间范围：[${md(meta.start)}, ${md(meta.end)})；北京时间 UTC+08:00`,
    `- 规则版本：${md(meta.ruleVersion)}；绝对相对偏差阈值：${display(meta.threshold, '%')}`,
    `- 观测来源：${md(meta.actualSource)}`,
    `- 对照来源：${md(meta.baselineSource)}`,
    `- 气象来源：${md(meta.weatherSource)}`,
    `- 偏差定义：${md(meta.deltaDefinition)}`, '',
    '## 已知统计', '',
    '| 项目 | 结果 |', '| --- | --- |',
    `| 有效采样 | ${stats.observedCount} 条 |`,
    `| 预期采样数 | ${stats.expectedCount === null ? '未定义' : `${stats.expectedCount} 条`} |`,
    `| 覆盖率 | ${stats.coverage === null ? '未知，不估算' : display(stats.coverage, '%')} |`,
    `| 观测峰值 | ${display(stats.peak, ` ${meta.unit}`)} |`,
    `| 最新历史值 | ${stats.latest ? `${md(stats.latest.timestamp)}，${display(stats.latest.actual, ` ${meta.unit}`)}` : '无数据'} |`,
    `| 最大绝对相对偏差 | ${display(stats.maxDeviation, '%')} |`,
    `| 待查看规则线索 | ${issues.length - reviewedCount} / ${issues.length} 组 |`,
  ]
  if (meta.kind === 'interval') lines.push(`| 已覆盖区间用电量 | ${display(stats.energyTotal, ` ${meta.unit}`)}（不补算缺失区间） |`)
  else lines.push('', '瞬时功率不求和、不累计为电量；本报告不输出 kWh 发电量。')
  lines.push('', '## 规则线索与证据', '')
  if (!points.length) lines.push('所选资产或日期没有样例数据；不生成缺失采样记录、不判断设备状态。', '')
  else if (!issues.length) lines.push('当前阈值下没有命中规则的线索；这不代表设备正常或无故障。', '')
  for (const [index, issue] of issues.entries()) {
    lines.push(`### ${index + 1}. ${md(issue.title)}`, '',
      `- 状态：${acknowledged.has(issue.id) ? '已查看（演示会话标记，未确认或解决）' : '待排查'}`,
      `- 规则：${md(issue.type)}；证据窗口：[${md(issue.start)}, ${md(issue.end)})`,
      `- 解释：${md(issue.explanation)}`,
      ...issue.evidence.map(item => `- ${md(item)}`),
      `- 溯源：历史查询 ${md(meta.assetId)}，定位 ${md(issue.navigationQuery.focus)}；缺失区间查看相邻采样，不补造记录。`, '')
  }
  lines.push('## 限制与下一步', '', ...meta.warnings.map(warning => `- ${md(warning)}`),
    '- 真实联调时应核对原始文件、质量标记、采样计划及气象/算法接口；此原型没有完成上述验证。',
    '- “已查看”仅记录本次演示的阅读状态，不修改历史数据，也不代表问题已解决。', '',
    '## 逐点证据', '',
    '| 北京时间 | 观测 | 独立合成对照 | 相对偏差 | 质量 | 合成辐照 W/m² | 合成温度 °C | 来源 |',
    '| --- | ---: | ---: | ---: | --- | ---: | ---: | --- |',
    ...points.map(point => `| ${md(point.timestamp)} | ${display(point.actual)} | ${display(point.reference)} | ${point.deltaPct === null ? '不计算' : signed(point.deltaPct)} | ${md(point.quality)} | ${display(point.irradiance)} | ${display(point.temperature)} | ${md(point.source)} |`),
    '', `所有观测和对照数值单位均为 ${md(meta.unit)}；未插值、未补零、未使用真实用户数据。`, '')
  return lines.join('\n')
}
