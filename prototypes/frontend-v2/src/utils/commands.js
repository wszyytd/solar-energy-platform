// Navigation-only command registry. Commands never make requests or create tasks.
export const COMMAND_GROUPS = Object.freeze({
  pages: '常用页面',
  scenarios: '快速场景',
  assets: '能源资产',
})

const PAGE_COMMANDS = [
  { id: 'page-cockpit', title: '能源驾驶舱', description: '在一个视图中观察能源变化', icon: 'activity', to: '/energy/cockpit', keywords: 'cockpit dashboard energy monitor 驾驶舱 监测 总览' },
  { id: 'page-overview', title: '项目概览', description: '项目介绍与完整数据工作流', icon: 'home', to: '/overview', keywords: 'overview home workspace 首页 概览 工作空间 工作台' },
  { id: 'page-import', title: '数据导入', description: '查看导入任务、执行历史与错误定位', icon: 'upload', to: '/energy/import', keywords: 'import tasks file excel json 导入 任务 文件 执行历史 错误' },
  { id: 'page-history', title: '历史查询', description: '查询曲线、数据明细与用能统计', icon: 'chart', to: '/energy/history', keywords: 'history query analytics chart statistics 趋势 曲线 查询 统计 明细' },
  { id: 'page-assets', title: '资产管理', description: '按服务区组织能源资产', icon: 'assets', to: '/energy/assets', keywords: 'assets catalog devices equipment 资产 目录 设备 服务区' },
  { id: 'page-export', title: '导出任务', description: '按任务编号查看状态与下载 CSV', icon: 'download', to: '/energy/export', keywords: 'export download csv 导出 下载 文件 任务编号' },
]

const SCENARIO_COMMANDS = [
  { id: 'scenario-pv', title: '查看光伏功率曲线', description: '光伏样例 · kW · 标准层', icon: 'sun', to: { path: '/energy/history', query: { scenario: 'pv' } }, keywords: 'pv solar photovoltaic power 光伏 功率 曲线 示例' },
  { id: 'scenario-energy', title: '检查用能数据缺口', description: '用能样例 · kWh · 含缺失时段', icon: 'bolt', to: { path: '/energy/history', query: { scenario: 'energy' } }, keywords: 'energy consumption gap missing coverage 用能 用电 电量 缺口 缺失 覆盖率' },
  { id: 'scenario-empty', title: '查看无数据场景', description: '空数据示例 · 不补零、不伪造数据', icon: 'search', to: { path: '/energy/history', query: { scenario: 'empty' } }, keywords: 'empty no data 空状态 无数据 空白' },
  { id: 'scenario-meter-cockpit', title: '在驾驶舱查看综合楼用能', description: '直达综合楼总用能表', icon: 'activity', to: { path: '/energy/cockpit', query: { assetId: 'meter-1' } }, keywords: 'cockpit energy meter 驾驶舱 综合楼 总用能表 电表' },
]

const cloneCommand = (command, group) => ({
  ...command,
  group,
  to: typeof command.to === 'string' ? command.to : { path: command.to.path, query: { ...command.to.query } },
})

// Only these assets have metric mappings in the current synthetic query service.
// A newly created catalog entry must not imply telemetry is already connected.
const TELEMETRY_FIXTURE_ASSETS = new Set(['pv-1', 'pv-2', 'meter-1', 'inv-1'])

export function buildCommands({ role = 'viewer', assets = [] } = {}) {
  const result = [
    ...PAGE_COMMANDS.map(command => cloneCommand(command, 'pages')),
    ...SCENARIO_COMMANDS.map(command => cloneCommand(command, 'scenarios')),
  ]
  if (role === 'admin') result.push({
    id: 'action-upload', group: 'scenarios', title: '前往数据上传', description: '打开数据导入页面，再选择本地文件', icon: 'upload',
    to: '/energy/import', keywords: 'upload add file excel json 上传 文件 新建 导入', requiresWrite: true,
  })
  const seen = new Set()
  for (const asset of Array.isArray(assets) ? assets : []) {
    if (!asset || typeof asset.id !== 'string' || !asset.id.trim() || seen.has(asset.id)) continue
    seen.add(asset.id)
    const code = String(asset.code || asset.id)
    const hasTelemetryMapping = TELEMETRY_FIXTURE_ASSETS.has(asset.id)
    result.push({
      id: `asset-${asset.id}`, group: 'assets', title: String(asset.name || code),
      description: `${code} · ${hasTelemetryMapping ? '查看历史数据' : '尚未接入数据 · 查看资产目录'}`, code,
      icon: asset.type === 'PV' ? 'sun' : asset.type === 'ENERGY' ? 'bolt' : 'activity',
      to: hasTelemetryMapping ? { path: '/energy/history', query: { assetId: asset.id } } : '/energy/assets',
      keywords: `${asset.id} ${code} ${code.replace(/[^a-zA-Z0-9]/g, '')} ${String(asset.location || '')} ${String(asset.description || '')} ${asset.type === 'PV' ? 'pv solar photovoltaic 光伏' : asset.type === 'ENERGY' ? 'energy meter 用能 电表' : 'inverter 逆变器'}`,
      searchOnly: true,
    })
  }
  return result
}

function normalize(value) { return String(value ?? '').normalize('NFKC').toLocaleLowerCase('en-US').trim().replace(/\s+/g, ' ') }

export function searchCommands(commands, query = '', { limit = 30 } = {}) {
  const text = normalize(query)
  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 30
  if (!Array.isArray(commands) || !max) return []
  if (!text) return commands.filter(command => !command.searchOnly).slice(0, max)
  const tokens = text.split(' ')
  return commands.map((command, order) => {
    const title = normalize(command.title), code = normalize(command.code)
    const haystack = normalize(`${command.title} ${command.description || ''} ${command.keywords || ''} ${command.code || ''}`)
    if (!tokens.every(token => haystack.includes(token))) return null
    const score = code === text ? 110 : title === text ? 100 : title.startsWith(text) ? 80 : title.includes(text) ? 60 : code.includes(text) && code ? 55 : 30
    return { command, score, order }
  }).filter(Boolean).sort((a, b) => b.score - a.score || a.order - b.order).slice(0, max).map(item => item.command)
}

export function groupCommands(commands) {
  const groups = new Map()
  for (const command of commands) {
    const id = command.group || 'pages'
    if (!groups.has(id)) groups.set(id, { id, label: COMMAND_GROUPS[id] || id, items: [] })
    groups.get(id).items.push(command)
  }
  return [...groups.values()]
}

export function moveSelection(index, delta, count) {
  const length = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
  if (!length) return -1
  const step = Number.isFinite(delta) ? Math.trunc(delta) : 0
  const current = Number.isFinite(index) ? Math.trunc(index) : -1
  if (current < 0 || current >= length) return step < 0 ? length - 1 : 0
  return ((current + step) % length + length) % length
}
