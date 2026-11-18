// Development-only synthetic API response. No real energy data is read here.
export const QUERY_LIMIT_DAYS = 31
const HOUR = 3_600_000
const DEMO_START = Date.parse('2026-11-16T00:00:00+08:00')
const metricCatalog = {
  'active-power': { unit: 'kW', kind: 'instant', assets: ['pv-1', 'pv-2', 'inv-1'] },
  'interval-energy': { unit: 'kWh', kind: 'interval', assets: ['meter-1'] },
  voltage: { unit: 'V', kind: 'instant', assets: ['inv-1'] },
}
const power = [0, 0, 0, 0, 0, 0, 1.8, 8.4, 21.6, 38.2, 58.7, 79.1, 91.6, 96.8, 87.2, 66.4, 40.1, 18.3, 3.9, 0, 0, 0, 0, 0]
const energy = [13.6, 12.8, 12.1, 11.9, 12.7, 16.4, 22.8, 31.2, 38.6, null, null, 43.2, 39.6, 35.4, 37.1, 40.2, null, 42.8, 36.3, 29.7, 24.6, 21.8, 18.2, 15.4]

export function historyRouteSelection(query, catalogAssets) {
  const scenarios = { pv: 'pv-1', energy: 'meter-1', empty: 'pv-2' }
  const assetId = String(query.assetId || scenarios[query.scenario] || 'pv-1')
  const asset = catalogAssets.find(item => item.id === assetId)
  if (!asset) throw new Error('链接中的资产不存在，请重新从资产管理选择')
  if (query.scenario && !Object.hasOwn(scenarios, query.scenario)) throw new Error('链接中的演示场景不存在')
  const metricId = String(query.metricId || (asset.type === 'ENERGY' ? 'interval-energy' : 'active-power'))
  const layer = String(query.layer || 'STANDARD')
  const start = String(query.start || '2026-11-16T00:00:00+08:00')
  const end = String(query.end || '2026-11-17T00:00:00+08:00')
  validateQuery({ assetId, metricId, start, end, layer })
  const asBeijingDay = value => {
    const local = new Date(Date.parse(value) + 8 * HOUR).toISOString()
    if (!local.endsWith('T00:00:00.000Z')) throw new Error('当前演示按北京时间自然日筛选；请从查询页重新选择日期，不会截断链接中的时间范围')
    return local.slice(0, 10)
  }
  return { areaId: asset.areaId, assetId, metricId, layer, dates: [asBeijingDay(start), asBeijingDay(end)] }
}

export function validateQuery({ assetId, metricId, start, end, layer = 'STANDARD' }) {
  if (!assetId || !metricId) throw new Error('请选择服务区、资产与指标后再查询')
  const metric = metricCatalog[metricId]
  if (!metric || !metric.assets.includes(assetId)) throw new Error('当前资产没有该指标，请重新选择')
  if (![start, end].every(value => typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value))) {
    throw new Error('查询时间必须为包含时区的 ISO 时间')
  }
  const a = Date.parse(start), b = Date.parse(end)
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) throw new Error('结束时间必须晚于开始时间')
  if (b - a > QUERY_LIMIT_DAYS * 24 * HOUR) throw new Error('单次查询最多 31 天，请缩小时间范围后重试')
  if (!['STANDARD', 'RAW'].includes(layer)) throw new Error('数据层级必须为 STANDARD 或 RAW')
  return { a, b, metric }
}

export function buildTelemetry(params) {
  const { assetId, metricId, start, end, layer = 'STANDARD', granularity = 'hour' } = params
  const { a, b, metric } = validateQuery({ assetId, metricId, start, end, layer })
  const rawPower = layer === 'RAW' && metricId === 'active-power'
  const unit = rawPower ? 'W' : metric.unit
  const rows = [], chartPoints = []
  if (assetId !== 'pv-2') {
    for (let h = 0; h < 24; h++) {
      const t = DEMO_START + h * HOUR
      if (t < a || t >= b) continue
      const timestamp = `2026-11-16T${String(h).padStart(2, '0')}:00:00+08:00`
      let value = metricId === 'interval-energy' ? energy[h] : metricId === 'voltage' ? Number((228.6 + Math.sin(h * 0.67) * 3.1).toFixed(1)) : power[h]
      if (value !== null && rawPower) value = Math.round(value * 1000)
      const point = {
        id: `${assetId}-${metricId}-${h}-${layer}`,
        timestamp, value, unit, layer,
        quality: value === null ? 'MISSING' : rawPower ? 'UNVERIFIED' : 'VALID',
        source: metricId === 'interval-energy' ? `demo-energy.xlsx · Sheet1!${h + 2}` : assetId === 'inv-1' ? `demo-inverter.json · series[${h}]` : `demo-pv.xlsx · Sheet1!${h + 2}`,
      }
      chartPoints.push(point)
      if (value !== null) rows.push(point)
    }
  }
  const values = rows.map(row => row.value)
  // Missing rows outside the supplied fixture day are included in coverage,
  // not silently dropped from its denominator.
  const expectedCount = metric.kind === 'interval' ? Math.ceil((b - a) / HOUR) : null
  const totalEnergy = metric.kind === 'interval' && values.length ? Number(values.reduce((sum, n) => sum + n, 0).toFixed(2)) : null
  const statistics = {
    count: rows.length,
    min: values.length ? Math.min(...values) : null,
    max: values.length ? Math.max(...values) : null,
    latest: rows.at(-1) ?? null,
    totalEnergy,
    coverage: expectedCount ? Number((rows.length / expectedCount * 100).toFixed(2)) : null,
    missingCount: expectedCount === null ? null : Math.max(expectedCount - rows.length, 0),
    expectedCount,
  }
  let plot = chartPoints
  if (granularity === 'day' && metric.kind === 'interval' && chartPoints.length) {
    plot = [{ ...chartPoints[0], value: totalEnergy, quality: statistics.missingCount ? 'PARTIAL' : 'VALID', source: '模拟服务端日聚合 · 仅统计已有区间', timestamp: '2026-11-16T12:00:00+08:00' }]
  }
  return {
    rows, chartPoints: plot, statistics,
    meta: { assetId, metricId, unit, kind: metric.kind, layer, start, end, granularity, mock: true },
  }
}
