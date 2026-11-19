import test from 'node:test'
import assert from 'node:assert/strict'
import * as echarts from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, DataZoomComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { getChartFocusAction, focusChartIndex } from '../src/utils/chartFocus.js'
import { getInsightDataset } from '../src/api/energy/insights.js'

echarts.use([LineChart, GridComponent, TooltipComponent, DataZoomComponent, SVGRenderer])

function fakeChart({ x = 180, rect = { x: 45, y: 25, width: 400, height: 200 }, disposed = false } = {}) {
  const actions = []
  return {
    actions, isDisposed: () => disposed,
    getModel: () => ({ getComponent: () => ({ coordinateSystem: { getRect: () => rect } }) }),
    convertToPixel: () => x,
    dispatchAction: action => actions.push(action),
  }
}

function realChart() {
  const dataset = getInsightDataset({ assetId: 'meter-1' })
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 640, height: 320 })
  chart.setOption({
    animation: false, grid: { left: 45, right: 20, top: 25, bottom: 45 },
    tooltip: { trigger: 'axis', triggerOn: 'none' }, axisPointer: { triggerOn: 'none' },
    xAxis: { type: 'category', boundaryGap: false, data: dataset.points.map(point => point.label) },
    yAxis: { type: 'value' }, dataZoom: [{ type: 'inside', start: 0, end: 100 }],
    series: [{ type: 'line', connectNulls: false, data: dataset.points.map(point => point.actual) }],
  })
  return { chart, dataset }
}

test('focus action uses category index and interior grid pixels, not a series value', () => {
  const chart = fakeChart()
  const action = getChartFocusAction(chart, 9)
  assert.deepEqual(action, { type: 'updateAxisPointer', x: 180, y: 125, axesInfo: [{ axisDim: 'x', axisIndex: 0, value: 9 }] })
  assert.equal(action.seriesIndex, undefined)
  assert.equal(action.dataIndex, undefined)
  assert.equal(focusChartIndex(chart, 9), true)
  assert.deepEqual(chart.actions, [action])
})

test('invalid indices, disposed charts and missing/collapsed geometry safely do nothing', () => {
  for (const index of [-1, NaN, Infinity, 1.5, '9']) assert.equal(focusChartIndex(fakeChart(), index), false)
  for (const chart of [null, {}, fakeChart({ disposed: true }), fakeChart({ x: NaN }), fakeChart({ rect: { x: 0, y: 0, width: 0, height: 200 } }), fakeChart({ rect: { x: 0, y: 0, width: 200, height: 0 } }), { getModel() { throw new Error('disposed during layout') } }]) {
    assert.equal(focusChartIndex(chart, 9), false)
    assert.equal(getChartFocusAction(chart, 9), null)
  }
})

test('out-of-window point only resets zoom when ensureVisible is requested', () => {
  const chart = fakeChart({ x: 600 })
  assert.equal(focusChartIndex(chart, 9), false)
  assert.deepEqual(chart.actions, [])
  const dispatch = chart.dispatchAction
  chart.dispatchAction = action => { dispatch(action); if (action.type === 'dataZoom') chart.convertToPixel = () => 220 }
  assert.equal(focusChartIndex(chart, 9, { ensureVisible: true }), true)
  assert.equal(chart.actions[0].type, 'dataZoom')
  assert.equal(chart.actions[1].type, 'updateAxisPointer')
  assert.equal(chart.actions[1].x, 220)
})

test('ECharts places an axis pointer on all real missing hours without adding zero data', () => {
  const { chart, dataset } = realChart()
  try {
    const before = chart.getOption().series[0].data.slice()
    for (const index of [9, 10, 16]) {
      assert.equal(dataset.points[index].actual, null)
      assert.equal(focusChartIndex(chart, index), true)
      const pointer = chart.getModel().getComponent('xAxis', 0).getModel('axisPointer').option
      assert.equal(pointer.status, 'show')
      assert.equal(pointer.value, index)
    }
    assert.deepEqual(chart.getOption().series[0].data, before)
    assert.deepEqual(before.filter(value => value === null), [null, null, null])
    assert.equal(dataset.stats.observedCount, 21)
  } finally { chart.dispose() }
})

test('zero values and first/last timestamps remain focusable', () => {
  const { chart } = realChart()
  try {
    const data = chart.getOption().series[0].data.slice(); data[0] = 0
    chart.setOption({ series: [{ data }] })
    for (const index of [0, 23]) {
      assert.equal(focusChartIndex(chart, index), true)
      assert.equal(chart.getModel().getComponent('xAxis', 0).getModel('axisPointer').option.value, index)
    }
    assert.equal(chart.getOption().series[0].data[0], 0)
  } finally { chart.dispose() }
})

test('focus can restore a missing hour after resize and after zoom excludes it', () => {
  const { chart } = realChart()
  try {
    const initial = getChartFocusAction(chart, 16)
    chart.resize({ width: 900, height: 500 })
    const resized = getChartFocusAction(chart, 16)
    assert.notEqual(resized.x, initial.x)
    assert.notEqual(resized.y, initial.y)
    assert.equal(focusChartIndex(chart, 16), true)
    chart.dispatchAction({ type: 'dataZoom', start: 0, end: 25 })
    assert.equal(focusChartIndex(chart, 16, { ensureVisible: true }), true)
    const pointer = chart.getModel().getComponent('xAxis', 0).getModel('axisPointer').option
    assert.equal(pointer.status, 'show'); assert.equal(pointer.value, 16)
    assert.equal(chart.getOption().series[0].data[16], null)
  } finally { chart.dispose() }
})
