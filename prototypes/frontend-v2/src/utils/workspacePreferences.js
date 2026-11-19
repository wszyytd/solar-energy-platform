export const PRESET_KEY = 'solar-analysis-presets-v2'
export const MAX_PRESETS = 8
const allowedAssets = new Set(['pv-1', 'meter-1', 'inv-1', 'pv-2'])
export function normalizePreset(input) {
  if (!input || typeof input !== 'object' || !allowedAssets.has(input.assetId)) return null
  const date = String(input.date || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) return null
  const threshold = Number(input.threshold)
  if (!Number.isFinite(threshold) || threshold < 5 || threshold > 80) return null
  const id = String(input.id || '').slice(0, 80), name = String(input.name || '').trim().slice(0, 32)
  if (!id || !name) return null
  return { id, name, assetId: input.assetId, date, threshold, reference: input.reference !== false, weather: input.weather === true }
}
export function loadPresets(storage) {
  try {
    const value = JSON.parse(storage.getItem(PRESET_KEY) || '[]')
    if (!Array.isArray(value)) return []
    return value.map(normalizePreset).filter(Boolean).slice(0, MAX_PRESETS)
  } catch { return [] }
}
export function savePresets(storage, presets) {
  if (presets.length > MAX_PRESETS) throw new Error(`最多保存 ${MAX_PRESETS} 个本机方案，请先删除一个`)
  const valid = presets.map(normalizePreset)
  if (valid.some(p => !p)) throw new Error('方案包含无效的资产、日期或阈值')
  storage.setItem(PRESET_KEY, JSON.stringify(valid))
  return valid
}
