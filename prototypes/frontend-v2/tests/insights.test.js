import test from 'node:test'
import assert from 'node:assert/strict'
import { getInsightDataset, getInsightReport } from '../src/api/energy/insights.js'
import { buildTelemetry } from '../src/api/energy/query.js'

const base = { start: '2026-11-16T00:00:00+08:00', end: '2026-11-17T00:00:00+08:00', layer: 'STANDARD' }

test('insight actual values, time, quality and provenance exactly match history', () => {
  for (const [assetId, metricId] of [['pv-1', 'active-power'], ['inv-1', 'active-power'], ['meter-1', 'interval-energy']]) {
    const source = buildTelemetry({ ...base, assetId, metricId })
    const dataset = getInsightDataset({ assetId })
    assert.equal(dataset.points.length, source.chartPoints.length)
    assert.deepEqual(dataset.points.map(p => [p.timestamp, p.actual, p.quality, p.source]), source.chartPoints.map(p => [p.timestamp, p.value, p.quality, p.source]))
    assert.equal(dataset.stats.observedCount, source.rows.length)
    assert.equal(dataset.stats.coverage, source.statistics.coverage)
  }
})

test('PV uses independent reference and never invents energy or sampling coverage', () => {
  const dataset = getInsightDataset()
  assert.equal(dataset.metadata.mode, 'MOCK')
  assert.equal(dataset.metadata.unit, 'kW')
  assert.equal(dataset.metadata.timezone, 'Asia/Shanghai')
  assert.equal(Math.max(...dataset.points.map(p => p.reference)), 102)
  for (const h of [15, 16, 17]) {
    const p = dataset.points[h]
    const referenceIncrease = (p.reference / p.actual - 1) * 100
    assert.ok(referenceIncrease >= 25 && referenceIncrease <= 40)
  }
  assert.equal(dataset.stats.energyTotal, null)
  assert.equal(dataset.stats.expectedCount, null)
  assert.equal(dataset.stats.coverage, null)
  assert.equal(dataset.stats.latest.timestamp, '2026-11-16T23:00:00+08:00')
})

test('zero nighttime reference never divides by zero or produces deviation issues', () => {
  const dataset = getInsightDataset()
  const night = dataset.points.filter(p => p.reference === 0)
  assert.ok(night.length > 0)
  assert.ok(night.every(p => p.deltaPct === null && p.actual === 0))
  assert.ok(dataset.issues.every(issue => issue.indices.every(index => dataset.points[index].reference !== 0)))
  assert.ok(dataset.points.every(p => p.deltaPct === null || Number.isFinite(p.deltaPct)))
})

test('threshold rules group adjacent same-direction samples and change with slider', () => {
  const normal = getInsightDataset({ threshold: 25 })
  assert.equal(normal.issues.length, 2)
  assert.deepEqual(normal.issues.map(issue => issue.indices), [[8, 9], [15, 16, 17]])
  assert.equal(normal.issues[0].direction, 'above')
  assert.equal(normal.issues[1].direction, 'below')
  assert.equal(normal.issues[1].end, '2026-11-16T18:00:00+08:00')
  assert.equal(getInsightDataset({ threshold: 40 }).issues.length, 0)
  assert.ok(getInsightDataset({ threshold: 10 }).issues.reduce((n, issue) => n + issue.indices.length, 0) > normal.issues.reduce((n, issue) => n + issue.indices.length, 0))
  assert.deepEqual(normal, getInsightDataset({ threshold: 25 }))
})

test('interval energy retains missing 09/10/16 slots and correct unit and total', () => {
  const dataset = getInsightDataset({ assetId: 'meter-1' })
  const source = buildTelemetry({ ...base, assetId: 'meter-1', metricId: 'interval-energy' })
  assert.equal(dataset.metadata.unit, 'kWh')
  assert.equal(dataset.stats.coverage, 87.5)
  assert.equal(dataset.stats.expectedCount, 24)
  assert.equal(dataset.stats.observedCount, 21)
  assert.equal(dataset.stats.energyTotal, source.statistics.totalEnergy)
  for (const hour of [9, 10, 16]) {
    assert.equal(dataset.points[hour].actual, null)
    assert.equal(dataset.points[hour].reference, null)
    assert.equal(dataset.points[hour].deltaPct, null)
  }
  assert.deepEqual(dataset.issues.map(issue => [issue.type, issue.indices]), [['MISSING', [9, 10]], ['MISSING', [16]]])
  assert.equal(dataset.issues[0].end, '2026-11-16T11:00:00+08:00')
})

test('each rule links to same natural-day history query and precise evidence', () => {
  const dataset = getInsightDataset()
  for (const issue of dataset.issues) {
    assert.deepEqual(issue.navigationQuery, { assetId: 'pv-1', metricId: 'active-power', ...base, focus: dataset.points[issue.indices[0]].timestamp, tab: 'details' })
    assert.equal(issue.status, '待排查')
    assert.ok(issue.evidence.every(item => typeof item === 'string'))
    assert.match(issue.explanation, /不构成/)
  }
})

test('empty asset/date remain empty, not fabricated zero or missing telemetry', () => {
  for (const params of [{ assetId: 'pv-2' }, { date: '2026-11-18' }, { assetId: 'meter-1', date: '2026-11-18' }]) {
    const dataset = getInsightDataset(params)
    assert.equal(dataset.points.length, 0)
    assert.equal(dataset.issues.length, 0)
    assert.equal(dataset.stats.observedCount, 0)
    assert.equal(dataset.stats.latest, null)
    assert.equal(dataset.stats.maxDeviation, null)
    assert.equal(dataset.stats.peak, null)
    assert.equal(dataset.stats.reviewCount, 0)
  }
})

test('date and threshold validation rejects invalid data instead of rewriting it', () => {
  assert.throws(() => getInsightDataset({ date: '2026-02-30' }), /不存在/)
  assert.throws(() => getInsightDataset({ date: '2026/11/16' }), /YYYY-MM-DD/)
  assert.throws(() => getInsightDataset({ assetId: 'unknown' }), /资产/)
  for (const threshold of [0, -1, 101, Infinity, 'abc']) assert.throws(() => getInsightDataset({ threshold }), /阈值/)
})

test('synthetic weather is marked, has explicit units and no inferred cause', () => {
  const dataset = getInsightDataset()
  assert.ok(dataset.points.every(p => p.weatherQuality === 'SYNTHETIC'))
  assert.match(dataset.metadata.weatherSource, /W\/m²、温度 °C/)
  assert.match(dataset.metadata.baselineSource, /不是历史实测、预测结果/)
  assert.ok(dataset.metadata.warnings.some(w => w.includes('不构成因果证据')))
})

test('evidence report distinguishes reviewed from solved, without mutating dataset', () => {
  const dataset = getInsightDataset()
  const before = structuredClone(dataset)
  const report = getInsightReport(dataset, { acknowledgedIds: [dataset.issues[0].id, 'unknown-id'] })
  assert.match(report, /不是 AI 诊断/)
  assert.match(report, /已查看（演示会话标记，未确认或解决）/)
  assert.match(report, /待查看规则线索 \| 1 \/ 2 组/)
  assert.match(report, /瞬时功率不求和/)
  assert.match(report, /2026-11-16T08:00:00\+08:00/)
  assert.deepEqual(dataset, before)
  assert.equal(report, getInsightReport(dataset, { acknowledgedIds: [dataset.issues[0].id, 'unknown-id'] }))
})

test('interval and empty reports preserve their different semantics', () => {
  assert.match(getInsightReport(getInsightDataset({ assetId: 'meter-1' })), /已覆盖区间用电量/)
  assert.match(getInsightReport(getInsightDataset({ assetId: 'pv-2' })), /没有样例数据/)
  assert.match(getInsightReport(getInsightDataset({ threshold: 40 })), /这不代表设备正常/)
  assert.throws(() => getInsightReport({}), /结构不完整/)
})

test('optional report generation time converts ISO timestamps into explicit Beijing time', () => {
  const dataset = getInsightDataset()
  const report = getInsightReport(dataset, { generatedAt: '2026-11-17T18:45:12.345Z' })
  assert.match(report, /^# 能源数据观察简报（MOCK）/)
  assert.match(report, /简报生成时间：2026-11-18 02:45:12（北京时间 UTC\+08:00）/)
  assert.match(report, /2026-11-16T00:00:00\+08:00/)
  assert.equal(report, getInsightReport(dataset, { generatedAt: '2026-11-18T02:45:12.345+08:00' }))
  assert.match(getInsightReport(dataset, { generatedAt: '2026-11-18T00:00:00-05:00' }), /2026-11-18 13:00:00（北京时间 UTC\+08:00）/)
})

test('invalid generatedAt is rejected and omitting it keeps report deterministic', () => {
  const dataset = getInsightDataset()
  const report = getInsightReport(dataset)
  assert.doesNotMatch(report, /简报生成时间/)
  assert.equal(report, getInsightReport(dataset, { generatedAt: undefined }))
  for (const generatedAt of ['not-a-date', '2026-11-18', '2026-11-18T10:00:00', '2026-02-30T10:00:00Z', '2026-11-18T25:00:00Z', '', null, 1794952800000]) {
    assert.throws(() => getInsightReport(dataset, { generatedAt }), /有效 ISO 时间/)
  }
})
