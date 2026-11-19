import { validateFile } from '../../utils/data.js'

// Development-only in-memory service. No file is uploaded or parsed by this module.
export const importStatus = {
  QUEUED: { label: '排队中', tone: 'info' },
  RUNNING: { label: '执行中', tone: 'primary' },
  SUCCESS: { label: '成功', tone: 'success' },
  PARTIAL: { label: '部分成功', tone: 'warning' },
  FAILED: { label: '失败', tone: 'danger' },
  INTERRUPTED: { label: '中断', tone: 'info' },
}
export const canRetryImport = status => ['PARTIAL', 'FAILED', 'INTERRUPTED'].includes(status)
export const isActiveImport = status => ['QUEUED', 'RUNNING'].includes(status)
const FORMATS = [
  { code: 'PV_WORKBOOK', version: 'pv-hourly-v1', label: '光伏 Excel', extension: '.xlsx' },
  { code: 'ENERGY_WORKBOOK', version: 'energy-hourly-v1', label: '用能 Excel', extension: '.xlsx' },
  { code: 'INVERTER_JSON', version: 'inverter-5m-v1', label: '逆变器 JSON', extension: '.json' },
]
const clone = value => structuredClone(value)
const counts = (parsed = 0, rawAdded = 0, standardAdded = 0, duplicate = 0, conflict = 0, failed = 0) => ({ parsed, rawAdded, standardAdded, duplicate, conflict, failed })
const error = (message, code = 400) => Object.assign(new Error(message), { code })
const permission = role => { if (role !== 'admin') throw error('当前角色仅有查看权限，上传和重试需要 energy:import:add。', 403) }

export function validateImportRequest(input, assetCatalog = []) {
  const format = FORMATS.find(item => item.code === input.format)
  if (!format) throw error('请选择服务端已注册的文件格式')
  if (!input.serviceAreaId) throw error('请选择服务区')
  const fileError = validateFile(input.file, input.format)
  if (fileError) throw error(fileError)
  if (input.format === 'INVERTER_JSON') {
    if (!input.assetId) throw error('逆变器 JSON 必须选择目标资产')
    if (!assetCatalog.some(asset => asset.id === input.assetId && asset.areaId === input.serviceAreaId)) throw error('目标资产不属于当前服务区，请重新选择')
    if (input.sourceUnit) throw error('JSON 的单位来自文件序列，不接受统一单位覆盖')
  }
  if (input.format === 'PV_WORKBOOK' && !['', 'W', 'kW', undefined].includes(input.sourceUnit)) throw error('光伏来源单位仅支持 W、kW 或保持未确认')
  return format
}

export function createImportMock({ latency = 160, now = () => Date.now() } = {}) {
  let sequence = 4
  const timestamp = '2026-11-16T16:30:00+08:00'
  const partialErrors = [
    { id: 1, location: 'Sheet1 · 第 27 行 · D 列', code: 'INVALID_NUMBER', message: '用能值不是有效数值，该记录未进入标准层。' },
    { id: 2, location: 'Sheet1 · 第 42 行 · B 列', code: 'TIME_OUT_OF_RANGE', message: '时间字段超出该批次允许范围。' },
    { id: 3, location: 'Sheet1 · 第 56 行', code: 'VALUE_CONFLICT', message: '同一资产、指标和时刻已存在不同数值，请核对来源。' },
    { id: 4, location: 'Sheet1 · 第 61 行 · C 列', code: 'MISSING_METRIC', message: '指标字段为空，未生成标准记录。' },
    { id: 5, location: 'Sheet1 · 第 78 行 · D 列', code: 'INVALID_NUMBER', message: '该值为文本，未通过数值校验。' },
    { id: 6, location: 'Sheet1 · 第 91 行 · B 列', code: 'INVALID_TIME', message: '时间格式不符合当前注册格式。' },
  ]
  const execution = (id, status, data, errors = [], createdAt = timestamp) => ({ id, status, createdAt, finishedAt: createdAt, counts: data, errors })
  const tasks = [
    { id: 'IMP-20261116-003', fileName: '综合楼_用能小时数据.xlsx', format: 'ENERGY_WORKBOOK', formatVersion: 'energy-hourly-v1', serviceAreaId: 'area-1', assetId: '', sourceUnit: '', createdAt: timestamp, status: 'PARTIAL', executions: [execution('EXE-003-01', 'PARTIAL', counts(168, 160, 158, 2, 1, 5), partialErrors)] },
    { id: 'IMP-20261116-002', fileName: '屋顶光伏_小时功率.xlsx', format: 'PV_WORKBOOK', formatVersion: 'pv-hourly-v1', serviceAreaId: 'area-1', assetId: '', sourceUnit: 'kW', createdAt: '2026-11-16T14:25:00+08:00', status: 'SUCCESS', executions: [execution('EXE-002-01', 'SUCCESS', counts(120, 120, 120, 0, 0, 0))] },
    { id: 'IMP-20261116-001', fileName: '逆变器_原始采样.json', format: 'INVERTER_JSON', formatVersion: 'inverter-5m-v1', serviceAreaId: 'area-1', assetId: 'inv-1', sourceUnit: '', createdAt: '2026-11-16T10:08:00+08:00', status: 'FAILED', executions: [execution('EXE-001-01', 'FAILED', counts(0, 0, 0, 0, 0, 1), [{ id: 1, location: '$.series[0].unit', code: 'MISSING_UNIT', message: '序列缺少单位字段。请核对源数据；JSON 不支持统一覆盖单位。' }])] },
  ]
  const wait = () => new Promise(resolve => setTimeout(resolve, latency))
  function settle(task) {
    if (!task.startedAt || !isActiveImport(task.status)) return task
    const elapsed = now() - task.startedAt
    const run = task.executions.at(-1)
    if (elapsed >= 4200) {
      task.status = task.sourceUnit === '' && task.format === 'PV_WORKBOOK' ? 'PARTIAL' : 'SUCCESS'
      run.status = task.status
      run.finishedAt = new Date(now()).toISOString()
      run.counts = task.status === 'PARTIAL' ? counts(96, 96, 0, 0, 0, 0) : counts(96, 96, 96, 0, 0, 0)
      run.errors = task.status === 'PARTIAL' ? [{ id: 1, location: '工作簿 · 来源单位', code: 'UNIT_UNCONFIRMED', message: '来源单位未确认，仅保留 RAW；当前模拟记录未生成标准数据。' }] : []
    } else if (elapsed >= 1000) {
      task.status = 'RUNNING'; run.status = 'RUNNING'; run.counts = counts(elapsed >= 2600 ? 64 : 32, 0, 0, 0, 0, 0)
    }
    return task
  }
  function find(id) { const task = tasks.find(item => item.id === id); if (!task) throw error('未找到该导入任务', 404); return settle(task) }
  function publicTask(task) { settle(task); const value = clone(task); delete value.signature; delete value.startedAt; value.counts = clone(value.executions.at(-1).counts); return value }
  function queue(task) {
    task.status = 'QUEUED'; task.startedAt = now()
    task.executions.push({ id: `${task.id}-EXE-${String(task.executions.length + 1).padStart(2, '0')}`, status: 'QUEUED', createdAt: new Date(now()).toISOString(), finishedAt: null, counts: counts(), errors: [] })
    return task
  }
  return {
    async getFormats() { await wait(); return { code: 200, data: clone(FORMATS) } },
    async listImports({ search = '', status = '', page = 1, pageSize = 6 } = {}) {
      await wait()
      const filtered = tasks.map(settle).filter(task => (!status || task.status === status) && (!search || `${task.id} ${task.fileName}`.toLowerCase().includes(search.toLowerCase())))
      return { code: 200, rows: filtered.slice((page - 1) * pageSize, page * pageSize).map(publicTask), total: filtered.length }
    },
    async getImport(id) { await wait(); return { code: 200, data: publicTask(find(id)) } },
    async listImportErrors(id, { executionId, page = 1, pageSize = 4 } = {}) {
      await wait(); const task = find(id)
      const run = task.executions.find(item => item.id === executionId) || (!executionId ? task.executions.at(-1) : null)
      if (!run) throw error('未找到该执行记录', 404)
      return { code: 200, rows: clone(run.errors.slice((page - 1) * pageSize, page * pageSize)), total: run.errors.length }
    },
    async submitImport(input, { role = 'viewer', assetCatalog = [] } = {}) {
      permission(role)
      const format = validateImportRequest(input, assetCatalog)
      const buffer = await input.file.arrayBuffer()
      const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer)
      const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
      const signature = [fingerprint, input.format, input.serviceAreaId, input.assetId || '', input.sourceUnit || ''].join(':')
      await wait()
      const old = tasks.find(task => task.signature === signature)
      if (old) return { code: 200, data: publicTask(old), reused: true }
      const id = `IMP-DEMO-${String(sequence++).padStart(3, '0')}`
      const task = queue({ id, fileName: input.file.name, format: format.code, formatVersion: format.version, serviceAreaId: input.serviceAreaId, assetId: input.assetId || '', sourceUnit: input.sourceUnit || '', createdAt: new Date(now()).toISOString(), signature, executions: [] })
      tasks.unshift(task)
      return { code: 200, data: publicTask(task), reused: false }
    },
    async retryImport(id, { role = 'viewer' } = {}) {
      permission(role); await wait(); const task = find(id)
      if (!canRetryImport(task.status)) throw error('仅失败、部分成功或中断的任务允许重试', 409)
      queue(task); return { code: 200, data: publicTask(task) }
    },
    async addDemoTask({ role = 'viewer', status = 'PARTIAL' } = {}) {
      permission(role); await wait()
      if (!['PARTIAL', 'FAILED', 'INTERRUPTED'].includes(status)) throw error('未知演示状态')
      const id = `IMP-DEMO-${String(sequence++).padStart(3, '0')}`
      const task = { id, fileName: status === 'INTERRUPTED' ? '模拟_中断任务.xlsx' : status === 'FAILED' ? '模拟_校验失败.json' : '模拟_部分成功.xlsx', format: status === 'FAILED' ? 'INVERTER_JSON' : 'ENERGY_WORKBOOK', formatVersion: status === 'FAILED' ? 'inverter-5m-v1' : 'energy-hourly-v1', serviceAreaId: 'area-1', assetId: status === 'FAILED' ? 'inv-1' : '', sourceUnit: '', createdAt: new Date(now()).toISOString(), status, executions: [execution(`${id}-EXE-01`, status, status === 'PARTIAL' ? counts(168, 160, 158, 2, 1, 5) : counts(32, 0, 0, 0, 0, status === 'FAILED' ? 1 : 0), status === 'PARTIAL' ? partialErrors : [{ id: 1, location: status === 'FAILED' ? '$.series[0].unit' : '执行器', code: status === 'FAILED' ? 'MISSING_UNIT' : 'WORKER_INTERRUPTED', message: status === 'FAILED' ? '模拟单位缺失错误。' : '模拟执行器中断，可重新执行；已有执行记录保留。' }], new Date(now()).toISOString())] }
      tasks.unshift(task); return { code: 200, data: publicTask(task) }
    },
  }
}

export const importAPI = createImportMock()
