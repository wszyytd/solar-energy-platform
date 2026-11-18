import test from 'node:test'
import assert from 'node:assert/strict'
import { createImportMock, canRetryImport, validateImportRequest } from '../src/api/energy/imports.js'
import { validateFile } from '../src/utils/data.js'

const jsonFile = new File(['{"series":[]}'], 'inverter.json', { type: 'application/json' })
const workbook = new File(['demo workbook bytes'], 'pv.xlsx')
const catalog = [{ id: 'inv-1', areaId: 'area-1' }, { id: 'pv-2', areaId: 'area-2' }]

test('file limits, supported extension and empty content', () => {
  assert.equal(validateFile(new File(['a'], 'data.xlsx'), 'PV_WORKBOOK'), '')
  assert.match(validateFile({ name: 'data.xlsx', size: 20 * 1024 * 1024 + 1 }, 'PV_WORKBOOK'), /20 MiB/)
  assert.match(validateFile(new File([], 'data.json'), 'INVERTER_JSON'), /为空/)
  assert.match(validateFile(jsonFile, 'PV_WORKBOOK'), /xlsx/)
})

test('JSON requires an asset in the selected area and rejects unit override', () => {
  const input = { file: jsonFile, format: 'INVERTER_JSON', serviceAreaId: 'area-1', assetId: 'inv-1' }
  assert.equal(validateImportRequest(input, catalog).version, 'inverter-5m-v1')
  assert.throws(() => validateImportRequest({ ...input, assetId: '' }, catalog), /必须选择/)
  assert.throws(() => validateImportRequest({ ...input, assetId: 'pv-2' }, catalog), /不属于/)
  assert.throws(() => validateImportRequest({ ...input, sourceUnit: 'kW' }, catalog), /统一单位/)
})

test('viewer can list but cannot submit, retry or create demo tasks', async () => {
  const api = createImportMock({ latency: 0 })
  assert.equal((await api.listImports()).total, 3)
  await assert.rejects(api.submitImport({ file: workbook }), { code: 403 })
  await assert.rejects(api.retryImport('IMP-20261116-001'), { code: 403 })
  await assert.rejects(api.addDemoTask(), { code: 403 })
})

test('retry preserves previous execution and errors, then reaches terminal state', async () => {
  let time = 1000
  const api = createImportMock({ latency: 0, now: () => time })
  const result = await api.retryImport('IMP-20261116-003', { role: 'admin' })
  assert.equal(result.data.executions.length, 2)
  assert.equal(result.data.executions[0].status, 'PARTIAL')
  assert.equal(result.data.status, 'QUEUED')
  time += 1500
  assert.equal((await api.getImport(result.data.id)).data.status, 'RUNNING')
  time += 3000
  assert.equal((await api.getImport(result.data.id)).data.status, 'SUCCESS')
  assert.equal((await api.listImportErrors(result.data.id, { executionId: 'EXE-003-01' })).total, 6)
  await assert.rejects(api.retryImport(result.data.id, { role: 'admin' }), { code: 409 })
})

test('duplicate file content reuses the existing task; unknown PV units remain RAW only', async () => {
  let time = 1000
  const api = createImportMock({ latency: 0, now: () => time })
  const input = { file: workbook, format: 'PV_WORKBOOK', serviceAreaId: 'area-1', sourceUnit: '' }
  const first = await api.submitImport(input, { role: 'admin' })
  const second = await api.submitImport({ ...input, file: new File(['demo workbook bytes'], 'renamed.xlsx') }, { role: 'admin' })
  assert.equal(second.reused, true)
  assert.equal(first.data.id, second.data.id)
  time += 5000
  const task = (await api.getImport(first.data.id)).data
  assert.equal(task.status, 'PARTIAL')
  assert.equal(task.counts.standardAdded, 0)
  assert.equal(task.counts.rawAdded, 96)
})

test('error pagination and retry states', async () => {
  const api = createImportMock({ latency: 0 })
  const page = await api.listImportErrors('IMP-20261116-003', { page: 2, pageSize: 4 })
  assert.equal(page.rows.length, 2)
  assert.equal(page.total, 6)
  assert.equal(canRetryImport('RUNNING'), false)
  assert.equal(canRetryImport('INTERRUPTED'), true)
  await assert.rejects(api.getImport('missing'), { code: 404 })
})
