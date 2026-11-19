export const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
export function beijingISO(date, time = '00:00:00') { return `${date}T${time}+08:00` }
export function validateFile(file, format) {
  if (!file) return '请选择一个文件'
  if (file.size === 0) return '文件为空，请选择有效文件'
  if (file.size > 20 * 1024 * 1024) return '单个文件大小不可超过 20 MiB'
  const ext = format === 'INVERTER_JSON' ? '.json' : '.xlsx'
  if (!file.name.toLowerCase().endsWith(ext)) return `该格式仅支持 ${ext} 文件`
  return ''
}
export function csvCell(value) {
  let s = value == null ? '' : String(value)
  if (/^[\s]*[=+\-@]/.test(s)) s = "'" + s
  return '"' + s.replaceAll('"', '""') + '"'
}
export function makeCSV(rows) { return '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') }
export function downloadText(name, data, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a'); a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
