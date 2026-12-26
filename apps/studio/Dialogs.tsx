import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { FileType2, FileText, FileCode2, Printer, Download, X } from 'lucide-react'
import type { LocalDocument } from './document.ts'
import { html, word, type Layout } from '../../packages/export/index.ts'
import { publication, publicColumns, recordExport, type ExportRecord } from './publish.ts'

export function Dialog({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <section>
        <div className="dialog-title">
          <h2 id="dialog-title">{title}</h2>
          <button className="icon" aria-label="閉じる" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  )
}
export function Output({
  file,
  excluded,
  setExcluded,
  changes,
  entering,
  done,
  remember,
  print,
}: {
  file: LocalDocument
  excluded: ReadonlySet<string>
  setExcluded: (columns: ReadonlySet<string>) => void
  changes: number
  entering: number
  done: (message: string) => void
  remember: (record: Promise<ExportRecord | null>) => void
  print: (layout: Layout) => void
}) {
  const [layout, setLayout] = useState<Layout>('table')
  const [error, setError] = useState('')
  const [format, setFormat] = useState('md')
  const columns = useMemo(() => {
    try {
      return publicColumns(file.text)
    } catch {
      // Publication will report the error. Keep the Markdown recovery copy available.
      return []
    }
  }, [file.text])
  const hasTable = columns.length > 0
  const filename =
    file.name.replace(/\.(md|txt|markdown)$/i, '') +
    (format === 'md' ? '-下書き' : hasTable ? (layout === 'table' ? '-一覧' : '-行別') : '') +
    '.' +
    format
  function output() {
    try {
      const blocks = format === 'md' ? [] : publication(file.text, layout, excluded)
      if (format === 'pdf') return print(layout)
      const blob =
        format === 'docx'
          ? word(blocks)
          : format === 'md'
            ? new Blob([file.text], { type: 'text/markdown;charset=utf-8' })
            : new Blob([html(blocks)], { type: 'text/html;charset=utf-8' })
      const link = document.createElement('a')
      link.download = filename
      link.href = URL.createObjectURL(blob)
      document.body.append(link)
      link.click()
      link.remove()
      if (format === 'html' || format === 'docx') {
        remember(recordExport(filename, format, layout, file.text, blob, excluded).catch(() => null))
      }
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      done('ダウンロードを開始しました。保存先をご確認ください。')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '書き出せません。再度お試しください。')
    }
  }
  return (
    <>
      <p>下書きの変更 {changes} 件を含みます。未反映の提案は含みません。</p>
      {entering > 0 && (
        <p className="pending-input" role="status">
          入力中の {entering} 件は含まれません。必要な値は先に下書きに反映してください。
        </p>
      )}
      <div className="formats">
        {[
          { key: 'md', label: 'Markdown', icon: FileText },
          { key: 'html', label: 'HTML', icon: FileCode2 },
          { key: 'docx', label: 'Word', icon: FileType2 },
          { key: 'pdf', label: '印刷・PDF', icon: Printer },
        ].map((fmt) => (
          <button
            key={fmt.key}
            aria-pressed={format === fmt.key}
            onClick={() => {
              setError('')
              setFormat(fmt.key)
            }}
          >
            <fmt.icon />
            {fmt.label}
          </button>
        ))}
      </div>
      {hasTable && format !== 'md' && (
        <fieldset className="layout">
          <legend>表のレイアウト</legend>
          <label>
            <input type="radio" checked={layout === 'table'} onChange={() => setLayout('table')} />
            一覧表
          </label>
          <label>
            <input type="radio" checked={layout === 'list'} onChange={() => setLayout('list')} />
            行ごとに縦並び
          </label>
        </fieldset>
      )}
      {hasTable && format !== 'md' && (
        <fieldset className="layout export-columns">
          <legend>出力する列（すべての表に適用）</legend>
          {columns.map((column) => (
            <label key={column}>
              <input
                type="checkbox"
                checked={!excluded.has(column)}
                onChange={(event) => {
                  const next = new Set(excluded)
                  if (event.target.checked) next.delete(column)
                  else next.add(column)
                  setExcluded(next)
                  setError('')
                }}
              />
              {column}
            </label>
          ))}
          {excluded.size > 0 && (
            <p>選択した列のない表は省きます。本文は残ります。この原稿の印刷にも適用されます。</p>
          )}
          {(excluded.has('ID') || excluded.has('登録期限')) && (
            <p className="pending-input">Proof で照合するには ID と登録期限の両方を含めてください。</p>
          )}
        </fieldset>
      )}
      <p>
        {format === 'md'
          ? 'すべての列と原文のコメントを含む編集用のコピーです。'
          : format !== 'pdf'
            ? '本文と表を出力します。HTMLコメントは除外し、7列以上の表は縦並びにします。'
            : 'ブラウザーの印刷画面でPDF保存を選べます。'}
      </p>
      {format !== 'pdf' && <div className="filename">{filename}</div>}
      {error && <p role="alert">{error}</p>}
      <button className="primary" onClick={output}>
        {format === 'pdf' ? (
          <>
            <Printer />
            印刷画面を開く
          </>
        ) : (
          <>
            <Download />
            コピーをダウンロード
          </>
        )}
      </button>
    </>
  )
}
export function Help() {
  return (
    <>
      <p>
        表のセルや本文を選ぶと、編集できる項目を確認できます。変更提案は個別に判断し、必要なものだけ下書きに反映します。
      </p>
      <p>
        下書きはこの画面で保持されます。閉じる前に「書き出し」からコピーを保存してください。元のファイルの更新は「原稿を開く」から「外部更新と比較」で確認できます。
      </p>
      <dl className="keys">
        {['原稿を開く', '元に戻す', 'やり直す', '書き出し', '画面を閉じる'].map((s, i) => (
          <div key={s}>
            <dt>{s}</dt>
            <dd>
              <kbd>{['Ctrl + O', 'Ctrl + Z', 'Ctrl + Shift + Z', 'Ctrl + S', 'Esc'][i]}</kbd>
            </dd>
          </div>
        ))}
      </dl>
      <p>Macでは Ctrl の代わりに ⌘ を使用できます。</p>
    </>
  )
}
