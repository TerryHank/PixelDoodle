import type { PaletteColor, PixelMatrix } from '@/types/api'

interface Surface {
  matrix: PixelMatrix
  colors: Map<string, PaletteColor>
  cell: number
  labels: boolean
  selected: Set<string>
}

export interface Frame extends Surface {
  canvas: HTMLCanvasElement
}

function grid(context: CanvasRenderingContext2D, cell: number, left: number, top: number, right: number, bottom: number) {
  if (cell < 5) return
  context.strokeStyle = cell >= 9 ? 'rgba(15, 23, 42, 0.16)' : 'rgba(15, 23, 42, 0.1)'
  context.lineWidth = 1
  context.beginPath()
  for (let x = left; x < right; x += cell) {
    context.moveTo(x + 0.5, top)
    context.lineTo(x + 0.5, bottom)
  }
  for (let y = top; y < bottom; y += cell) {
    context.moveTo(left, y + 0.5)
    context.lineTo(right, y + 0.5)
  }
  context.stroke()
}

function label(context: CanvasRenderingContext2D, code: string, x: number, y: number, cell: number) {
  context.fillStyle = 'rgba(48, 32, 18, 0.74)'
  context.fillText(code, x + cell / 2, y + cell / 2, cell - 2)
}

function highlight(context: CanvasRenderingContext2D, left: number, top: number, cell: number) {
  context.fillStyle = 'rgba(35, 199, 220, 0.28)'
  context.strokeStyle = '#06b6d4'
  const width = Math.max(1, Math.min(3, cell * 0.18))
  context.lineWidth = width
  context.fillRect(left, top, cell, cell)
  context.strokeRect(left + width / 2, top + width / 2, cell - width, cell - width)
}

// Every pixel in the grid belongs to one cell, including its left and top edges.
export function drawCell(context: CanvasRenderingContext2D, frame: Surface, x: number, y: number, code: string | null) {
  const { cell, selected, colors, labels } = frame
  const left = x * cell
  const top = y * cell
  context.fillStyle = code ? colors.get(code)?.hex ?? '#e2e8f0' : '#ffffff'
  context.fillRect(left, top, cell, cell)
  grid(context, cell, left, top, left + cell, top + cell)
  if (labels && code && cell >= 11) label(context, code, left, top, cell)
  if (selected.size && selected.has(`${x}:${y}`)) highlight(context, left, top, cell)
}

export function renderFrame(frame: Frame, previous?: Frame) {
  const { canvas, cell, colors, matrix, selected, labels } = frame
  // Request a low-latency canvas on browsers that support direct presentation.
  const context = canvas.getContext('2d', { desynchronized: true })
  if (!context) return
  const width = (matrix[0]?.length ?? 1) * cell
  const height = Math.max(1, matrix.length) * cell
  const sameSurface = previous?.canvas === canvas && previous.cell === cell &&
    previous.colors === colors && previous.labels === labels &&
    canvas.width === width && canvas.height === height
  // A large deselection is cheaper as a single grid pass than thousands of cell restores.
  if (sameSurface && previous.matrix === matrix &&
      previous.selected.size - selected.size <= matrix.length * (matrix[0]?.length ?? 0) / 3) {
    if (previous.selected === selected) return frame
    // Restore removed highlights and paint new overlays directly on the existing grid.
    for (const selection of [previous.selected, selected]) {
      const other = selection === selected ? previous.selected : selected
      for (const key of selection) {
        if (other.has(key)) continue
        const [x, y] = key.split(':').map(Number)
        if (matrix[y]?.[x] === undefined) continue
        if (selection === selected) highlight(context, x * cell, y * cell, cell)
        else drawCell(context, frame, x, y, matrix[y][x])
      }
    }
    return frame
  }
  if (sameSurface && previous.selected === selected &&
      matrix.filter((row, y) => row !== previous.matrix[y]).length <= Math.max(1, matrix.length / 3)) {
    for (let y = 0; y < matrix.length; y++) {
      const row = matrix[y]
      const old = previous.matrix[y]
      if (old === row) continue
      for (let x = 0; x < row.length; x++) {
        if (row[x] !== old?.[x]) drawCell(context, frame, x, y, row[x])
      }
    }
    return frame
  }

  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  context.imageSmoothingEnabled = false
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  matrix.forEach((row, y) => {
    for (let start = 0; start < row.length;) {
      const code = row[start]
      let end = start + 1
      while (end < row.length && row[end] === code) end++
      if (code) {
        context.fillStyle = colors.get(code)?.hex ?? '#e2e8f0'
        context.fillRect(start * cell, y * cell, (end - start) * cell, cell)
      }
      start = end
    }
  })
  grid(context, cell, 0, 0, width, height)
  if (labels && cell >= 11) {
    context.font = `700 ${Math.max(6, Math.floor(cell * 0.28))}px sans-serif`
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    matrix.forEach((row, y) => row.forEach((code, x) => {
      if (code) label(context, code, x * cell, y * cell, cell)
    }))
  }
  for (const key of selected) {
    const [x, y] = key.split(':').map(Number)
    highlight(context, x * cell, y * cell, cell)
  }
  return frame
}
