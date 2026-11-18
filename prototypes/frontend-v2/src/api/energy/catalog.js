import { reactive } from 'vue'
export const serviceAreas = [{ id: 'area-1', name: '云栖服务区', code: 'DEMO_AREA_01' }, { id: 'area-2', name: '青山服务区', code: 'DEMO_AREA_02' }]
export const assets = reactive([
 { id: 'pv-1', areaId: 'area-1', name: '屋顶光伏阵列 A', code: 'DEMO_PV_01', type: 'PV', location: '综合楼 · 屋顶', capacity: 120, description: '仅用于界面演示的光伏资产' },
 { id: 'meter-1', areaId: 'area-1', name: '综合楼总用能表', code: 'DEMO_ENERGY_01', type: 'ENERGY', location: '综合楼 · 配电室', capacity: null, description: '区间用能示例；不与分表叠加' },
 { id: 'inv-1', areaId: 'area-1', name: '光伏逆变器 01', code: 'DEMO_INV_01', type: 'INVERTER', location: '综合楼 · 屋顶', capacity: 60, description: '逆变器五分钟采样示例' },
 { id: 'pv-2', areaId: 'area-2', name: '停车棚光伏阵列', code: 'DEMO_PV_02', type: 'PV', location: '停车区 · 北侧', capacity: 80, description: '空数据场景示例' },
])
export const metrics = [
 { id: 'active-power', name: '有功功率', unit: 'kW', kind: 'instant', types: ['PV','INVERTER'] },
 { id: 'interval-energy', name: '区间用电量', unit: 'kWh', kind: 'interval', types: ['ENERGY'] },
 { id: 'voltage', name: '交流电压', unit: 'V', kind: 'instant', types: ['INVERTER'] },
]
export const DEMO_DATE = '2026-11-16'
export function assetMetrics(assetId) { const type = assets.find(a => a.id === assetId)?.type; return metrics.filter(m => m.types.includes(type)) }
export async function getServiceAreas() { return { code: 200, data: serviceAreas } }
export async function getAssets(areaId) { const rows = assets.filter(a => !areaId || a.areaId === areaId); return { code: 200, rows, total: rows.length } }
export async function getMetrics(assetId) { return { code: 200, data: assetMetrics(assetId) } }
