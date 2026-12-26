import { useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowDown,
  Check,
  ChevronLeft,
  ChevronRight,
  LockKeyhole,
  PencilLine,
  RotateCcw,
  Sparkles,
  X,
  Pause,
  BookOpen,
} from 'lucide-react'
import { problem, type Item } from './document.ts'
import { fieldDiff } from '../../packages/editor/index.ts'
import type { Action, Proposal } from './review.ts'

type Props = {
  item: Item
  original: string
  proposal?: Proposal
  choices: Proposal[]
  select: (field: Item) => void
  apply: (value: string, action?: Action) => Promise<void>
  close: () => void
  showRow: () => void
  busy: boolean
  inputValue?: string
  setValue: (value?: string) => void
}

function FieldComparison({ before, value }: { before: string; value: string }) {
  const { changed, prefix, removed, added, suffix } = fieldDiff(before, value)
  return (
    <section className="live-diff" aria-label="変更箇所">
      {changed ? (
        <>
          <div>
            <small>反映前</small>
            <span>{prefix}{removed && <del>{removed}</del>}{suffix}</span>
          </div>
          <div>
            <small>入力中</small>
            <span>{prefix}{added && <ins>{added}</ins>}{suffix}{!value && '（空欄）'}</span>
          </div>
        </>
      ) : <small>反映前と同じ値です。</small>}
    </section>
  )
}

export function Inspector({
  item,
  original,
  proposal: p,
  choices,
  select,
  apply,
  close,
  showRow,
  busy,
  inputValue,
  setValue,
}: Props) {
  const editing = inputValue !== undefined
  const value = inputValue ?? item.text
  const [error, setError] = useState('')
  const composing = useRef(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const index = choices.findIndex((c) => c.item.fieldId === item.fieldId)
  const changed = original !== item.text
  const decided = p && ['accepted', 'rejected', 'retry'].includes(p.review.status)
  const title = editing ? '項目を編集' : p ? '変更提案' : '項目の詳細'
  const edit = (v: string) => {
    setValue(v)
    requestAnimationFrame(() => input.current?.focus())
  }
  const cancel = () => {
    if (busy || composing.current) return
    setValue(undefined)
    setError('')
  }
  async function commit(v: string, action?: Action) {
    if (busy || composing.current) return
    const msg = problem(item, v)
    if (msg) {
      setError(msg)
      input.current?.focus()
      return
    }
    setError('')
    try {
      await apply(v, action)
      setValue(undefined)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <>
      <div className="panel-bar">
        <h2>
          {p && !editing ? <Sparkles size={19} /> : <PencilLine size={18} />}
          {title}
        </h2>
        {p && !editing && (
          <div className="pager">
            <span>
              {index + 1} / {choices.length}
            </span>
            <button
              aria-label="前の提案"
              className="icon"
              onClick={() => select(choices.at(index - 1)!.item)}
            >
              <ChevronLeft />
            </button>
            <button
              aria-label="次の提案"
              className="icon"
              onClick={() => select(choices[(index + 1) % choices.length].item)}
            >
              <ChevronRight />
            </button>
          </div>
        )}
        <button className="icon close-panel" aria-label="詳細を閉じる" onClick={close}>
          <X />
        </button>
      </div>
      <div className="panel-content">
        <div className="item-path">
          {item.row !== undefined ? (
            <button onClick={showRow}>
              <span>{item.row || '行の詳細'}</span>
              <ChevronRight size={14} />
            </button>
          ) : (
            <span>原文 {item.line + 1} 行目</span>
          )}
          {p && <span className={'flag ' + (decided ? 'done' : '')}>{p.decision || '確認待ち'}</span>}
        </div>
        <h3>{item.label}</h3>
        {editing ? (
          <div className="editing">
            {changed && (
              <div className="reference">
                <small>原稿</small>
                {original}
              </div>
            )}
            {p && (
              <div className="reference">
                <small>元の提案</small>
                {p.review.original}
              </div>
            )}
            <label htmlFor="new-value">変更後の値</label>
            <textarea
              id="new-value"
              ref={input}
              rows={item.row !== undefined ? 1 : 5}
              value={value}
              readOnly={busy}
              aria-invalid={!!error}
              aria-describedby={error ? 'edit-error' : undefined}
              onCompositionStart={() => (composing.current = true)}
              onCompositionEnd={() => (composing.current = false)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && !composing.current && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  e.stopPropagation()
                  cancel()
                }
              }}
              onChange={(e) => {
                setValue(e.target.value)
                setError('')
              }}
            />
            <FieldComparison before={item.text} value={value} />
          </div>
        ) : (
          <div className="comparison">
            <div>
              <small>原稿</small>
              <span>{original}</span>
            </div>
            {(p || changed) && (
              <>
                <div className="down">
                  <ArrowDown size={17} />
                </div>
                <div className="suggested">
                  <small>{changed ? '下書き' : '提案'}</small>
                  <strong>{changed ? item.text : p?.review.original}</strong>
                </div>
              </>
            )}
          </div>
        )}
        {!editing && p && (
          <>
            <div className="explain">
              <h4>提案理由</h4>
              <p>{p.reason}</p>
              {p.review.revised && <p>元の提案　{p.review.original}</p>}
              <details>
                <summary>根拠と関連項目</summary>
                <p>原稿の{item.line + 1}行目　{p.row}の{item.label}は{original}</p>
                <p>関連項目　{p.related.join('、')}</p>
                <p>未確認の点　期限の延長について研修事務局の確認が必要です。</p>
              </details>
            </div>
          </>
        )}
        {!item.editable && (
          <p className="locked">
            <LockKeyhole size={15} />
            この項目は読み取り専用です。
          </p>
        )}
        {error && (
          <p role="alert" id="edit-error">
            <AlertCircle size={16} />
            {error}
          </p>
        )}
        <div className="actions">
          {editing ? (
            <>
              <button
                className="primary"
                disabled={busy || value === item.text}
                onClick={() =>
                  commit(
                    value,
                    p
                      ? value === original
                        ? undefined
                        : value === p.review.original
                          ? 'accept'
                          : 'revise'
                      : undefined,
                  )
                }
              >
                <Check />
                下書きに反映
              </button>
              <button disabled={busy} onClick={cancel} aria-keyshortcuts="Escape">
                キャンセル
              </button>
            </>
          ) : p && !decided ? (
            <>
              <button className="primary" disabled={busy} onClick={() => commit(p.review.original, 'accept')}>
                <Check />
                下書きに反映
              </button>
              <button className="secondary" onClick={() => edit(p.review.original)}>
                <PencilLine />
                提案を修正
              </button>
              <div className="minor">
                <button
                  disabled={busy}
                  onClick={() => commit(original, p.decision ? undefined : 'hold')}
                >
                  <Pause />
                  {p.decision ? '保留を解除' : '保留'}
                </button>
                <button disabled={busy} onClick={() => commit(original, 'reject')}>
                  <X />
                  却下
                </button>
                <button disabled={busy} onClick={() => commit(original, 'retry')}>
                  再提案を依頼
                </button>
              </div>
            </>
          ) : (
            <>
              {item.editable && (
                <button className="secondary" onClick={() => edit(item.text)}>
                  <PencilLine />
                  値を編集
                </button>
              )}
              {(changed || p?.decision) && (
                <button disabled={busy} onClick={() => commit(original)}>
                  <RotateCcw />
                  {changed
                    ? '原稿の値に戻す'
                    : p?.review.status === 'retry'
                      ? '依頼を取り消す'
                      : '却下を取り消す'}
                </button>
              )}
            </>
          )}
        </div>
        {item.editable && (
          <p className="assurance">
            <LockKeyhole size={14} />
            原稿ファイルは変更されません。
          </p>
        )}
        {p && (
          <p className="origin">
            {p.review.status === 'retry'
              ? '依頼はこの画面の記録のみです。外部には送信されません。'
              : 'サンプルの提案'}
          </p>
        )}
        {item.row !== undefined && (
          <button className="row-link" onClick={showRow}>
            <BookOpen size={16} />
            行の詳細を表示
            <ChevronRight size={16} />
          </button>
        )}
      </div>
    </>
  )
}
