import test from 'node:test'
import assert from 'node:assert/strict'
import { buildCommands, groupCommands, moveSelection, searchCommands } from '../src/utils/commands.js'

const assets = [
  { id: 'pv-1', name: '屋顶光伏阵列 A', code: 'DEMO_PV_01', type: 'PV', location: '综合楼屋顶' },
  { id: 'meter-1', name: '综合楼总用能表', code: 'DEMO_ENERGY_01', type: 'ENERGY' },
  { id: 'inv-1', name: '光伏逆变器 01', code: 'DEMO_INV_01', type: 'INVERTER' },
]

test('default command list contains the six pages and groups scenarios without flooding asset rows', () => {
  const commands = buildCommands({ role: 'admin', assets })
  assert.deepEqual(commands.filter(command => command.group === 'pages').map(command => command.to), [
    '/energy/cockpit', '/overview', '/energy/import', '/energy/history', '/energy/assets', '/energy/export',
  ])
  const defaults = searchCommands(commands, '')
  assert.equal(defaults.some(command => command.group === 'assets'), false)
  assert.deepEqual(groupCommands(defaults).map(group => group.label), ['常用页面', '快速场景'])
  assert.ok(commands.every(command => typeof command.to === 'string' || typeof command.to.path === 'string'))
  assert.ok(commands.every(command => !('execute' in command) && !('request' in command)))
})

test('viewer may view imports but cannot see an upload action', () => {
  const commands = buildCommands({ role: 'viewer', assets })
  assert.ok(commands.some(command => command.id === 'page-import'))
  assert.equal(commands.some(command => command.requiresWrite), false)
  assert.equal(searchCommands(commands, 'upload').length, 0)
  assert.equal(buildCommands({ role: '' }).some(command => command.requiresWrite), false)
  assert.equal(searchCommands(buildCommands({ role: 'admin' }), 'upload')[0].id, 'action-upload')
})

test('supports Chinese and English keywords, fullwidth input and multiword search', () => {
  const commands = buildCommands({ assets })
  assert.equal(searchCommands(commands, '驾驶舱')[0].id, 'page-cockpit')
  assert.equal(searchCommands(commands, 'ＣＯＣＫＰＩＴ')[0].id, 'page-cockpit')
  assert.ok(searchCommands(commands, 'power').some(command => command.id === 'scenario-pv'))
  assert.ok(searchCommands(commands, '缺失 覆盖率').some(command => command.id === 'scenario-energy'))
  assert.equal(searchCommands(commands, '  demo  pv  01  ')[0].id, 'asset-pv-1')
  assert.equal(searchCommands(commands, 'nonexistent energy asset').length, 0)
})

test('asset code exact matches rank first and navigate with the real catalog asset ID', () => {
  const commands = buildCommands({ assets })
  const result = searchCommands(commands, 'demo_pv_01')
  assert.equal(result[0].id, 'asset-pv-1')
  assert.deepEqual(result[0].to, { path: '/energy/history', query: { assetId: 'pv-1' } })
  assert.equal(searchCommands(commands, 'DEMOPV01')[0].id, 'asset-pv-1')
  assert.equal(searchCommands(commands, '综合楼总用能表')[0].id, 'asset-meter-1')
})

test('new and unmapped assets stay searchable but lead to the asset catalog, not history', () => {
  const pendingAssets = [
    { id: 'demo-1795000000000', name: '新增光伏阵列', code: 'NEW_PV_01', type: 'PV' },
    { id: 'unmapped-meter', name: '待接入电表', code: 'NEW_METER_01', type: 'ENERGY' },
  ]
  for (const role of ['admin', 'viewer']) {
    const commands = buildCommands({ role, assets: [...assets, ...pendingAssets] })
    for (const asset of pendingAssets) {
      const result = searchCommands(commands, asset.code)[0]
      assert.equal(result.id, `asset-${asset.id}`)
      assert.equal(result.to, '/energy/assets')
      assert.match(result.description, /尚未接入数据/)
      assert.match(result.description, /查看资产目录/)
      assert.doesNotMatch(result.description, /查看历史数据/)
    }
  }
})

test('all mapped sample assets, including the empty fixture, keep their history shortcuts', () => {
  const commands = buildCommands({ assets: [...assets, { id: 'pv-2', name: '停车棚光伏阵列', code: 'DEMO_PV_02', type: 'PV' }] })
  for (const assetId of ['pv-1', 'pv-2', 'meter-1', 'inv-1']) {
    const command = commands.find(item => item.id === `asset-${assetId}`)
    assert.deepEqual(command.to, { path: '/energy/history', query: { assetId } })
    assert.match(command.description, /查看历史数据/)
    assert.doesNotMatch(command.description, /尚未接入/)
  }
})

test('quick scenarios point to the expected query strings without creating any task', () => {
  const commands = buildCommands()
  for (const scenario of ['pv', 'energy', 'empty']) {
    assert.deepEqual(commands.find(command => command.id === `scenario-${scenario}`).to, { path: '/energy/history', query: { scenario } })
  }
  assert.deepEqual(commands.find(command => command.id === 'scenario-meter-cockpit').to, { path: '/energy/cockpit', query: { assetId: 'meter-1' } })
})

test('keyboard selection wraps, never exceeds the result count and supports no results', () => {
  assert.equal(moveSelection(0, 1, 3), 1)
  assert.equal(moveSelection(2, 1, 3), 0)
  assert.equal(moveSelection(0, -1, 3), 2)
  assert.equal(moveSelection(-1, 1, 3), 0)
  assert.equal(moveSelection(99, -1, 3), 2)
  assert.equal(moveSelection(0, 1, 0), -1)
  assert.equal(moveSelection(0, -1, 1), 0)
  assert.equal(moveSelection(NaN, 1, 3), 0)
})

test('returned commands are independent and malformed/duplicate asset records are ignored', () => {
  const first = buildCommands({ assets: [...assets, null, { id: '' }, assets[0]] })
  assert.equal(first.filter(command => command.group === 'assets').length, 3)
  first.find(command => command.id === 'scenario-pv').to.query.scenario = 'modified'
  assert.equal(buildCommands().find(command => command.id === 'scenario-pv').to.query.scenario, 'pv')
  assert.deepEqual(buildCommands({ assets: null }), buildCommands())
  assert.equal(searchCommands(first, '', { limit: 0 }).length, 0)
  assert.equal(searchCommands(first, 'data', { limit: 1 }).length <= 1, true)
})

test('group flattening retains each visible command once with stable order', () => {
  const results = searchCommands(buildCommands({ assets }), '光伏')
  const grouped = groupCommands(results)
  const flattened = grouped.flatMap(group => group.items)
  assert.equal(flattened.length, results.length)
  assert.equal(new Set(flattened.map(command => command.id)).size, results.length)
  assert.equal(grouped[0].items[0].id, results[0].id)
})
