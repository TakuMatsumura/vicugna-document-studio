import { useMemo } from 'react'
import { parse, type LocalDocument } from './document.ts'

type Change = { label: string; values: string[] }

// Only pair fields when the structure and identity agree. With ambiguous edits show whole sources.
export function compare(original: string, draft: string, incoming: string): Change[] | null {
  const sources = [original, draft, incoming]
  const [a, b, c] = sources.map((text) => parse(text))
  if (a.lines.length !== c.lines.length || a.fields.length !== c.fields.length) return null
  // Any change outside the displayed values (including comments and line endings)
  // requires a source comparison, even if the draft also has visible changes.
  const originalBytes = new TextEncoder().encode(original)
  const incomingBytes = new TextEncoder().encode(incoming)
  let oldOffset = 0,
    newOffset = 0
  function unchangedUntil(oldEnd: number, newEnd: number) {
    if (oldEnd - oldOffset !== newEnd - newOffset) return false
    while (oldOffset < oldEnd)
      if (originalBytes[oldOffset++] !== incomingBytes[newOffset++]) return false
    return true
  }
  const changes: Change[] = []
  for (const [i, field] of a.fields.entries()) {
    const next = c.fields[i]
    if (
      field.fieldId !== next.fieldId ||
      field.row !== next.row ||
      field.label !== next.label ||
      field.level !== next.level
    )
      return null
    if (!unchangedUntil(field.startByte, next.startByte)) return null
    oldOffset = field.endByte
    newOffset = next.endByte
    const values = [field.text, b.fields[i].text, next.text]
    if (new Set(values).size > 1)
      changes.push({
        label:
          [field.row, field.label].filter(Boolean).join(' ・ ') + '（' + (field.line + 1) + '行目）',
        values,
      })
  }
  return unchangedUntil(originalBytes.length, incomingBytes.length) ? changes : null
}

export function Compare({
  file,
  draft,
  incoming,
  back,
  reload,
}: {
  file: LocalDocument
  draft: string
  incoming: LocalDocument
  back: () => void
  reload: () => void
}) {
  const changes = useMemo(() => compare(file.text, draft, incoming.text), [file, draft, incoming])
  const [a, b, c] = [file.text, draft, incoming.text]
  const rows = changes?.length ? changes : [{ label: '原文', values: [a, b, c] }]
  return (
    <>
      <p>外部版　{incoming.name}</p>
      {a === c ? (
        <p>読み込み時の原稿と同じです。</p>
      ) : (
        <>
          <p className="pending-input">
            外部のファイルは元の原稿と異なります。原稿の上書きや自動統合は行いません。
          </p>
          {!changes?.length && <p>項目だけでは比較できないため、原文を表示しています。</p>}
          <div className="revisions">
            {rows.map((row, i) => (
              <div key={i}>
                <strong>{row.label}</strong>
                {row.values.map((value, j) => (
                  <div key={j}>
                    <small>{['元の原稿', '自分の下書き', '外部更新'][j]}</small>
                    <span>{value}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
      <button className="primary" onClick={back}>
        現在の下書きに戻る
      </button>
      {a !== c && (
        <button className="sample-link" onClick={reload}>
          外部版を新しい原稿として開く
        </button>
      )}
    </>
  )
}
