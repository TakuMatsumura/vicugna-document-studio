import { parse } from './document.ts'

// The candidate contract needs an unambiguous ID and a source byte range per deadline.
export function targets(text: string) {
  const rows = []
  const ids = new Set<string>()
  for (const block of parse(text).blocks) {
    if (block.kind !== 'table' || !block.headers.includes('登録期限')) continue
    const idIndex = block.headers.indexOf('ID')
    const dateIndex = block.headers.indexOf('登録期限')
    if (
      idIndex < 0 ||
      block.headers.lastIndexOf('ID') !== idIndex ||
      block.headers.lastIndexOf('登録期限') !== dateIndex
    )
      return []
    for (const cells of block.rows) {
      const id = cells[idIndex].text
      const date = cells[dateIndex]
      if (!id || ids.has(id) || !date.editable || rows.length >= 128) return []
      ids.add(id)
      rows.push({
        id,
        value: date.text,
        line: date.line + 1,
        startByte: date.startByte,
        endByte: date.endByte,
      })
    }
  }
  return rows
}
