import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  FileText,
  ChevronDown,
  FolderOpen,
  Undo2,
  Redo2,
  Download,
  BookOpen,
  CodeXml,
  Columns2,
  FileDiff,
  ScanText,
  Minus,
  Plus,
  PanelLeft,
  PanelRight,
  CheckCircle2,
  Sparkles,
  List,
  CircleHelp,
  Menu,
  ChevronRight,
  PanelLeftClose,
  FilePenLine,
  CircleAlert,
} from 'lucide-react'
import { sample, suggestions } from './sample.ts'
import { parse, type Item, type LocalDocument } from './document.ts'
import { Inspector } from './Inspector.tsx'
import { changeDraft, workshopProposals, type Action, type Snapshot } from './review.ts'
import { preparePrint, type ExportRecord } from './publish.ts'
import type { Layout } from '../../packages/export/index.ts'
import { Proof } from './Proof.tsx'
import { Compare } from './Compare.tsx'
import { Paper } from './Paper.tsx'
import { Dialog, Output, Help } from './Dialogs.tsx'

type Mode = 'preview' | 'source' | 'diff'
type History = { past: Snapshot[]; present: Snapshot; future: Snapshot[] }
const fresh = (text: string): History => ({ past: [], present: { text, decisions: [] }, future: [] })
const views = [
  { key: 'preview', label: 'プレビュー', icon: BookOpen },
  { key: 'source', label: '原文', icon: CodeXml },
  { key: 'diff', label: '差分', icon: Columns2 },
] as const

function Brand() {
  return (
    <div className="brand" role="img" aria-label="Vicugna Document Studio">
      <svg width="37" height="36" viewBox="0 0 41 42" fill="none" aria-hidden="true">
        <path d="M2 7 14 10l7 14-6 12z" fill="#70ac96" />
        <path d="M2 7l15 13 4 4-6 12z" fill="#30816c" />
        <path d="M14 36 24 12l-1-10 5 6 4-7 .8 9 6.2 6-2.8 4-6.5-1.8L22 36l-4.2 3z" fill="#09594b" />
        <path d="M31 13.4a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 1 1 2.4 0" fill="white" />
      </svg>
      <strong>Vicugna</strong>
      <span>Document Studio</span>
    </div>
  )
}

function Studio() {
  const [file, setFile] = useState<LocalDocument>(sample)
  const [revision, setRevision] = useState(0)
  const [lastExport, setLastExport] = useState<Promise<ExportRecord | null>>()
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(() => new Set())
  const [history, setHistory] = useState(() => fresh(file.text))
  const { present, past, future } = history
  const doc = useMemo(() => parse(present.text, file.demo), [present.text, file.demo])
  const originals = useMemo(
    () => new Map(parse(file.text, file.demo).fields.map((i) => [i.fieldId, i])),
    [file],
  )
  const choices = file.demo ? workshopProposals(suggestions, doc.fields, present.decisions) : []
  const pending = new Set(
    choices
      .filter((p) => ['pending', 'held', 'retry'].includes(p.review.status))
      .map((p) => p.item.fieldId),
  )
  const changes = doc.fields.filter((item) => item.text !== originals.get(item.fieldId)?.text).length
  const [id, setId] = useState<string | undefined>(choices[0]?.item.fieldId)
  const [sourceLine, setSourceLine] = useState<number>()
  const selected = doc.fields.find((f) => f.fieldId === id)
  const proposal = choices.find((c) => c.item.fieldId === id)
  const [section, setSection] = useState<number | undefined>(choices[0]?.item.section)
  const [mode, setMode] = useState<Mode>('preview')
  const [left, setLeft] = useState(!matchMedia('(max-width: 1120px)').matches)
  const [right, setRight] = useState(!matchMedia('(max-width: 850px)').matches)
  const [zoom, setZoom] = useState(100)
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const entering = Object.keys(inputs).length
  function setInput(field: string, value?: string) {
    setInputs((previous) => {
      const updated = { ...previous }
      if (value === undefined) delete updated[field]
      else updated[field] = value
      return updated
    })
  }
  const [busy, setBusy] = useState(false)
  const [modal, setModal] = useState<
    'help' | 'output' | 'open' | 'row' | 'compare' | 'proof' | 'replace' | null
  >(null)
  const [notice, setNotice] = useState('')
  const [readError, setReadError] = useState('')
  const [incoming, setIncoming] = useState<LocalDocument>()
  const comparing = useRef(false)
  function pick(compare = false) {
    comparing.current = compare
    picker.current?.click()
  }
  const picker = useRef<HTMLInputElement>(null)
  const page = useRef<HTMLDivElement>(null)
  const lastTrigger = useRef<HTMLElement | null>(null)
  const side = useRef<HTMLElement>(null)
  const nav = useRef<HTMLElement>(null)
  const narrow = () => matchMedia('(max-width: 1120px)').matches
  const mobile = () => matchMedia('(max-width: 850px)').matches

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4200)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    function resize() {
      setLeft(!narrow())
      setRight(!mobile())
    }
    const media = [matchMedia('(max-width: 1120px)'), matchMedia('(max-width: 850px)')]
    media.forEach((q) => q.addEventListener('change', resize))
    return () => media.forEach((q) => q.removeEventListener('change', resize))
  }, [])
  const dirty = entering > 0 || changes > 0 || present.decisions.length > 0
  useEffect(() => {
    function protect(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    if (dirty) window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [dirty])
  function closeDrawers() {
    if (!narrow()) return
    if (narrow()) setLeft(false)
    if (mobile()) setRight(false)
    requestAnimationFrame(() => lastTrigger.current?.focus())
  }
  function showLeft() {
    if (mobile()) setRight(false)
    if (left && narrow()) {
      closeDrawers()
      return
    }
    setLeft(!left)
    if (narrow() && !left) {
      lastTrigger.current = document.activeElement as HTMLElement
      requestAnimationFrame(() => nav.current?.querySelector('button')?.focus())
    }
  }
  function showRight(show: boolean) {
    if (narrow()) setLeft(false)
    setRight(show)
    if (mobile() && show) {
      if (!right) lastTrigger.current = document.activeElement as HTMLElement
      requestAnimationFrame(() =>
        side.current?.querySelector<HTMLButtonElement>('.close-panel')?.focus(),
      )
    }
  }
  function jump(line?: number) {
    requestAnimationFrame(() => {
      if (line === undefined) return
      document.getElementById('line-' + line)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      page.current?.querySelector('.chosen')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
  }
  function select(item: Item, fromNav = false) {
    setSourceLine(undefined)
    setId(item.fieldId)
    setSection(item.section)
    setModal(null)
    if (fromNav && mode === 'diff') setMode('preview')
    showRight(true)
    jump(item.line)
  }
  function goToHeading(item: Item) {
    setSection(item.line)
    if (narrow()) closeDrawers()
    if (mode === 'diff') setMode('preview')
    requestAnimationFrame(() =>
      document.getElementById('line-' + item.line)?.scrollIntoView({ block: 'start' }),
    )
  }
  function openDialog() {
    if (busy) return
    setReadError('')
    comparing.current = false
    setModal('open')
  }
  function load(next: LocalDocument) {
    if (dirty && modal !== 'replace') {
      setIncoming(next)
      setModal('replace')
      return
    }
    setInputs({})
    if (narrow()) setLeft(false)
    setRevision((n) => n + 1)
    setLastExport(undefined)
    setExcluded(new Set())
    setFile(next)
    setHistory(fresh(next.text))
    const parsed = parse(next.text, next.demo)
    const first = next.demo
      ? parsed.fields.find((i) => i.row === suggestions[0].row && i.label === '登録期限')
      : parsed.fields.find((i) => i.editable)
    setSourceLine(undefined)
    setId(first?.fieldId)
    setSection(first?.section)
    setMode(parsed.blocks.length ? 'preview' : 'source')
    setZoom(100)
    setModal(null)
    setRight(!mobile() && !!first)
    setIncoming(undefined)
    setNotice('')
    page.current?.scrollTo(0, 0)
  }
  async function read(input: File) {
    setBusy(true)
    try {
      if (input.size > 1024 * 1024) throw Error('1 MB 以下のファイルを選んでください。')
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
        await input.arrayBuffer(),
      )
      if (!text.trim() || text.includes('\0'))
        throw Error('本文のあるテキストファイルを選んでください。')
      const next = { text, name: input.name, demo: false }
      if (comparing.current) {
        setIncoming(next)
        setModal('compare')
      } else load(next)
    } catch (e) {
      setReadError(
        e instanceof TypeError
          ? 'UTF-8で保存したテキストファイルを選んでください。'
          : (e as Error).message,
      )
    } finally {
      setBusy(false)
    }
  }
  async function apply(value: string, action?: Action) {
    if (!selected || busy) throw Error('処理中です。完了後にもう一度お試しください。')
    setBusy(true)
    try {
      const next = await changeDraft(file, present, choices, selected.fieldId, value, action)
      if (next === present) return
      setHistory({ past: [...past.slice(-49), present], present: next, future: [] })
      setNotice(
        next.text !== present.text
          ? value === originals.get(selected.fieldId)?.text
            ? '原稿の値に戻しました'
            : '下書きに反映しました'
          : action === 'hold'
            ? '提案を保留しました'
            : action === 'reject'
              ? '提案を却下しました'
              : action === 'retry'
                ? '再提案の依頼を記録しました'
                : '確認待ちに戻しました',
      )
    } finally {
      setBusy(false)
    }
  }
  function travel(back: boolean) {
    const target = back ? past.at(-1) : future[0]
    if (!target || busy) return
    setHistory(
      back
        ? { past: past.slice(0, -1), present: target, future: [present, ...future] }
        : { past: [...past, present], present: target, future: future.slice(1) },
    )
    setNotice(back ? '元に戻しました' : 'やり直しました')
  }
  useEffect(() => {
    function shortcuts(e: KeyboardEvent) {
      if (modal || e.isComposing || busy) return
      if (e.key === 'Escape' && isDrawer) {
        closeDrawers()
        return
      }
      const drawer = left && narrow() ? nav.current : right && mobile() ? side.current : null
      if (e.key === 'Tab' && drawer) {
        const targets = Array.from(
          drawer.querySelectorAll<HTMLElement>('button:not(:disabled),textarea'),
        ).filter((b) => b.offsetWidth > 0)
        if (e.shiftKey && document.activeElement === targets[0]) {
          e.preventDefault()
          targets.at(-1)?.focus()
        } else if (!e.shiftKey && document.activeElement === targets.at(-1)) {
          e.preventDefault()
          targets[0]?.focus()
        }
      }
      if (!e.metaKey && !e.ctrlKey) return
      const key = e.key.toLowerCase()
      if (key === 's') {
        e.preventDefault()
        setModal('output')
      }
      if (key === 'o') {
        e.preventDefault()
        openDialog()
      }
      if (key === 'z' && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault()
        travel(!e.shiftKey)
      }
    }
    document.addEventListener('keydown', shortcuts)
    return () => document.removeEventListener('keydown', shortcuts)
  })
  const printLayout = useRef<Layout>('table')
  useEffect(() => {
    let cleanup: (() => void) | undefined
    function before() {
      cleanup?.()
      cleanup = preparePrint(present.text, printLayout.current, excluded)
    }
    function after() {
      cleanup?.()
      printLayout.current = 'table'
    }
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => {
      after()
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
    }
  }, [present.text, excluded])
  function print(layout: Layout) {
    setModal(null)
    printLayout.current = layout
    requestAnimationFrame(() => window.print())
  }
  const headings = doc.headings.filter((h) => h.level !== 1)
  const toc = headings.length ? headings : doc.headings
  const isDrawer = !!((narrow() && left) || (mobile() && right && selected))
  const currentRow = selected && doc.fields.filter((f) => f.line === selected.line)
  return (
    <div className={'app' + (left ? ' left-open' : '') + (right && selected ? ' right-open' : '')}>
      <header className="topbar" inert={isDrawer}>
        <button className="icon mobile-menu" aria-label="目次を開く" onClick={showLeft}>
          <Menu />
        </button>
        <Brand />
        <span className="divider" />
        <button
          className="file"
          onClick={openDialog}
          aria-label={'原稿を開く　' + file.name}
          title={file.name}
        >
          <FileText />
          <span>{file.name}</span>
          <ChevronDown />
        </button>
        <span className={'status ' + (changes ? 'dirty' : '')}>
          {changes ? (
            <>
              <FilePenLine />
              下書きに {changes} 件の変更
            </>
          ) : (
            <>
              <CheckCircle2 />
              原稿と一致
            </>
          )}
        </span>
        <div className="history">
          <button
            className="icon"
            aria-label="元に戻す"
            title="元に戻す (Ctrl+Z)"
            disabled={!past.length || busy}
            onClick={() => travel(true)}
          >
            <Undo2 />
          </button>
          <button
            className="icon"
            aria-label="やり直す"
            title="やり直す (Ctrl+Shift+Z)"
            disabled={!future.length || busy}
            onClick={() => travel(false)}
          >
            <Redo2 />
          </button>
        </div>
        <span className="divider" />
        <button className="export" disabled={busy} onClick={() => setModal('output')}>
          <Download />
          書き出し
        </button>
      </header>
      <button className="scrim" aria-label="パネルを閉じる" tabIndex={-1} onClick={closeDrawers} />
      {left && (
        <aside className="nav" ref={nav} aria-label="文書ナビゲーション">
          <div className="nav-title">
            <h2>
              <List />
              目次
            </h2>
            <button className="icon" aria-label="目次を閉じる" title="目次を閉じる" onClick={showLeft}>
              <PanelLeftClose />
            </button>
          </div>
          <nav aria-label="目次">
            {toc.map((h, i) => (
              <button
                key={h.line}
                aria-current={section === h.line ? 'location' : undefined}
                onClick={() => goToHeading(h)}
              >
                <span>{String(i + 1).padStart(2, '0')}</span>
                {h.text}
              </button>
            ))}
            {!toc.length && <p>見出しはありません</p>}
          </nav>
          {choices.length > 0 && (
            <div className="suggestions">
              <h2>
                <Sparkles />
                変更提案<span className="count">{pending.size}</span>
              </h2>
              {choices.map((c) => (
                <button
                  key={c.row}
                  aria-pressed={c.item.fieldId === id && right}
                  onClick={() => select(c.item, true)}
                >
                  <span className={'indicator ' + (c.decision ? 'resolved' : '')} />
                  <span>
                    <strong>{c.row}</strong>登録期限
                    <small>{c.item.fieldId in inputs ? '入力中' : c.decision || '確認待ち'}</small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
            </div>
          )}
          <div className="nav-bottom">
            <button onClick={openDialog}>
              <FolderOpen />
              原稿を開く
            </button>
            <button onClick={() => setModal('proof')}>
              <ScanText />
              Proof で検査
            </button>
            <button onClick={() => setModal('help')}>
              <CircleHelp />
              ヘルプとキー操作
            </button>
          </div>
        </aside>
      )}
      <main inert={isDrawer}>
        <div className="toolbar">
          {!left && (
            <button
              className="icon expand-left"
              aria-label="目次を開く"
              title="目次を開く"
              onClick={showLeft}
            >
              <PanelLeft />
            </button>
          )}
          <div className="switch" role="group" aria-label="表示モード">
            {views.map((v) => (
              <button
                key={v.key}
                aria-pressed={v.key === mode}
                onClick={() => {
                  setMode(v.key)
                  jump(selected?.line)
                }}
              >
                <v.icon />
                {v.label}
                {v.key === 'diff' && changes > 0 && <span className="count">{changes}</span>}
              </button>
            ))}
          </div>
          <div className="zoom">
            <button
              className="icon"
              aria-label="縮小"
              disabled={zoom <= 80}
              onClick={() => setZoom(zoom - 10)}
            >
              <Minus />
            </button>
            <button title="100% に戻す" onClick={() => setZoom(100)}>
              {zoom}%
            </button>
            <button
              className="icon"
              aria-label="拡大"
              disabled={zoom >= 180}
              onClick={() => setZoom(zoom + 10)}
            >
              <Plus />
            </button>
          </div>
          {selected && !right && (
            <button
              className="icon expand-right"
              aria-label={
                '項目の詳細を開く' + (pending.size ? '、未反映の提案 ' + pending.size + ' 件' : '')
              }
              onClick={() => showRight(true)}
            >
              <PanelRight />
              {pending.size > 0 && <span className="count">{pending.size}</span>}
            </button>
          )}
        </div>
        <div className="canvas" ref={page} style={{ fontSize: zoom / 100 + 'rem' }}>
          <Paper
            doc={doc}
            sourceLine={sourceLine}
            selected={selected}
            originals={originals}
            pending={pending}
            demo={file.demo}
            mode={mode}
            select={select}
          />
        </div>
        <div className="foot">
          <span>
            {mode === 'source' ? '原文' : '下書き'}　・　{doc.lines.length} 行
          </span>
          <span>
            {entering ? '入力中 ' + entering + ' 件' : changes ? '変更 ' + changes + ' 件' : '変更なし'}
          </span>
          <span>UTF-8</span>
          <span>{file.text.includes('\r\n') ? 'CRLF' : 'LF'}</span>
        </div>
      </main>
      {selected && right && (
        <aside className="inspector" aria-label="項目の確認" ref={side}>
          <Inspector
            inputValue={inputs[selected.fieldId]}
            setValue={(value) => setInput(selected.fieldId, value)}
            key={revision + ':' + id + '-' + past.length + '-' + proposal?.decision}
            item={selected}
            choices={choices}
            original={originals.get(selected.fieldId)!.text}
            proposal={proposal}
            select={(f) => select(f, true)}
            close={() => {
              setRight(false)
              if (mobile()) closeDrawers()
            }}
            busy={busy}
            apply={apply}
            showRow={() => setModal('row')}
          />
        </aside>
      )}
      <div className="notifications" role="status">
        {notice && (
          <div>
            <CheckCircle2 />
            {notice}
          </div>
        )}
      </div>
      <input
        ref={picker}
        type="file"
        hidden
        accept=".md,.markdown,.txt"
        onChange={(e) => {
          const f = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (f) void read(f)
        }}
      />
      {modal && (
        <Dialog
          close={() => {
            if (!busy) setModal(null)
          }}
          title={
            {
              open: '原稿を開く',
              help: 'ヘルプとキー操作',
              output: '下書きを書き出す',
              row: '行の詳細',
              proof: 'Proof で検査',
              compare: '外部更新と比較',
              replace: '原稿を切り替えますか？',
            }[modal]
          }
        >
          {modal === 'output' && (
            <Output
              excluded={excluded}
              setExcluded={setExcluded}
              file={{ ...file, text: present.text }}
              changes={changes}
              entering={entering}
              remember={setLastExport}
              print={print}
              done={(msg) => {
                setModal(null)
                setNotice(msg)
              }}
            />
          )}
          {modal === 'open' && (
            <>
              <p>UTF-8の Markdown またはテキストファイル（1 MB 以下）を、この端末内で開きます。</p>
              {readError && (
                <p role="alert">
                  <CircleAlert />
                  {readError}
                </p>
              )}
              <button className="primary" disabled={busy} onClick={() => pick()}>
                <FolderOpen />
                ファイルを選択
              </button>
              <button className="sample-link" disabled={busy} onClick={() => pick(true)}>
                <FileDiff />
                外部更新と比較
                <ChevronRight />
              </button>
              <button className="sample-link" disabled={busy} onClick={() => load(sample)}>
                <FileText />
                サンプルの研修会を開く
                <ChevronRight />
              </button>
            </>
          )}
          {modal === 'compare' && incoming && (
            <Compare
              file={file}
              draft={present.text}
              incoming={incoming}
              back={() => setModal(null)}
              reload={() => load(incoming)}
            />
          )}
          {modal === 'replace' && incoming && (
            <>
              <p>
                入力中の値、下書き、提案の判断は失われます。必要な場合は、先に下書きを書き出してください。
              </p>
              <button className="primary" onClick={() => setModal(null)}>
                現在の原稿に戻る
              </button>
              <button className="sample-link" onClick={() => load(incoming)}>
                下書きを破棄して開く
              </button>
            </>
          )}
          {modal === 'row' && currentRow && (
            <div className="row-list">
              {currentRow.map((i) => (
                <button key={i.fieldId} onClick={() => select(i)}>
                  <small>{i.label}</small>
                  <span>{i.text}</span>
                  <ChevronRight />
                </button>
              ))}
            </div>
          )}
          {modal === 'proof' && (
            <Proof
              text={present.text}
              lastExport={lastExport}
              go={(line, label) => {
                setModal(null)
                if (narrow()) setLeft(false)
                setMode('source')
                const field = doc.fields.find(
                  (f) => f.line === line && (label ? f.label === label : f.text.includes('【要記入】')),
                )
                setSourceLine(line)
                setId(field?.fieldId)
                setSection(field?.section)
                jump(line)
              }}
            />
          )}
          {modal === 'help' && <Help />}
        </Dialog>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Studio />)
