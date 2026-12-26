import { useEffect, useMemo, useRef, useState } from 'react'
import { FileSearch, ScanText } from 'lucide-react'
import { targets } from './targets.ts'
import { hashCopy, type ExportRecord } from './publish.ts'
import { sha256 } from '../../packages/editor/index.ts'

type Identity = { requestId: string; engineVersion: string }
type Report = Identity & { lines: number[] }
type Position =
  | { kind: 'cell'; table: number; row: number; column: number }
  | { kind: 'paragraph'; number: number }
  | { kind: 'page'; number: number; line: number }
type Candidate = { value: string; location: Position }
type Row = { id: string; reference: string; line: number } & (
  | { status: 'unverified'; reason: string; candidates: Candidate[] }
  | { status: 'matches' | 'findings'; actual: string; cell: Position }
)
type Comparison = Identity & { sourceSha256: string; outputSha256: string; rows: Row[] }
type Go = (line: number, label?: string) => void
const positive = (n: number) => Number.isSafeInteger(n) && n > 0
const reasons: Record<string, string> = {
  'complex-docx': 'Word の変更履歴、フィールド、非表示の内容などを確認してください。',
  'complex-table': '表のセル内に複数の段落や別の表があり、値を特定できません。',
  'unsupported-style': 'Word の見出しや文字の書式を確認できません。',
  'invalid-docx': 'Word 文書の本文や構造を確認できません。',
  'active-content': 'マクロや外部参照などが含まれているため読み取れません。',
  'duplicate-archive-member': 'Word 文書に重複する内部ファイルがあります。',
  'archive-limit': 'Word 文書の展開後のサイズまたは内部ファイル数が上限を超えています。',
  'extraction-limit': '読み取った文書が大きすぎます。',
  'candidate-limit': '候補の数または文字数が上限を超えています。',
  'invalid-document': 'ファイルが壊れているか、選択した形式で読み取れません。',
  'restricted-pdf': '暗号化やレイヤーのある PDF は照合できません。',
  'page-limit': 'PDF は 1〜64 ページの範囲で照合してください。',
  'empty-page': '本文を確認できないページがあります。',
  'visual-content': '画像や注釈などを含むため、表示内容を確認できません。',
  'field-missing': 'この ID に対応する登録期限が見つかりません。',
  'irregular-table': '表の行と列の対応を特定できません。',
  'ambiguous-column': '見出しが重複しているか、ID を判別できません。',
  'unsupported-html': 'Studio が書き出した HTML の構造や書式を確認できません。',
  'layout-mismatch': '文書の配置から項目の対応を特定できません。',
  'unreliable-text': '表示された文字を正確に読み取れません。',
  'isolation-unavailable': 'Proof の隔離環境を起動できません。実行環境を確認してください。',
  'multiple-candidates': '同じ欄の候補が複数あります。',
  'invalid-value': '日付を判別できません。',
  'merged-cell': '結合セルを含む表です。',
  'unreadable-page': '読み取れる文字がないページがあります。',
  'reader-timeout': '読み取りが時間内に完了しませんでした。',
}

// Same calendar conventions as Proof. A malformed or contradictory result must not show 一致.
function calendarDate(text: string) {
  if (typeof text !== 'string') return
  const ascii = text.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
  const parts = /^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(ascii)
    ?? /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(ascii)
    ?? /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(ascii)
  if (!parts) return
  const [year, month, day] = parts.slice(1).map(Number)
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  if (!year || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    return
  return date.getTime()
}

function validateRows(rows: Row[], expected: ReturnType<typeof targets>, format: string) {
  if (!Array.isArray(rows) || !rows.length || rows.length !== expected.length) return false
  function validPosition(pos: Position) {
    if (format === 'pdf')
      return pos.kind === 'page' && !('endPage' in pos) &&
        positive(pos.number) && pos.number <= 64 && positive(pos.line)
    if (pos.kind === 'paragraph') return positive(pos.number)
    return pos.kind === 'cell' && [pos.table, pos.row, pos.column].every(positive)
  }
  const byId = new Map(expected.map((item) => [item.id, item]))
  return rows.every((row) => {
    const source = byId.get(row.id)
    if (!source || row.line !== source.line || row.reference !== source.value) return false
    byId.delete(row.id)
    if (row.status === 'unverified')
      return (
        typeof row.reason === 'string' &&
        Array.isArray(row.candidates) &&
        row.candidates.length <= 32 &&
        row.candidates.every((c) => typeof c.value === 'string' && validPosition(c.location))
      )
    const actual = calendarDate(row.actual)
    const reference = calendarDate(row.reference)
    return (
      (row.status === 'matches' || row.status === 'findings') &&
      actual !== undefined && reference !== undefined &&
      (actual === reference) === (row.status === 'matches') &&
      validPosition(row.cell)
    )
  })
}

function position(pos: Position) {
  if (pos.kind === 'paragraph') return `第 ${pos.number} 段落`
  if (pos.kind === 'page') return `${pos.number} ページ・${pos.line} 行目`
  return `表 ${pos.table}・${pos.row} 行目・${pos.column} 列目`
}

function Evidence({ row, go }: { row: Row; go: Go }) {
  const candidates = row.status === 'unverified'
    ? row.candidates
    : [{ value: row.actual, location: row.cell }]
  return (
    <div className="proof-row">
      <strong>
        {row.id}　{row.status === 'unverified'
          ? <span className="unchecked">未検証</span>
          : <span className={row.status}>{row.status === 'findings' ? '差異あり' : '一致'}</span>}
      </strong>
      <div>下書き　{row.reference}</div>
      {row.status === 'unverified' ? (
        <p>
          {Object.hasOwn(reasons, row.reason)
            ? reasons[row.reason]
            : 'この資料から該当欄を読み取れません。'}
        </p>
      ) : (
        <div>
          出力　　{row.actual}
          <span className="proof-position">{position(row.cell)}</span>
        </div>
      )}
      {candidates.length > 0 && (
        <details>
          <summary>{row.status === 'unverified' ? '出力の候補を表示' : '出力の根拠を表示'}</summary>
          {candidates.map((candidate, index) => (
            <div className="proof-cell" key={index}>
              <div>{position(candidate.location)}</div>
              登録期限　<mark>{candidate.value}</mark>
            </div>
          ))}
        </details>
      )}
      <button className="sample-link" onClick={() => go(row.line - 1, '登録期限')}>
        原文の {row.line} 行目を確認
      </button>
    </div>
  )
}

const filters = {
  all: 'すべて',
  findings: '差異',
  unverified: '未検証',
  matches: '一致',
}

function ComparedRows({ rows, go }: { rows: Row[]; go: Go }) {
  const [status, setStatus] = useState<keyof typeof filters>('all')
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const visible = rows.filter((row) =>
    (status === 'all' || row.status === status) && row.id.toLowerCase().includes(term),
  )
  return (
    <>
      {rows.length > 2 && (
        <div className="proof-find">
          <div role="group" aria-label="照合結果を絞り込む">
            {(Object.keys(filters) as (keyof typeof filters)[]).map((key) => {
              const count = key === 'all' ? rows.length : rows.filter((row) => row.status === key).length
              return (
                <button key={key} aria-pressed={status === key} disabled={!count} onClick={() => setStatus(key)}>
                  {filters[key]} {count}
                </button>
              )
            })}
          </div>
          <label>
            <input type="search" aria-label="行IDで検索" placeholder="行IDで検索" value={query}
              onChange={(e) => setQuery(e.currentTarget.value)} />
            <span aria-live="polite">{visible.length} 件を表示</span>
          </label>
        </div>
      )}
      {!visible.length && <p>条件に合う行がありません。行IDや絞り込み条件を確認してください。</p>}
      {visible.map((row) => <Evidence row={row} key={row.id} go={go} />)}
    </>
  )
}

function ExportVersion({ record, result }: { record: ExportRecord; result: Comparison }) {
  const same = record.outputSha256 === result.outputSha256
  return (
    <div className={same ? 'export-version' : 'export-version changed'}>
      <strong>{same ? '直前の書き出しと同じ内容です。' : '直前に書き出した同名ファイルと内容が異なります。'}</strong>
      {record.sourceSha256 !== result.sourceSha256 && <div>書き出し時と現在の下書きは異なります。</div>}
      <details>
        <summary>書き出し時の版を確認</summary>
        <div>{record.filename} ・ {record.writer}</div>
        <div>選択した様式　{record.layout === 'list' ? '行ごとに縦並び' : '一覧表'}</div>
        {record.excluded.length > 0 && <div>除外した列　{record.excluded.join('、')}</div>}
        <div>下書き SHA-256 <code>{record.sourceSha256}</code></div>
        <div>出力 SHA-256 <code>{record.outputSha256}</code></div>
      </details>
    </div>
  )
}

export function Proof({ text, go, lastExport }: {
  text: string
  go: Go
  lastExport?: Promise<ExportRecord | null>
}) {
  const [report, setReport] = useState<Report>()
  const [comparison, setComparison] = useState<Comparison>()
  const [exported, setExported] = useState<ExportRecord>()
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
  useEffect(() => {
    reset()
    setBusy(false)
    return () => {
      current.current?.abort()
      current.current = null
    }
  }, [text])
  function reset() {
    setReport(undefined)
    setComparison(undefined)
    setExported(undefined)
    setError('')
  }
  async function run(output?: File) {
    if (busy || !local) return
    const requestId = crypto.randomUUID()
    const controller = new AbortController()
    current.current = controller
    reset()
    setBusy(true)
    const timer = setTimeout(() => controller.abort(), output ? 26000 : 15000)
    try {
      const headers: Record<string, string> = { 'X-Vicugna-Request': requestId }
      const draft = new TextEncoder().encode(text)
      let body: Blob | string = text
      let outputHash = ''
      if (output) {
        const format = output.name.split('.').at(-1)?.toLowerCase()
        if (
          !format ||
          !['html', 'docx', 'pdf'].includes(format) ||
          !output.size ||
          output.size > 8 * 1024 * 1024
        ) {
          setError('未検証です。8 MiB 以下の HTML・Word（.docx）・PDF のいずれかを選んでください。')
          return
        }
        headers['X-Vicugna-Format'] = format
        headers['X-Vicugna-Draft-Bytes'] = String(draft.length)
        const bytes = await output.arrayBuffer()
        body = new Blob([draft, bytes])
        outputHash = await hashCopy(bytes)
      }
      const response = await fetch(output ? '/proof/fields' : '/proof', {
        method: 'POST',
        body,
        headers,
        redirect: 'error',
        signal: controller.signal,
      })
      if (response.status === 429) {
        setError('未検証です。別の検査が進行中です。少し待ってからもう一度検査してください。')
        return
      }
      if (!response.ok) throw Error()
      const result = await response.json()
      if (current.current !== controller) return
      if (
        result.requestId !== requestId ||
        (output && (result.outputSha256 !== outputHash || result.sourceSha256 !== (await sha256(text))))
      ) {
        setError('未検証です。別の依頼または旧版の結果を破棄しました。もう一度検査してください。')
        return
      }
      if (typeof result.engineVersion !== 'string' || !result.engineVersion.trim()) throw Error()
      if (output) {
        if (!validateRows(result.rows, rows, headers['X-Vicugna-Format'])) throw Error()
        const last = await lastExport
        if (controller.signal.aborted) throw Error()
        if (
          last && last.format === headers['X-Vicugna-Format'] &&
          (last.filename === output.name || last.outputSha256 === outputHash)
        ) setExported(last)
        setComparison(result)
      } else {
        const expected: number[] = []
        text.split(/\r\n|\r|\n/).forEach((line, index) => {
          for (const _ of line.matchAll(/【要記入】/g)) expected.push(index + 1)
        })
        if (controller.signal.aborted || !Array.isArray(result.lines) ||
            result.lines.length !== expected.length ||
            result.lines.some((line: unknown, i: number) => line !== expected[i])) throw Error()
        setReport(result)
      }
    } catch {
      if (current.current === controller) setError(controller.signal.aborted
        ? '未検証です。Proof の応答が時間内に届きませんでした。'
        : '未検証です。Proof を実行できないか、応答を確認できませんでした。インストールと対応版を確認してください。')
    } finally {
      clearTimeout(timer)
      if (current.current === controller) setBusy(false)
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
                下書きの {rows.length} 行を ID で照合します。Studio の一覧表・行ごとの縦並びが対象です。
                Word で再保存した文書や改ページを含む PDF は、行と値の対応を確認できる範囲で照合します。
              </p>
            )}
            <div className="proof-picker">
              <button disabled={busy} onClick={() => picker.current?.click()}>
                ファイルを選択
              </button>
              <span>{file?.name || 'HTML・Word・PDF（8 MiB 以下）'}</span>
              <input
                ref={picker}
                hidden
                type="file"
                accept=".html,.docx,.pdf"
                disabled={busy}
                onChange={(e) => {
                  reset()
                  setFile(e.currentTarget.files?.[0])
                  // 再保存した同じパスを選び直したときにも change を受け取る。
                  e.currentTarget.value = ''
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
          {exported && <ExportVersion record={exported} result={comparison} />}
          <ComparedRows key={comparison.requestId} rows={comparison.rows} go={go} />
        </div>
      )}
    </>
  )
}
