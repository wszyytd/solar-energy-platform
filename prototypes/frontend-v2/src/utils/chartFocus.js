// Focus a category timestamp, not a series value. Missing telemetry has no valid
// series y coordinate, so showTip({ seriesIndex, dataIndex }) cannot locate it.
// A grid-interior pixel is pointer geometry only; it never adds a zero/value row.
function geometry(chart, index, { xAxisIndex = 0, gridIndex = 0 } = {}) {
  if (!chart || chart.isDisposed?.() || !Number.isInteger(index) || index < 0 ||
      !Number.isInteger(xAxisIndex) || xAxisIndex < 0 || !Number.isInteger(gridIndex) || gridIndex < 0) return null
  const grid = chart.getModel?.().getComponent('grid', gridIndex)?.coordinateSystem?.getRect?.()
  if (!grid || ![grid.x, grid.y, grid.width, grid.height].every(Number.isFinite) || grid.width <= 0 || grid.height <= 0) return null
  const x = chart.convertToPixel?.({ xAxisIndex }, index)
  if (!Number.isFinite(x)) return null
  return { x, y: grid.y + grid.height / 2, left: grid.x, right: grid.x + grid.width, index, xAxisIndex }
}

function actionFor(point) {
  if (!point || point.x < point.left - 0.01 || point.x > point.right + 0.01) return null
  return {
    type: 'updateAxisPointer', x: Math.min(point.right, Math.max(point.left, point.x)), y: point.y,
    axesInfo: [{ axisDim: 'x', axisIndex: point.xAxisIndex, value: point.index }],
  }
}

export function getChartFocusAction(chart, index, options) {
  try { return actionFor(geometry(chart, index, options)) }
  catch { return null } // A resize/dispose race must not break the page.
}

export function focusChartIndex(chart, index, { ensureVisible = false, ...options } = {}) {
  try {
    let point = geometry(chart, index, options)
    if (!point || typeof chart.dispatchAction !== 'function') return false
    if (ensureVisible && !actionFor(point)) {
      chart.dispatchAction({ type: 'dataZoom', start: 0, end: 100 })
      point = geometry(chart, index, options)
    }
    const action = actionFor(point)
    if (!action) return false
    chart.dispatchAction(action)
    return true
  } catch { return false }
}
