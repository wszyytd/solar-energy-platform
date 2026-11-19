import test from 'node:test'
import assert from 'node:assert/strict'
import { createExportStore, validateExportQuery, readCsvResponse } from '../src/api/energy/exports.js'
import { buildTelemetry } from '../src/api/energy/query.js'

const query = { assetId: 'pv-1', metricId: 'active-power', start: '2026-11-16T00:00:00+08:00', end: '2026-11-17T00:00:00+08:00', layer: 'STANDARD' }
const row = { timestamp: '2026-11-16T08:00:00+08:00', value: 42.2, unit: 'kW', quality: 'VALID', source: 'MOCK', layer: 'STANDARD' }
const fixture = () => { let clock = 100000; return { store: createExportStore({ now: () => clock }), advance: ms => { clock += ms } } }

test('export validates timezone, layer and exclusive nonempty range', () => {
  assert.deepEqual(validateExportQuery(query), query)
  assert.throws(() => validateExportQuery({ ...query, start: '2026-11-16T00:00:00' }), /时区/)
  assert.throws(() => validateExportQuery({ ...query, end: query.start }), /结束时间/)
  assert.throws(() => validateExportQuery({ ...query, end: '2027-01-01T00:00:00+08:00' }), /31 天/)
  assert.throws(() => validateExportQuery({ ...query, layer: 'OTHER' }), /数据层/)
})

test('queued and running tasks have no fabricated progress or downloadable rows', () => {
  const { store, advance } = fixture()
  const task = store.create(query, { owner: 'viewer', rows: [row] })
  assert.equal(task.status, 'QUEUED'); assert.equal(task.rowCount, null); assert.equal(task.progress, undefined)
  assert.throws(() => store.download(task.id, 'viewer'), error => error.code === 409)
  advance(700); assert.equal(store.get(task.id, 'viewer').status, 'RUNNING')
  advance(1200); assert.equal(store.get(task.id, 'viewer').status, 'SUCCESS')
  assert.equal(store.get(task.id, 'viewer').rowCount, 1)
})

test('viewer can export their snapshot as BOM CSV without summing power', () => {
  const { store, advance } = fixture()
  const rows = [{ ...row }]
  const task = store.create(query, { owner: 'viewer', rows, assetName: '=DANGEROUS()', metricName: '有功功率' })
  rows[0].value = 999
  advance(2000)
  const csv = store.download(task.id, 'viewer')
  assert.ok(csv.body.startsWith('\uFEFF'))
  assert.match(csv.body, /42.2/); assert.doesNotMatch(csv.body, /999|kWh/)
  assert.match(csv.body, /'=DANGEROUS/)
  assert.match(csv.body, /MOCK/)
  assert.equal(csv.rowCount, 1)
})

test('unauthenticated, another identity and foreign demo ID are rejected', () => {
  const { store } = fixture()
  assert.throws(() => store.create(query), error => error.code === 401)
  const task = store.create(query, { owner: 'admin' })
  for (const method of ['get', 'download', 'retry']) assert.throws(() => store[method](task.id, 'viewer'), error => error.code === 403)
  assert.throws(() => store.get('DEMO-403', 'viewer'), error => error.code === 403)
  assert.throws(() => store.get('unknown', 'viewer'), error => error.code === 404)
})

test('viewer cannot create RAW exports even with direct query parameters', () => {
  const { store, advance } = fixture()
  const rawQuery = { ...query, layer: 'RAW' }
  const data = buildTelemetry(rawQuery)
  assert.throws(() => store.create(rawQuery, { owner: 'viewer', rows: data.rows }), error => error.code === 403 && /RAW/.test(error.message))
  const task = store.create(rawQuery, { owner: 'admin', rows: data.rows })
  advance(2000)
  assert.equal(store.get(task.id, 'admin').status, 'SUCCESS')
  assert.match(store.download(task.id, 'admin').body, /UNVERIFIED/)
  for (const method of ['get', 'download', 'retry']) {
    assert.throws(() => store[method](task.id, 'viewer'), error => error.code === 403)
  }
})

test('task IDs resolve the same task and an empty session reports not found', () => {
  const { store, advance } = fixture()
  const task = store.create(query, { owner: 'admin', rows: [row] })
  advance(2000)
  assert.equal(store.get(task.id, 'admin').id, task.id)
  assert.equal(store.get(task.id, 'admin').attempt, 1)
  assert.throws(() => store.get(task.id, 'viewer'), error => error.code === 403)
  const freshSession = createExportStore()
  assert.throws(() => freshSession.get(task.id, 'admin'), error => error.code === 404 && /刷新/.test(error.message))
})

test('failed and interrupted tasks support retry, successful tasks do not', () => {
  for (const scenario of ['failure', 'interrupted']) {
    const { store, advance } = fixture()
    const task = store.create(query, { owner: 'admin', scenario })
    advance(2000)
    assert.equal(store.get(task.id, 'admin').status, scenario === 'failure' ? 'FAILED' : 'INTERRUPTED')
    const retry = store.retry(task.id, 'admin')
    assert.equal(retry.id, task.id); assert.equal(retry.attempt, 2); assert.equal(retry.status, 'QUEUED')
    advance(2000); assert.equal(store.get(task.id, 'admin').status, 'SUCCESS')
    assert.throws(() => store.retry(task.id, 'admin'), error => error.code === 409)
  }
})

test('snapshot changes require a new request instead of retry', () => {
  const { store, advance } = fixture()
  const task = store.create(query, { owner: 'admin', scenario: 'snapshot' })
  advance(2000)
  assert.equal(store.get(task.id, 'admin').failureCode, 'SNAPSHOT_CHANGED')
  assert.throws(() => store.retry(task.id, 'admin'), error => error.code === 409)
})

test('empty range result is a valid header-only CSV', () => {
  const { store, advance } = fixture()
  const task = store.create(query, { owner: 'viewer', rows: [] })
  advance(2000)
  assert.equal(store.download(task.id, 'viewer').rowCount, 0)
  assert.equal(store.download(task.id, 'viewer').body.split('\r\n').length, 1)
})

test('download adapter rejects HTTP 200 business-error JSON and HTTP auth/conflict errors', async () => {
  for (const status of [200, 401, 403, 409]) {
    await assert.rejects(readCsvResponse(new Response(JSON.stringify({ code: 403, msg: '没有下载权限' }), { status, headers: { 'content-type': 'application/json' } })), /没有下载权限/)
  }
  await assert.rejects(readCsvResponse(new Response('{"code":409,"msg":"快照已变化"}', { headers: { 'content-type': 'text/csv' } })), /快照已变化/)
  await assert.rejects(readCsvResponse(new Response('<html>Error</html>', { headers: { 'content-type': 'text/html' } })), /不是 CSV/)
})

test('download adapter accepts CSV attachment and supplies Excel BOM', async () => {
  const body = await readCsvResponse(new Response('time,value\r\na,2', { headers: { 'content-type': 'text/csv;charset=utf-8' } }))
  assert.ok(body.startsWith('\uFEFF'))
  const binary = await readCsvResponse(new Response('time,value', { headers: { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="export.csv"' } }))
  assert.ok(binary.startsWith('\uFEFF'))
})

test('export snapshot matches history samples and preserves missing intervals', () => {
  for (const [params, count, unit, quality] of [
    [query, 24, 'kW', 'VALID'],
    [{ ...query, layer: 'RAW' }, 24, 'W', 'UNVERIFIED'],
    [{ ...query, assetId: 'meter-1', metricId: 'interval-energy' }, 21, 'kWh', 'VALID'],
    [{ ...query, assetId: 'pv-2' }, 0, null, null],
  ]) {
    const { store, advance } = fixture()
    const data = buildTelemetry(params)
    const owner = params.layer === 'RAW' ? 'admin' : 'viewer'
    const task = store.create(params, { owner, rows: data.rows })
    advance(2000)
    const result = store.download(task.id, owner)
    assert.equal(result.rowCount, count)
    assert.equal(result.body.split('\r\n').length, count + 1)
    if (count) {
      assert.ok(result.body.includes(`"${unit}"`))
      assert.ok(result.body.includes(`"${quality}"`))
    }
  }
})
