export interface ViewTransform { scale: number; x: number; y: number }
export interface ViewSize { width: number; height: number }
export interface Point { x: number; y: number }

export function fitCanvas(viewport: ViewSize, columns: number, rows: number) {
  const longest = Math.max(1, columns, rows)
  const virtualLongest = longest * Math.max(1, Math.floor(640 / longest))
  const maxDimension = Math.max(1, Math.min(virtualLongest,
    Math.floor(Math.min(viewport.width / Math.max(1, columns), viewport.height / Math.max(1, rows)) * longest)))
  return { maxDimension, width: Math.max(1, Math.round(columns / longest * maxDimension)), height: Math.max(1, Math.round(rows / longest * maxDimension)) }
}

export function constrainView(view: ViewTransform, viewport: ViewSize, canvas: ViewSize): ViewTransform {
  const scale = Math.max(1, Math.min(4, view.scale))
  const axis = (offset: number, available: number, length: number) => length <= available
    ? (available - length) / 2 : Math.max(available - length, Math.min(0, offset))
  return { scale, x: axis(view.x, viewport.width, canvas.width * scale), y: axis(view.y, viewport.height, canvas.height * scale) }
}

export function pinchView(start: ViewTransform, anchor: Point, center: Point, ratio: number, viewport: ViewSize, canvas: ViewSize) {
  const scale = Math.max(1, Math.min(4, start.scale * ratio))
  const factor = scale / start.scale
  return constrainView({ scale, x: center.x - (anchor.x - start.x) * factor, y: center.y - (anchor.y - start.y) * factor }, viewport, canvas)
}

export function pointToCell(point: Point, view: ViewTransform, canvas: ViewSize, columns: number, rows: number) {
  const x = Math.floor((point.x - view.x) / (canvas.width * view.scale) * columns)
  const y = Math.floor((point.y - view.y) / (canvas.height * view.scale) * rows)
  return x < 0 || y < 0 || x >= columns || y >= rows ? null : { x, y }
}
