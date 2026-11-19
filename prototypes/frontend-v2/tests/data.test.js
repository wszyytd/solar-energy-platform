import test from 'node:test'
import assert from 'node:assert/strict'
import { csvCell, makeCSV, beijingISO } from '../src/utils/data.js'
test('CSV escapes commas and quotes and prefixes formula-like content', () => {
  assert.equal(csvCell('a,"b"'),'"a,""b"""')
  assert.equal(csvCell('=1+1'),'"\'=1+1"')
  assert.equal(csvCell(' @x'),'"\' @x"')
  assert.equal(csvCell(null),'""')
})
test('CSV includes BOM and CRLF for spreadsheet compatibility', () => {
  const csv=makeCSV([['时间','数值'],['2026-11-16',24]])
  assert.equal(csv.charCodeAt(0),0xfeff)
  assert.equal(csv.split('\r\n').length,2)
})
test('date-only filters produce explicit Beijing timezone', () => {
  assert.equal(beijingISO('2026-11-16'),'2026-11-16T00:00:00+08:00')
})
