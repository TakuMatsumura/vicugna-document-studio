import { parse } from './document.ts'
import { markup, paperStyle, type Layout, type Published } from '../../packages/export/index.ts'

// Drop comments before parsing, including multiline comments embedded inside a value.
export function publication(text: string, layout: Layout): Published {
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
  const { blocks } = parse(visible)
  const result: Published = []
  for (const block of blocks) {
    if (block.kind === 'line') {
      result.push({ text: block.item.text, level: block.item.level })
    } else if ((layout === 'list' || block.headers.length > 6) && block.rows.length) {
      for (const row of block.rows) {
        row.forEach((item, i) =>
          result.push({ text: item.label + '　' + item.text, level: i === 0 ? 3 : undefined }),
        )
      }
    } else {
      result.push({ rows: [block.headers, ...block.rows.map((r) => r.map((f) => f.text))] })
    }
  }
  if (!result.length) throw Error('書き出せる本文がありません。')
  return result
}

// Ctrl+P must also print only the public fields, even from the source or comparison pane.
export function preparePrint(text: string, layout: Layout) {
  const el = document.createElement('article')
  el.className = 'published'
  try {
    el.innerHTML = markup(publication(text, layout))
  } catch {
    el.textContent = '印刷できません。原文とコメントの範囲を確認してください。'
  }
  const style = document.createElement('style')
  style.textContent = paperStyle
  el.append(style)
  document.body.append(el)
  return () => el.remove()
}
