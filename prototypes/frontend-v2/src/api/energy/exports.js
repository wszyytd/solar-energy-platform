import { makeCSV } from '../../utils/data.js'

// Explicit browser-memory fixture. This is not a backend task/history API.
export const exportEndpoints = Object.freeze({
  create: 'POST /api/v1/energy/exports',
  detail: 'GET /api/v1/energy/exports/{id}',
  retry: 'POST /api/v1/energy/exports/{id}/retry',
  download: 'GET /api/v1/energy/exports/{id}/download',
})

export class ExportError extends Error {
  constructor(message, code = 400) { super(message); this.name = 'ExportError'; this.code = code }
}

export function validateExportQuery(query) {
  const result = Object.fromEntries(['assetId', 'metricId', 'start', 'end', 'layer'].map(key => [key, String(query[key] ?? '')]))
  if (!result.assetId || !result.metricId) throw new ExportError('请选择资产与指标后再申请导出')
  const zoned = /(?:Z|[+-]\d{2}:\d{2})$/
  if (![result.start, result.end].every(value => zoned.test(value) && Number.isFinite(Date.parse(value)))) {
    throw new ExportError('时间必须是带时区的 ISO 格式')
  }
  const duration = Date.parse(result.end) - Date.parse(result.start)
  if (duration <= 0) throw new ExportError('结束时间必须晚于开始时间')
  if (duration > 31 * 86400000) throw new ExportError('本原型单次查询最多 31 天，请缩小范围')
  if (!['RAW', 'STANDARD'].includes(result.layer)) throw new ExportError('请选择 RAW 或标准数据层')
  return result
}

export function createExportStore({ now = Date.now } = {}) {
  const tasks = new Map()
  let serial = 0
  const authorize = owner => { if (!owner) throw new ExportError('请先选择演示身份', 401) }
  const authorizeLayer = (query, owner) => {
    if (owner === 'viewer' && query.layer === 'RAW') {
      throw new ExportError('当前查看者身份没有 RAW 数据权限，请返回历史查询选择标准数据（模拟 403）。', 403)
    }
  }
  const copy = task => ({
    id: task.id, status: task.status, query: { ...task.query }, assetName: task.assetName,
    metricName: task.metricName, createdAt: task.createdAt, attempt: task.attempt,
    rowCount: task.status === 'SUCCESS' ? task.rows.length : null,
    error: task.error, failureCode: task.failureCode, mock: true,
  })
  const update = task => {
    if (!['QUEUED', 'RUNNING'].includes(task.status)) return task
    const elapsed = now() - task.startedAt
    if (elapsed < 650) task.status = 'QUEUED'
    else if (elapsed < 1800) task.status = 'RUNNING'
    else {
      task.status = task.scenario === 'interrupted' ? 'INTERRUPTED' : ['failure', 'snapshot'].includes(task.scenario) ? 'FAILED' : 'SUCCESS'
      task.failureCode = task.scenario === 'snapshot' ? 'SNAPSHOT_CHANGED' : task.scenario === 'failure' ? 'DEMO_GENERATION_FAILED' : task.scenario === 'interrupted' ? 'DEMO_INTERRUPTED' : ''
      task.error = task.scenario === 'snapshot' ? '数据快照已变化，请返回历史查询重新申请。' : task.scenario === 'failure' ? '模拟文件生成失败；原查询条件已保留，可以重试。' : task.scenario === 'interrupted' ? '模拟导出执行中断，可以重试。' : ''
    }
    return task
  }
  const find = (id, owner) => {
    authorize(owner)
    if (id === 'DEMO-403') throw new ExportError('无权访问该导出任务。查看者与管理员均只能下载自己的任务（模拟 403）。', 403)
    const task = tasks.get(id)
    if (!task) throw new ExportError('未找到任务。本原型只保留当前页面会话的内存任务，刷新页面或跨设备后不可恢复。', 404)
    if (task.owner !== owner) throw new ExportError('该任务属于另一演示身份，无权访问（模拟 403）。', 403)
    authorizeLayer(task.query, owner)
    return update(task)
  }
  return {
    create(query, { owner, rows = [], assetName = '', metricName = '', scenario = 'success' } = {}) {
      authorize(owner)
      const normalized = validateExportQuery(query)
      authorizeLayer(normalized, owner)
      if (!Array.isArray(rows)) throw new ExportError('导出快照必须是数据行数组')
      if (!['success', 'failure', 'interrupted', 'snapshot'].includes(scenario)) throw new ExportError('未知演示场景')
      const timestamp = now()
      const id = `EXP-${timestamp.toString(36).toUpperCase()}-${String(++serial).padStart(3, '0')}`
      const task = { id, owner, query: normalized, rows: rows.map(row => ({ ...row })), assetName, metricName,
        status: 'QUEUED', scenario, startedAt: timestamp, createdAt: new Date(timestamp).toISOString(), attempt: 1, error: '', failureCode: '' }
      tasks.set(id, task)
      return copy(task)
    },
    get(id, owner) { return copy(find(id, owner)) },
    retry(id, owner) {
      const task = find(id, owner)
      if (task.failureCode === 'SNAPSHOT_CHANGED') throw new ExportError('数据快照已变化，请返回历史查询重新申请。', 409)
      if (!['FAILED', 'INTERRUPTED'].includes(task.status)) throw new ExportError('只有失败或中断的任务支持重试', 409)
      Object.assign(task, { status: 'QUEUED', scenario: 'success', startedAt: now(), attempt: task.attempt + 1, error: '', failureCode: '' })
      return copy(task)
    },
    download(id, owner) {
      const task = find(id, owner)
      if (task.status !== 'SUCCESS') throw new ExportError('任务尚未成功，暂不可下载', 409)
      const rows = [['时间（北京时间）', '资产', '指标', '数值', '单位', '质量', '数据层', '来源', '数据性质'],
        ...task.rows.map(row => [row.timestamp, task.assetName || task.query.assetId, task.metricName || task.query.metricId, row.value,
          row.unit, row.quality, row.layer || task.query.layer, row.source || '', 'MOCK · 合成演示数据'])]
      return { filename: `MOCK_${id}.csv`, contentType: 'text/csv;charset=utf-8', body: makeCSV(rows), rowCount: task.rows.length }
    },
  }
}

// Integration helper: call only after an authenticated fetch using the existing JWT client.
// Reject HTTP failures and business-error JSON before any browser download is created.
export async function readCsvResponse(response) {
  const type = response.headers.get('content-type') || ''
  const disposition = response.headers.get('content-disposition') || ''
  const body = await response.text()
  const looksJson = /^\s*[\[{]/.test(body.replace(/^\uFEFF/, ''))
  if (!response.ok || /json/i.test(type) || looksJson) {
    let message = `导出下载失败（HTTP ${response.status}）`
    let code = response.status
    try { const data = JSON.parse(body); message = data.msg || data.message || message; code = data.code || code } catch { /* Non-JSON error text must not become a CSV. */ }
    throw new ExportError(message, code)
  }
  if (!/^(text\/csv|application\/csv)(?:;|$)/i.test(type) && !(/^application\/octet-stream(?:;|$)/i.test(type) && /\.csv(?:[";\s]|$)/i.test(disposition))) {
    throw new ExportError('响应不是 CSV 附件，已停止下载', 502)
  }
  return body.startsWith('\uFEFF') ? body : '\uFEFF' + body
}

export const exportStore = createExportStore()
