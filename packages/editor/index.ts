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
const nonempty = (value: unknown) => typeof value === 'string' && value.length > 0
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
      typeof f.text !== 'string' ||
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
  return field
}
export async function createIntent(
  view: DocumentView,
  id: string,
  value: string,
): Promise<EditIntent | null> {
  const field = target(view, id)
  if (field.text === value) return null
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
export async function replaceField(text: string, current: DocumentView, change: EditIntent) {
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
  if (!change.newValue.trim() || /[\r\n\0\u2028\u2029]/.test(change.newValue))
    throw Error('空欄や改行を含めず、1行で入力してください。')
  return decode(bytes.subarray(0, a)) + change.newValue + decode(bytes.subarray(b))
}
