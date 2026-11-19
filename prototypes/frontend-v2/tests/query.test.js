import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTelemetry, validateQuery, historyRouteSelection } from '../src/api/energy/query.js'

const base = { assetId: 'pv-1', metricId: 'active-power', start: '2026-11-16T00:00:00+08:00', end: '2026-11-17T00:00:00+08:00' }
test('power is not summed into energy and unknown coverage is null', () => {
  const { rows, statistics } = buildTelemetry(base)
  assert.equal(rows.length, 24)
  assert.equal(statistics.max, 96.8)
  assert.equal(statistics.totalEnergy, null)
  assert.equal(statistics.coverage, null)
  assert.equal(statistics.latest.timestamp, '2026-11-16T23:00:00+08:00')
})
test('interval gaps remain null and coverage includes missing intervals', () => {
  const result = buildTelemetry({ ...base, assetId: 'meter-1', metricId: 'interval-energy' })
  assert.equal(result.rows.length, 21)
  assert.equal(result.chartPoints.filter(p => p.value === null).length, 3)
  assert.equal(result.statistics.coverage, 87.5)
  assert.equal(result.statistics.missingCount, 3)
  assert.ok(result.statistics.totalEnergy > 0)
  assert.ok(result.rows.every(r => r.unit === 'kWh'))
})
test('half-open range excludes its ending timestamp', () => {
  const result = buildTelemetry({ ...base, start: '2026-11-16T10:00:00+08:00', end: '2026-11-16T13:00:00+08:00' })
  assert.equal(result.rows.length, 3)
  assert.equal(result.rows.at(-1).timestamp, '2026-11-16T12:00:00+08:00')
})
test('RAW preserves source units and marks unverified values', () => {
  const result = buildTelemetry({ ...base, layer: 'RAW' })
  assert.equal(result.rows[13].value, 96800)
  assert.equal(result.meta.unit, 'W')
  assert.equal(result.rows[13].quality, 'UNVERIFIED')
})
test('empty asset and empty time window have no invented statistics', () => {
  for (const params of [{ ...base, assetId: 'pv-2' }, { ...base, start: '2026-11-18T00:00:00+08:00', end: '2026-11-19T00:00:00+08:00' }]) {
    const result = buildTelemetry(params)
    assert.equal(result.rows.length, 0)
    assert.equal(result.statistics.max, null)
    assert.equal(result.statistics.latest, null)
  }
})
test('reject too wide, invalid, missing-zone and mismatched metric queries', () => {
  assert.throws(() => validateQuery({ ...base, end: '2027-01-01T00:00:00+08:00' }), /31 天/)
  assert.throws(() => validateQuery({ ...base, end: base.start }), /结束时间/)
  assert.throws(() => validateQuery({ ...base, start: '2026-11-16T00:00:00' }), /时区/)
  assert.throws(() => validateQuery({ ...base, metricId: 'interval-energy' }), /指标/)
})
test('daily interval aggregate retains partial quality', () => {
  const result = buildTelemetry({ ...base, assetId: 'meter-1', metricId: 'interval-energy', granularity: 'day' })
  assert.equal(result.chartPoints.length, 1)
  assert.equal(result.chartPoints[0].value, result.statistics.totalEnergy)
  assert.equal(result.chartPoints[0].quality, 'PARTIAL')
  assert.equal(result.rows.length, 21)
})
test('extended interval query does not falsely report full coverage', () => {
  const result = buildTelemetry({ ...base, assetId: 'meter-1', metricId: 'interval-energy', end: '2026-11-18T00:00:00+08:00' })
  assert.equal(result.statistics.expectedCount, 48)
  assert.equal(result.statistics.coverage, 43.75)
})

const catalog = [
  { id: 'pv-1', areaId: 'area-1', type: 'PV' },
  { id: 'meter-1', areaId: 'area-1', type: 'ENERGY' },
  { id: 'inv-1', areaId: 'area-1', type: 'INVERTER' },
  { id: 'pv-2', areaId: 'area-2', type: 'PV' },
]
test('overview scenarios and asset deep links select matching catalog entities', () => {
  assert.equal(historyRouteSelection({ scenario: 'pv' }, catalog).assetId, 'pv-1')
  assert.equal(historyRouteSelection({ scenario: 'energy' }, catalog).metricId, 'interval-energy')
  assert.equal(historyRouteSelection({ assetId: 'pv-2' }, catalog).areaId, 'area-2')
  assert.equal(historyRouteSelection({ assetId: 'inv-1', metricId: 'voltage' }, catalog).metricId, 'voltage')
})
test('export return links preserve layer, units and exact natural-day boundaries', () => {
  const selection = historyRouteSelection({ ...base, layer: 'RAW' }, catalog)
  assert.equal(selection.layer, 'RAW')
  assert.deepEqual(selection.dates, ['2026-11-16', '2026-11-17'])
  const zSelection = historyRouteSelection({ ...base, start: '2026-11-15T16:00:00Z', end: '2026-11-16T16:00:00Z' }, catalog)
  assert.deepEqual(zSelection.dates, ['2026-11-16', '2026-11-17'])
})
test('invalid route inputs and unsupported intraday deep links are not silently truncated', () => {
  assert.throws(() => historyRouteSelection({ assetId: 'missing' }, catalog), /不存在/)
  assert.throws(() => historyRouteSelection({ scenario: 'missing' }, catalog), /不存在/)
  assert.throws(() => historyRouteSelection({ ...base, start: '2026-11-16T10:00:00+08:00' }, catalog), /不会截断/)
})
