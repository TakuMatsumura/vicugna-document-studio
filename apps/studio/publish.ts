import { parse } from './document.ts'
import { sha256 } from '../../packages/editor/index.ts'
import { markup, paperStyle, type Layout, type Published } from '../../packages/export/index.ts'

export type CopyFormat = 'html' | 'docx'
export type ExportRecord = {
  filename: string
  format: CopyFormat
  layout: Layout
  writer: string
  excluded: string[]
  sourceSha256: string
  outputSha256: string
}

export async function hashCopy(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
}

// Capture the actual download bytes. Only the fingerprints and export settings survive.
export async function recordExport(
  filename: string, format: CopyFormat, layout: Layout, text: string, blob: Blob,
  excluded: ReadonlySet<string>,
): Promise<ExportRecord> {
  const [sourceSha256, outputSha256] = await Promise.all([
    sha256(text),
    blob.arrayBuffer().then(hashCopy),
  ])
  return {
    filename, format, layout, writer: 'Studio Export 1', excluded: [...excluded], sourceSha256, outputSha256,
  }
}

// Drop comments before parsing, including multiline comments embedded inside a value.
function publicBlocks(text: string) {
  let cursor = 0
  let inComment = false
  const visibleParts: string[] = []
  const invalid = () => Error('コメントの範囲を判別できません。原文を確認してください。')
  for (const token of text.matchAll(/<!--|-->/g)) {
    const opening = token[0] === '<!--'
    if (opening === inComment) throw invalid()
    if (opening) visibleParts.push(text.slice(cursor, token.index))
    inComment = opening
    cursor = token.index + token[0].length
  }
  if (inComment) throw invalid()
  visibleParts.push(text.slice(cursor))
  const visible = visibleParts.join('')
  if (visible.includes('<!--') || visible.includes('-->')) throw invalid()
  return parse(visible).blocks
}

export function publicColumns(text: string) {
  const columns = publicBlocks(text).flatMap((b) => b.kind === 'table' ? b.headers : [])
  return [...new Set(columns)]
}

export function publication(text: string, layout: Layout, excluded?: ReadonlySet<string>): Published {
  const result: Published = []
  for (const block of publicBlocks(text)) {
    if (block.kind === 'line') {
      if (excluded?.size && block.item.text.trimStart().startsWith('|'))
        throw Error('表の列を特定できない行があります。表の区切りを確認してください。')
      result.push({ text: block.item.text, level: block.item.level })
      continue
    }
    const keep = (_: unknown, i: number) => !excluded?.has(block.headers[i])
    const headers = block.headers.filter(keep)
    if (!headers.length) continue
    const rows = block.rows.map((row) => row.filter(keep).map((item) => item.text))
    if ((layout === 'list' || headers.length > 6) && rows.length) {
      for (const row of rows)
        row.forEach((value, i) =>
          result.push({ text: headers[i] + '　' + value, level: i === 0 ? 3 : undefined }),
        )
    } else result.push({ rows: [headers, ...rows] })
  }
  if (!result.length) throw Error('書き出せる本文がありません。')
  return result
}

// Ctrl+P must also print only the public fields, even from the source or comparison pane.
export function preparePrint(text: string, layout: Layout, excluded: ReadonlySet<string>) {
  const el = document.createElement('article')
  el.className = 'published'
  try {
    el.innerHTML = markup(publication(text, layout, excluded))
  } catch {
    el.textContent = '印刷できません。原文と出力する範囲を確認してください。'
  }
  const style = document.createElement('style')
  style.textContent = paperStyle
  el.append(style)
  document.body.append(el)
  return () => el.remove()
}
