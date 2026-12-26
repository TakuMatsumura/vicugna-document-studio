import { useEffect, useMemo, useRef, useState } from 'react'
import { FileSearch, ScanText } from 'lucide-react'
import { targets } from './targets.ts'
import { sha256 } from '../../packages/editor/index.ts'

type Identity = { requestId: string; engineVersion: string }
type Report = Identity & { lines: number[] }
type Cell = { kind: 'cell'; table: number; row: number; column: number }
type Row =
  | { id: string; status: 'unverified'; reason: string }
  | {
      id: string
      status: 'matches' | 'findings'
      reference: string
      actual: string
      line: number
      cell: Cell
    }
type Comparison = Identity & { sourceSha256: string; outputSha256: string; rows: Row[] }
type Go = (line: number, label?: string) => void
const positive = (n: number) => Number.isSafeInteger(n) && n > 0
const reasons: Record<string, string> = {
  'visual-content': '画像などを含むため、表示内容を確認できません。',
  'field-missing': 'ID と登録期限がある表を確認できません。',
  'multiple-candidates': '同じ欄の候補が複数あります。',
  'invalid-value': '日付を判別できません。',
  'merged-cell': '結合セルを含む表です。',
  'unreadable-page': '読み取れる文字がないページがあります。',
  'reader-timeout': '読み取りが時間内に完了しませんでした。',
}

function validateRows(rows: Row[], expected: ReturnType<typeof targets>) {
  if (!Array.isArray(rows) || !rows.length || rows.length !== expected.length) return false
  const byId = new Map(expected.map((item) => [item.id, item]))
  return rows.every((row) => {
    const source = byId.get(row.id)
    if (!source) return false
    byId.delete(row.id)
    if (row.status === 'unverified') return typeof row.reason === 'string'
    return (
      (row.status === 'matches' || row.status === 'findings') &&
      row.line === source.line &&
      row.reference === source.value &&
      typeof row.actual === 'string' &&
      row.cell.kind === 'cell' &&
      [row.cell.table, row.cell.row, row.cell.column].every(positive)
    )
  })
}

function Evidence({ row, go }: { row: Row; go: Go }) {
  if (row.status === 'unverified')
    return (
      <div className="proof-row">
        <strong>
          {row.id}　<span className="unchecked">未検証</span>
        </strong>
        <p>
          {Object.hasOwn(reasons, row.reason)
            ? reasons[row.reason]
            : 'この資料から該当欄を読み取れません。'}
        </p>
      </div>
    )
  const { table, row: number, column } = row.cell
  return (
    <div className="proof-row">
      <strong>
        {row.id}　<span className={row.status}>{row.status === 'findings' ? '差異あり' : '一致'}</span>
      </strong>
      <div>下書き　{row.reference}</div>
      <div>出力　　{row.actual}</div>
      <details>
        <summary>出力の根拠を表示</summary>
        <div>
          表 {table}・{number} 行目・{column} 列目
        </div>
        <div className="proof-cell">
          登録期限　<mark>{row.actual}</mark>
        </div>
      </details>
      <button className="sample-link" onClick={() => go(row.line - 1, '登録期限')}>
        原文の {row.line} 行目を確認
      </button>
    </div>
  )
}

export function Proof({ text, go }: { text: string; go: Go }) {
  const [report, setReport] = useState<Report>()
  const [comparison, setComparison] = useState<Comparison>()
  const [file, setFile] = useState<File>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const current = useRef<AbortController | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (comparison) results.current?.closest('dialog')?.scrollTo(0, 0)
  }, [comparison])
  const local = location.protocol === 'http:' && location.hostname === '127.0.0.1'
  const rows = useMemo(() => targets(text), [text])
  useEffect(() => () => current.current?.abort(), [])
  function reset() {
    setReport(undefined)
    setComparison(undefined)
    setError('')
  }
  async function run(output?: File) {
    if (busy || !local) return
    const requestId = crypto.randomUUID()
    const controller = new AbortController()
    current.current = controller
    reset()
    setBusy(true)
    const timer = setTimeout(() => controller.abort(), 15000)
    try {
      const headers: Record<string, string> = { 'X-Vicugna-Request': requestId }
      const draft = new TextEncoder().encode(text)
      let body: Blob | string = text
      let outputHash = ''
      if (output) {
        const format = output.name.split('.').at(-1)?.toLowerCase()
        if (
          !format ||
          !['docx', 'pdf'].includes(format) ||
          !output.size ||
          output.size > 8 * 1024 * 1024
        ) {
          setError('未検証です。8 MB 以下の Word（.docx）または PDF を選んでください。')
          return
        }
        headers['X-Vicugna-Format'] = format
        headers['X-Vicugna-Draft-Bytes'] = String(draft.length)
        const bytes = await output.arrayBuffer()
        body = new Blob([draft, bytes])
        outputHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) =>
          n.toString(16).padStart(2, '0'),
        ).join('')
      }
      const response = await fetch(output ? '/proof/fields' : '/proof', {
        method: 'POST',
        body,
        headers,
        redirect: 'error',
        signal: controller.signal,
      })
      if (!response.ok) throw Error()
      const result = await response.json()
      if (
        result.requestId !== requestId ||
        (output && (result.outputSha256 !== outputHash || result.sourceSha256 !== (await sha256(text))))
      ) {
        setError('未検証です。別の依頼または旧版の結果を破棄しました。もう一度検査してください。')
        return
      }
      if (typeof result.engineVersion !== 'string' || !result.engineVersion.trim()) throw Error()
      if (output) {
        if (!validateRows(result.rows, rows)) throw Error()
        setComparison(result)
      } else {
        if (!Array.isArray(result.lines) || !result.lines.every(positive)) throw Error()
        setReport(result)
      }
    } catch {
      setError(
        '未検証です。Proof を実行できないか、応答を確認できませんでした。インストールと対応版を確認してください。',
      )
    } finally {
      clearTimeout(timer)
      setBusy(false)
    }
  }
  if (!local)
    return (
      <p className="pending-input">
        未検証です。ローカルの Proof を使うには、Studio を npm start で起動し、127.0.0.1
        から開いてください。
      </p>
    )
  return (
    <>
      {!comparison && (
        <>
          {' '}
          <p>この端末の Proof で下書きの「【要記入】」を検査します。コメントを含む原文が対象です。</p>
          <button className="primary" disabled={busy} onClick={() => run()}>
            <ScanText />
            下書きを検査
          </button>
          {report && (
            <div role="status">
              <p>
                Proof {report.engineVersion}　
                {report.lines.length
                  ? '未記入 ' + report.lines.length + ' 件'
                  : '指定の未記入印はありません。'}
              </p>
              {Array.from(new Set(report.lines)).map((n) => (
                <button className="sample-link" key={n} onClick={() => go(n - 1)}>
                  原文の {n} 行目を確認
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <div className="proof-file">
        <h3>出力と登録期限を照合</h3>
        {rows.length ? (
          <>
            {!comparison && (
              <p>
                下書きの {rows.length} 行を ID で照合します。Word の一覧表に対応します。PDF
                などで表を特定できない場合は未検証です。
              </p>
            )}
            <div className="proof-picker">
              <button disabled={busy} onClick={() => picker.current?.click()}>
                ファイルを選択
              </button>
              <span>{file?.name || 'Word・PDF（8 MB 以下）'}</span>
              <input
                ref={picker}
                hidden
                type="file"
                accept=".docx,.pdf"
                disabled={busy}
                onChange={(e) => {
                  reset()
                  setFile(e.currentTarget.files?.[0])
                }}
              />
            </div>
            {!comparison && (
              <button className="primary" disabled={busy || !file} onClick={() => run(file)}>
                <FileSearch />
                選んだファイルを照合
              </button>
            )}
          </>
        ) : (
          <p>
            「ID」と「登録期限」がある表を用意してください。重複しない ID
            が必要です。最大128行まで照合できます。
          </p>
        )}
      </div>
      {busy && <p role="status">検査中…</p>}
      {error && <p role="alert">{error}</p>}
      {comparison && (
        <div className="proof-results" ref={results}>
          <p role="status">
            下書き {comparison.sourceSha256.slice(0, 12)}　出力 {comparison.outputSha256.slice(0, 12)}
            <br />
            {comparison.rows.filter((r) => r.status === 'findings').length} 件の差異・
            {comparison.rows.filter((r) => r.status === 'unverified').length} 件が未検証　（Proof{' '}
            {comparison.engineVersion}）
          </p>
          {comparison.rows.map((row) => (
            <Evidence row={row} key={row.id} go={go} />
          ))}
        </div>
      )}
    </>
  )
}
