export type Field = {
  fieldId: string
  label: string
  text: string
  startByte: number
  endByte: number
  editable: boolean
}
export type DocumentView = {
  contractVersion: '1.0.0'
  documentId: string
  viewId: string
  sourceSha256: string
  fields: Field[]
  readOnlyReason?: string
}
export type EditIntent = Pick<
  DocumentView,
  'contractVersion' | 'documentId' | 'viewId' | 'sourceSha256'
> & {
  fieldId: string
  oldValueSha256: string
  newValue: string
}
const encoder = new TextEncoder()
const decode = (bytes: Uint8Array) =>
  new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
export const byteLength = (text: string) => encoder.encode(text).length
export async function sha256(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(text))
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
}
const validString = (value: unknown): value is string =>
  typeof value === 'string' && !/[\ud800-\udfff]/u.test(value)
const nonempty = (value: unknown) => validString(value) && value.length > 0
const only = (record: object, keys: string[]) => Object.keys(record).every((key) => keys.includes(key))
const versionKeys = ['contractVersion', 'documentId', 'viewId', 'sourceSha256']
const fieldKeys = ['fieldId', 'label', 'text', 'startByte', 'endByte', 'editable']

function target(view: DocumentView, id: string) {
  if (view.contractVersion !== '1.0.0') throw Error('この連携仕様の版には対応していません。')
  if (
    !only(view, [...versionKeys, 'fields', 'readOnlyReason']) ||
    !nonempty(view.documentId) ||
    !nonempty(view.viewId) ||
    typeof view.sourceSha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(view.sourceSha256) ||
    !Array.isArray(view.fields) ||
    ('readOnlyReason' in view && !nonempty(view.readOnlyReason))
  )
    throw Error('原稿の表示情報が連携仕様と一致しません。')
  if (view.readOnlyReason) throw Error(view.readOnlyReason)
  for (const f of view.fields) {
    if (
      !f ||
      !only(f, fieldKeys) ||
      !nonempty(f.fieldId) ||
      !nonempty(f.label) ||
      !validString(f.text) ||
      typeof f.editable !== 'boolean'
    )
      throw Error('項目の表示情報が連携仕様と一致しません。')
    if (
      !Number.isSafeInteger(f.startByte) ||
      !Number.isSafeInteger(f.endByte) ||
      f.startByte < 0 ||
      f.endByte < f.startByte
    )
      throw Error('編集範囲を特定できません。原文を確認してください。')
  }
  const field = view.fields.find((f) => f.fieldId === id)
  if (!field?.editable) throw Error('この項目は読み取り専用です。')
  if (new Set(view.fields.map((f) => f.fieldId)).size !== view.fields.length)
    throw Error('同じ項目を識別するIDが重複しています。')
  if (view.fields.some((f) => f !== field && f.startByte < field.endByte && f.endByte > field.startByte))
    throw Error('編集範囲がほかの項目と重なっています。')
  return field
}

// Diff boundaries are grapheme boundaries. Never use these display fragments as byte ranges.
const graphemes = new Intl.Segmenter('ja', { granularity: 'grapheme' })
export function fieldDiff(before: string, after: string) {
  if (before === after) return { changed: false, prefix: before, removed: '', added: '', suffix: '' }
  const split = (value: string) => Array.from(graphemes.segment(value), (part) => part.segment)
  const a = split(before), b = split(after)
  let first = 0, tail = 0
  while (first < a.length && a[first] === b[first]) first++
  while (tail < Math.min(a.length, b.length) - first && a.at(-tail - 1) === b.at(-tail - 1)) tail++
  return {
    changed: true,
    prefix: a.slice(0, first).join(''),
    removed: a.slice(first, a.length - tail).join(''),
    added: b.slice(first, b.length - tail).join(''),
    suffix: a.slice(a.length - tail).join(''),
  }
}

// 'encoded-cell' is for hosts that encode and reparse Markdown themselves.
// This option is local to the host. It never appears in the 1.0.0 wire contract.
export type FieldKind = 'cell' | 'paragraph' | 'encoded-cell'
export function fieldError(value: string, kind: FieldKind = 'cell'): string {
  if (!validString(value)) return '入力した文字を正しく読み取れません。'
  if (!value.trim()) return '値を入力してください。'
  if (/[\r\n\0\u2028\u2029]/.test(value)) return '改行を含めず、1行で入力してください。'
  if (value.trim() !== value) return '先頭と末尾の空白を削除してください。'
  if (kind === 'cell') {
    if (/[|\\]/.test(value)) return '表を保護するため、縦線やバックスラッシュは使えません。'
  } else if (kind !== 'paragraph' && kind !== 'encoded-cell') {
    return 'この編集形式には対応していません。'
  }
  return ''
}

export async function createIntent(
  view: DocumentView,
  id: string,
  value: string,
  kind: FieldKind = 'cell',
): Promise<EditIntent | null> {
  const field = target(view, id)
  if (field.text === value) return null
  const reason = fieldError(value, kind)
  if (reason) throw Error(reason)
  const { contractVersion, documentId, viewId, sourceSha256 } = view
  return {
    contractVersion,
    documentId,
    viewId,
    sourceSha256,
    fieldId: id,
    oldValueSha256: await sha256(field.text),
    newValue: value,
  }
}
export async function replaceField(
  text: string, current: DocumentView, change: EditIntent, kind: 'cell' | 'paragraph' = 'cell',
) {
  if (
    !only(change, [...versionKeys, 'fieldId', 'oldValueSha256', 'newValue']) ||
    typeof change.newValue !== 'string'
  )
    throw Error('変更要求が連携仕様と一致しません。')
  const field = target(current, change.fieldId)
  const { startByte: a, endByte: b } = field
  if (
    change.contractVersion !== current.contractVersion ||
    current.documentId !== change.documentId ||
    current.viewId !== change.viewId ||
    current.sourceSha256 !== change.sourceSha256 ||
    current.sourceSha256 !== (await sha256(text)) ||
    change.oldValueSha256 !== (await sha256(field.text))
  )
    throw Error('表示後に原稿が変わりました。最新の値を確認してください。')
  const bytes = encoder.encode(text)
  if (
    b <= a ||
    current.fields.some((f) => f.endByte > bytes.length) ||
    !encoder.encode(field.text).every((v, i) => bytes[a + i] === v) ||
    byteLength(field.text) !== b - a ||
    current.fields.some((f) => f !== field && a < f.endByte && f.startByte < b)
  )
    throw Error('編集範囲を特定できません。原文を確認してください。')
  if (kind !== 'cell' && kind !== 'paragraph') throw Error('変換が必要な欄はホストで反映してください。')
  const reason = fieldError(change.newValue, kind)
  if (reason) throw Error(reason)
  return decode(bytes.subarray(0, a)) + change.newValue + decode(bytes.subarray(b))
}

const mounted = new WeakMap<HTMLTextAreaElement, { destroy(): void }>()

/** Connect a host-owned textarea. Input, IME completion and cancellation never submit a change. */
export function mountEditor(
  textarea: HTMLTextAreaElement, view: DocumentView, id: string, kind: FieldKind = 'cell',
) {
  mounted.get(textarea)?.destroy()
  target(view, id)
  const initial = textarea.value
  let composing = false
  let revision = 0
  const change = () => { revision++ }
  const start = () => { composing = true; change() }
  const end = () => { composing = false; change() }
  textarea.addEventListener('input', change)
  textarea.addEventListener('compositionstart', start)
  textarea.addEventListener('compositionend', end)
  const handle = {
    get composing() { return composing },
    async commit(): Promise<EditIntent | null> {
      if (mounted.get(textarea) !== handle || composing) return null
      const ticket = ++revision
      const value = textarea.value
      const intent = await createIntent(view, id, value, kind)
      if (revision !== ticket || value !== textarea.value) return null
      return intent
    },
    cancel(saved: string = initial) {
      if (mounted.get(textarea) === handle && !composing) {
        change()
        textarea.value = saved
      }
      return textarea.value
    },
    destroy() {
      change()
      textarea.removeEventListener('input', change)
      textarea.removeEventListener('compositionstart', start)
      textarea.removeEventListener('compositionend', end)
      if (mounted.get(textarea) === handle) mounted.delete(textarea)
    },
  }
  mounted.set(textarea, handle)
  return handle
}
