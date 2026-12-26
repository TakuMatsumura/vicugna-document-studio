import { ArrowRight, PencilLine, Sparkles, LockKeyhole, Check, FileCheck2 } from 'lucide-react'
import type { Item, parse } from './document.ts'
import art from './landscape.svg'

type PaperProps = {
  doc: ReturnType<typeof parse>
  originals: Map<string, Item>
  selected?: Item
  sourceLine?: number
  demo: boolean
  mode: 'preview' | 'source' | 'diff'
  pending: Set<string>
  select: (item: Item) => void
}

export function Paper({
  doc,
  originals,
  selected,
  sourceLine,
  demo,
  mode,
  pending,
  select,
}: PaperProps) {
  const active = (field: Item) => selected?.fieldId === field.fieldId
  const changed = (field: Item) => field.text !== originals.get(field.fieldId)?.text
  const fields = doc.fields.filter(changed)
  if (mode === 'diff')
    return (
      <article className="paper diff">
        <h2>原稿と下書きの差分</h2>
        {!fields.length && (
          <div className="empty">
            <FileCheck2 size={36} />
            <h3>変更はありません</h3>
            <p>下書きに反映した変更がここに表示されます。</p>
          </div>
        )}
        {fields.map((item) => (
          <button
            key={item.fieldId}
            onClick={() => select(item)}
            className={active(item) ? 'current' : ''}
          >
            <strong>
              {item.row && item.row + ' ・ '}
              {item.label}（{item.line + 1}行目）
            </strong>
            <span className="pair">
              <span>
                <small>原稿</small>
                {originals.get(item.fieldId)?.text}
              </span>
              <ArrowRight size={17} />
              <span>
                <small>下書き</small>
                {item.text}
              </span>
            </span>
          </button>
        ))}
      </article>
    )
  if (mode === 'source') {
    const perLine = new Map<number, Item[]>()
    for (const item of doc.fields) {
      const row = perLine.get(item.line) || []
      row.push(item)
      perLine.set(item.line, row)
    }
    return (
      <article className="paper source" aria-label="下書きの原文">
        {doc.lines.map((line, i) => {
          const cells = perLine.get(i) || []
          const current = (selected?.line ?? sourceLine) === i
          return (
            <div key={i} id={'line-' + i} className={current ? 'current' : ''}>
              <span aria-hidden="true">{i + 1}</span>
              {cells.length ? (
                <button
                  onClick={() => select(cells.find(active) || cells.find((c) => c.editable) || cells[0])}
                >
                  {line}
                </button>
              ) : (
                <code>{line}</code>
              )}
            </div>
          )
        })}
      </article>
    )
  }
  return (
    <article className="paper document" aria-label="下書きのプレビュー">
      {doc.blocks.map((block, index) => {
        if (block.kind === 'line') {
          const item = block.item
          const content = (
            <button
              className={'text-item' + (active(item) ? ' selected' : '')}
              onClick={() => select(item)}
              aria-pressed={active(item)}
            >
              {item.text}
            </button>
          )
          if (index === 0 && item.level === 1) {
            const illustrated = demo && Array.from(item.text).length <= 10
            return (
              <header
                id={'line-' + item.line}
                key={item.line}
                className={illustrated ? 'cover' : 'plain-title'}
              >
                {illustrated && (
                  <div className="art" aria-hidden="true" dangerouslySetInnerHTML={{ __html: art }} />
                )}
                {demo && <span>2027年度</span>}
                <h1>{content}</h1>
              </header>
            )
          }
          return (
            <div key={item.line} id={'line-' + item.line} className="block">
              {item.level ? <h2>{content}</h2> : <p>{content}</p>}
            </div>
          )
        }
        const shorts = demo && block.headers.length === 4
        return (
          <div className="block grid-wrap" key={block.line} tabIndex={0} role="region" aria-label="表">
            <table className={block.headers.length <= 4 ? 'schedule' : ''}>
              <thead>
                <tr>
                  {block.headers.map((label, i) => (
                    <th scope="col" key={i}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row) => (
                  <tr key={row[0].line} id={'line-' + row[0].line}>
                    {row.map((item) => {
                      const proposed = pending.has(item.fieldId)
                      return (
                        <td
                          key={item.fieldId}
                          data-label={item.label}
                          className={active(item) ? 'chosen' : ''}
                        >
                          <button
                            onClick={() => select(item)}
                            aria-pressed={active(item)}
                            data-field={item.fieldId}
                            aria-label={
                              item.row +
                              ' ' +
                              item.label +
                              ' ' +
                              item.text +
                              (proposed ? ' 提案あり' : changed(item) ? ' 変更あり' : '')
                            }
                          >
                            <span>{item.text}</span>
                            {proposed ? (
                              <Sparkles size={15} className="proposed" />
                            ) : changed(item) ? (
                              <Check size={15} />
                            ) : item.editable ? (
                              <PencilLine size={14} />
                            ) : shorts && item.label === '登録期限' ? (
                              <LockKeyhole size={14} />
                            ) : null}
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      })}
      {!doc.blocks.length && <div className="empty">表示できる本文がありません。</div>}
    </article>
  )
}
