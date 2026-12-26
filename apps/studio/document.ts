import { byteLength, createIntent, replaceField, sha256 } from '../../packages/editor/index.ts'
import type { DocumentView, Field } from '../../packages/editor/index.ts'

export type LocalDocument = { text: string; name: string; demo: boolean }
export type Item = Field & { line: number; section: number; row?: string; level?: number }
export type Table = { kind: 'table'; line: number; headers: string[]; rows: Item[][] }
export type Block = Table | { kind: 'line'; item: Item }
const split = (line: string) =>
  line
    .trim()
    .slice(1, -1)
    .split('|')
    .map((s) => s.trim())
const tableLine = (line: string) => /^\s*\|.*\|\s*$/.test(line) && !line.includes('\\|')
const special = /^(?:\s{4}|\s*([<>#|]|[-*+] |\d+\. |~~~|`{3}))/
export const linesOf = (text: string) => text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)

// A narrow, literal Markdown subset. A source line is stable across single-field edits.
export function parse(text: string, demo = false) {
  const lines = linesOf(text)
  const endings = text.match(/\r\n|\r|\n/g) || []
  let offset = text.startsWith('\uFEFF') ? 3 : 0
  const offsets = lines.map((line, i) => {
    const start = offset
    offset += byteLength(line) + (endings[i]?.length || 0)
    return start
  })
  const blocks: Block[] = [],
    fields: Item[] = [],
    headings: Item[] = []
  // Never expose mixed comment lines or code examples as editable fields.
  const protectedLines = new Set<number>()
  let comment = false
  let fence = ''
  for (const [i, line] of lines.entries()) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence || (marker && !comment)) {
      protectedLines.add(i)
      if (!fence) fence = marker!
      else if (marker?.startsWith(fence)) fence = ''
      continue
    }
    if (comment) protectedLines.add(i)
    for (const token of line.matchAll(/<!--|-->/g)) {
      protectedLines.add(i)
      comment = token[0] === '<!--'
    }
  }
  let section = 0
  const add = (
    line: number,
    start: number,
    value: string,
    label: string,
    editable: boolean,
    column = 0,
    row?: string,
    level?: number,
  ) => {
    const startByte = offsets[line] + byteLength(lines[line].slice(0, start))
    const item = {
      fieldId: line + '-' + column,
      text: value,
      label,
      editable: editable && !protectedLines.has(line),
      startByte,
      endByte: startByte + byteLength(value),
      line,
      section,
      row,
      level,
    }
    fields.push(item)
    return item
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim()) continue
    if (/^\s*<!--/.test(line)) {
      while (i < lines.length && !lines[i].includes('-->')) i++
      continue
    }
    if (tableLine(line) && tableLine(lines[i + 1] || '')) {
      const headers = split(line)
      const bars = split(lines[i + 1])
      if (
        headers.every(Boolean) &&
        bars.length === headers.length &&
        bars.every((s) => /^:?-{3,}:?$/.test(s))
      ) {
        const rows: Item[][] = []
        const top = i
        i++
        while (tableLine(lines[i + 1] || '')) {
          const rowLine = lines[i + 1],
            values = split(rowLine)
          if (values.length !== headers.length) break
          i++
          let from = rowLine.indexOf('|') + 1
          rows.push(
            values.map((v, col) => {
              const start = rowLine.indexOf(v, from)
              from = rowLine.indexOf('|', from) + 1
              const allowed = demo
                ? headers[col] === '登録期限' && ['EVT-07', 'EVT-08'].includes(values[0])
                : !/^(?:.*ID|識別子)$/i.test(headers[col])
              return add(i, start, v, headers[col], allowed && !!v, col, values[0])
            }),
          )
        }
        blocks.push({ kind: 'table', line: top, headers, rows })
        continue
      }
    }
    const heading = /^(#{1,6})[ \t]+(.+)$/.exec(line)
    const level = heading?.[1].length
    if (heading) section = i
    const value = heading ? heading[2].trim() : line.trim()
    const label = level ? (level === 1 ? 'タイトル' : '見出し') : '本文'
    const item = add(
      i,
      line.indexOf(value, level || 0),
      value,
      label,
      !!value && (!!level || !special.test(line)),
      0,
      undefined,
      level,
    )
    if (level) headings.push(item)
    blocks.push({ kind: 'line', item })
  }
  return { blocks, fields, headings, lines }
}

export function problem(item: Item, value: string) {
  if (!item.editable) return 'この項目は読み取り専用です。'
  if (/[\u2028\u2029]/.test(value)) return '改行を含めず、1行で入力してください。'
  if (!value.trim()) return '値を入力してください。'
  if (value.trim() !== value) return '先頭と末尾の空白を削除してください。'
  if (/[\r\n\0]/.test(value)) return '改行を含めず、1行で入力してください。'
  if (item.row !== undefined && /[|\\]/.test(value))
    return '表を保護するため、縦線やバックスラッシュは使えません。'
  if (
    value.includes('-->') ||
    value.includes('<!--') ||
    (!item.level && item.row === undefined && special.test(value))
  )
    return '文書の構造が変わります。本文だけを入力してください。'
  if (item.label === '登録期限' && /^\d{4}年\d{1,2}月\d{1,2}日$/.test(item.text)) {
    const m = /^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(value)
    if (!m) return '「2027年4月12日」の形式で入力してください。'
    const [y, month, day] = m.slice(1).map(Number)
    const date = new Date(y, month - 1, day)
    if (date.getFullYear() !== y || date.getMonth() !== month - 1 || date.getDate() !== day)
      return '実在する日付を入力してください。'
  }
  return ''
}
export async function edit(doc: LocalDocument, id: string, value: string) {
  const { fields } = parse(doc.text, doc.demo)
  const selected = fields.find((f) => f.fieldId === id)
  if (!selected) throw Error('対象の項目が見つかりません。')
  const reason = problem(selected, value)
  if (reason) throw Error(reason)
  const hash = await sha256(doc.text)
  const view: DocumentView = {
    documentId: doc.name,
    viewId: hash,
    sourceSha256: hash,
    contractVersion: '1.0.0',
    fields: fields.map(({ fieldId, label, text, startByte, endByte, editable }) => ({
      fieldId,
      label,
      text,
      startByte,
      endByte,
      editable,
    })),
  }
  const intent = await createIntent(view, id, value)
  if (!intent) return doc.text
  const updated = await replaceField(doc.text, view, intent)
  if (byteLength(updated) > 1024 * 1024)
    throw Error('変更後のファイルが1 MBを超えます。文字数を減らしてください。')
  const next = parse(updated, doc.demo).fields
  if (
    next.length !== fields.length ||
    next.some(
      (f, i) =>
        f.fieldId !== fields[i].fieldId ||
        f.level !== fields[i].level ||
        f.label !== fields[i].label ||
        f.text !== (f.fieldId === id ? value : fields[i].text),
    )
  )
    throw Error('この変更で編集範囲が変わります。元の下書きを維持しました。')
  return updated
}
