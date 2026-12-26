import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createIntent, fieldDiff, fieldError, mountEditor, proposalReview, replaceField, reviewDecision, sha256 } from '../packages/editor/index.ts'
import { unzipSync, strFromU8 } from 'fflate'
import { publication } from '../apps/studio/publish.ts'
import { html, word } from '../packages/export/index.ts'
import { checkRequest, checkResult } from '../apps/studio/proof.mjs'
import { edit, parse, problem } from '../apps/studio/document.ts'
import { changeDraft, workshopProposals } from '../apps/studio/review.ts'

const fixture = JSON.parse(readFileSync('00_input/fixtures/workshop.json', 'utf-8'))
const { before, expected, edit: change } = fixture
const fields = parse(before, true).fields.map(
  ({ fieldId, label, text, startByte, endByte, row, editable }) => ({
    fieldId,
    label,
    text,
    startByte,
    endByte,
    editable: editable && row === change.row,
  }),
)
const first = fields.find((f) => f.editable && f.label === change.column)
const view = {
  documentId: 'workshop',
  viewId: 'original',
  sourceSha256: expected.beforeSha256,
  fields,
  contractVersion: '1.0.0',
}
const intent = await createIntent(view, first.fieldId, change.replacement)

test('S02 差分は絵文字・結合文字を分割せず、変更前後を復元できる', () => {
  for (const [a, b, removed, added] of [
    ['4月10日', '4月12日', '0', '2'],
    ['A👩‍💻B', 'A👩‍🎓B', '👩‍💻', '👩‍🎓'],
    ['e\u0301を確認', 'eを確認', 'e\u0301', 'e'],
    ['原稿', '元原稿', '', '元'],
    ['担当者', '担当', '者', ''],
    ['', '', '', ''],
  ]) {
    const diff = fieldDiff(a, b)
    assert.equal(diff.changed, a !== b)
    assert.equal(diff.removed, removed)
    assert.equal(diff.added, added)
    assert.equal(diff.prefix + diff.removed + diff.suffix, a)
    assert.equal(diff.prefix + diff.added + diff.suffix, b)
  }
})

test('S02-A 変換中の確定、取消後・差し替え後の非同期要求を無効化する', async () => {
  const area = Object.assign(new EventTarget(), { value: first.text })
  const editor = mountEditor(area, view, first.fieldId)
  area.dispatchEvent(new Event('compositionstart'))
  area.value = change.replacement
  assert.equal(editor.composing, true)
  assert.equal(await editor.commit(), null)
  assert.equal(editor.cancel(), change.replacement)
  area.dispatchEvent(new Event('compositionend'))
  assert.deepEqual(await editor.commit(), intent)
  const pending = editor.commit()
  assert.equal(editor.cancel(), first.text)
  assert.equal(await pending, null)
  assert.equal(await editor.commit(), null)
  editor.cancel('保存済み下書き')
  const other = mountEditor(area, view, first.fieldId)
  assert.equal(await editor.commit(), null)
  area.value = '下書きの変更'
  const duringInput = other.commit()
  area.dispatchEvent(new Event('input'))
  assert.equal(await duringInput, null)
  assert.equal(other.cancel(), '保存済み下書き')
  const previous = other.commit()
  other.destroy()
  assert.equal(await previous, null)
  assert.throws(() => mountEditor(area, view, fields.find((f) => f.label === 'ID').fieldId), /読み取り専用/)
  assert.equal(await sha256(before), expected.beforeSha256)
})

test('S02-B 表の区切り・改行・不正文字は要求作成時と置換前の両方で拒否する', async () => {
  for (const value of ['a|b', 'a\\b', 'a\nb', 'a\rb', 'a\u2028b', 'a\ud800b', 'a\0b', ' ', ' 先頭']) {
    assert.ok(fieldError(value))
    await assert.rejects(createIntent(view, first.fieldId, value))
    await assert.rejects(replaceField(before, view, { ...intent, newValue: value }))
  }
  assert.equal(fieldError('a|b', 'paragraph'), '')
  assert.equal(fieldError('a|b', 'encoded-cell'), '')
  assert.ok(fieldError('a|b', 'unrecognized'))
  const encoded = await createIntent(view, first.fieldId, 'a|b', 'encoded-cell')
  assert.equal(encoded.newValue, 'a|b')
  assert.deepEqual(Object.keys(encoded), Object.keys(intent))
  await assert.rejects(replaceField(before, view, encoded))
  await assert.rejects(replaceField(before, view, encoded, 'encoded-cell'))
  assert.equal(await sha256(before), expected.beforeSha256)
})

test('S02 本文の区切り記号と表のセルを区別し、別の欄を変更しない', async () => {
  const text = '本文を変更します。\n\n| ID | 値 |\n| --- | --- |\n| 001 | 同じ |\n| 002 | 同じ |'
  const doc = { name: '本文.md', text, demo: false }
  const [body, id, cell] = parse(text).fields
  assert.equal(await edit(doc, body.fieldId, 'A | B'), text.replace(body.text, 'A | B'))
  assert.equal(await edit(doc, cell.fieldId, '差替'), text.replace('同じ', '差替'))
  await assert.rejects(edit(doc, id.fieldId, '003'), /読み取り専用/)
  for (const v of ['A | B', 'A\nB']) await assert.rejects(edit(doc, cell.fieldId, v))
  assert.equal(doc.text, text)
})

test('無変更時は変更要求を生成しない', async () => {
  assert.equal(await createIntent(view, first.fieldId, first.text), null)
  assert.equal(await sha256(before), expected.beforeSha256)
})
test('同じ日付が2つあっても対象のバイトだけを置換する', async () => {
  assert.equal(first.startByte, expected.prefixBytes)
  const result = await edit(
    { name: '研修会.md', text: before, demo: true },
    first.fieldId,
    change.replacement,
  )
  assert.equal(result, expected.after)
  assert.equal(await sha256(result), expected.afterSha256)
})
test('保護された項目、旧版、非対応版、誤った範囲を拒否する', async () => {
  const id = fields.find((f) => f.label === 'ID')
  await assert.rejects(() => createIntent(view, id.fieldId, 'new'), /読み取り専用/)
  await assert.rejects(
    () => replaceField(before, { ...view, readOnlyReason: 'ロック中' }, intent),
    /ロック中/,
  )
  await assert.rejects(() => replaceField(fixture.external, view, intent), /最新/)
  await assert.rejects(() => replaceField(before, { ...view, contractVersion: '9.0.0' }, intent), /対応/)
  await assert.rejects(
    () =>
      replaceField(before, { ...view, fields: [{ ...first, startByte: first.startByte - 1 }] }, intent),
    /範囲/,
  )
  await assert.rejects(() => replaceField(before, { ...view, fields: [first, first] }, intent), /重複/)
})
test('日付・表の区切り・改行を検証する', () => {
  for (const value of ['2027年2月29日', '2027-04-12', 'a|b', 'a\nb', '  '])
    assert.ok(problem(first, value))
  assert.equal(problem(first, '2028年2月29日'), '')
})
test('契約外の指示、権限の型違い、保護欄に重なる範囲を拒否する', async () => {
  await assert.rejects(
    () => createIntent({ ...view, requiredExtension: true }, first.fieldId, 'X'),
    /仕様/,
  )
  await assert.rejects(
    () => createIntent({ ...view, fields: [{ ...first, editable: 'false' }] }, first.fieldId, 'X'),
    /仕様/,
  )
  await assert.rejects(() => replaceField(before, view, { ...intent, writeTo: 'file' }), /仕様/)
  const overlap = { ...first, fieldId: 'protected', editable: false }
  await assert.rejects(() => replaceField(before, { ...view, fields: [first, overlap] }, intent), /範囲/)
  assert.equal(fields.filter((f) => f.editable).length, 1)
})
test('見出し記号と本文を区別し、複数行のコメント・コードを保護する', async () => {
  const text = '# #\n本文<!-- 非公開\nメモ\n-->続き\n~~~\nコード\n~~~'
  const items = parse(text).fields
  assert.equal(
    await edit({ text, name: 'test.md', demo: false }, items[0].fieldId, '表題'),
    text.replace('# #', '# 表題'),
  )
  assert.ok(items.slice(1).every((f) => !f.editable))
  for (const value of ['<!--', '-->', 'a\u2028b']) assert.ok(problem(items[0], value))
})
test('Word の日本語と絵文字が混在する見出しに日本語用の書体を指定する', async () => {
  const text = '研修会 🎫と👩🏽‍💻のCafe\u0301・✈️'
  const parts = unzipSync(new Uint8Array(await word([{ text, level: 1 }]).arrayBuffer()))
  const xml = strFromU8(parts['word/document.xml'])
  assert.match(xml, /<w:rFonts [^>]*w:eastAsia="Noto Sans CJK JP"/)
  assert.ok(xml.includes(text))
})
test('列選択は同名の全列に適用し、対象列がない表を省き、不完全な行では停止する', () => {
  const text = '# 案内\n| ID | 会場 | 会場 |\n| --- | --- | --- |\n| A | 内部 | 別室 |\n\n' +
    '| 会場 |\n| --- |\n| 研修室 |'
  const excluded = new Set(['会場'])
  assert.deepEqual(publication(text, 'table', excluded), [
    { text: '案内', level: 1 }, { rows: [['ID'], ['A']] },
  ])
  assert.deepEqual(publication(text, 'list', excluded), [
    { text: '案内', level: 1 }, { text: 'ID　A', level: 3 },
  ])
  assert.throws(() => publication(text + '\n| B | 別室 |', 'table', excluded), /表の列/)
  assert.throws(() => publication('| 会場 |\n| --- |\n| 研修室 |', 'list', excluded), /本文/)
})
test('両様式の HTML・Word は行別の日付を保持し、全構成ファイルからコメントを除く', async () => {
  for (const layout of ['table', 'list']) {
    const blocks = publication(expected.after.replace('研修室', '研<!-- 内部\r\n注記 -->修室'), layout)
    const parts = unzipSync(new Uint8Array(await word(blocks).arrayBuffer()))
    const xml = strFromU8(parts['word/document.xml'])
    const page = html(blocks)
    assert.equal(page.includes('<table>'), layout === 'table')
    assert.equal(xml.includes('<w:tbl>'), layout === 'table')
    for (const body of [page, xml]) {
      for (const value of fixture.export.mustInclude) assert.ok(body.includes(value))
      assert.match(body, /EVT-07.*?2027年4月12日.*?EVT-08.*?研修室.*?2027年4月10日/s)
    }
    for (const body of [page, ...Object.values(parts).map((part) => strFromU8(part))])
      for (const value of [...fixture.export.mustExclude, '内部', '注記'])
        assert.ok(!body.includes(value))
  }
  assert.equal(await sha256(expected.after), expected.afterSha256)
})
test('不正コメントと Word 非対応文字は書き出しを停止する', () => {
  for (const text of [
    '公開<!--内部',
    '公開-->内部',
    '公開<!-- a <!-- b --> c -->',
    '公開<!-- a <!-- b --> c',
  ])
    assert.throws(() => publication(text, 'table'), /コメント/)
  assert.throws(() => word([{ text: 'a\x01' }]), /制御文字/)
})
test('Proof の旧版・終了値・件数の矛盾を未検証にする', () => {
  const request = checkRequest('test', before)
  const { requestId, contractVersion, inputSetSha256, rulesSha256 } = request
  const result = {
    requestId,
    contractVersion,
    inputSetSha256,
    rulesSha256,
    engineVersion: 'test',
    status: 'clean',
    checkedCount: 1,
    findings: [],
    unverified: [],
  }
  assert.deepEqual(checkResult(request, result, 0, 'test').lines, [])
  for (const change of [
    { requestId: 'old' },
    { inputSetSha256: 'other' },
    { contractVersion: '2' },
    { rulesSha256: 'other' },
    { engineVersion: 'old' },
    { checkedCount: 0 },
    { status: 'failed' },
    { unverified: [{}] },
    { error: {} },
  ])
    assert.equal(checkResult(request, { ...result, ...change }, 0, 'test'), null)
  for (const exit of [1, 2, 3]) assert.equal(checkResult(request, result, exit, 'test'), null)
})
test('Proof の未記入印は UTF-8 の位置と件数を検証する', () => {
  const request = checkRequest('test', '📌\r\n【要記入】')
  const { requestId, contractVersion, inputSetSha256, rulesSha256 } = request
  const finding = {
    documentId: 'draft',
    code: 'DOC001',
    message: '未記入',
    location: { kind: 'utf8-range', startByte: 6, endByte: 21 },
  }
  const result = {
    requestId,
    contractVersion,
    inputSetSha256,
    rulesSha256,
    engineVersion: 'test',
    status: 'findings',
    checkedCount: 1,
    findings: [finding],
    unverified: [],
  }
  assert.deepEqual(checkResult(request, result, 1, 'test').lines, [2])
  assert.equal(checkResult(request, { ...result, status: 'clean', findings: [] }, 0, 'test'), null)
  finding.location.startByte--
  assert.equal(checkResult(request, result, 1, 'test'), null)
})

const workshop = Object.freeze({ name: 'workshop.md', text: before, demo: true })
const initial = { text: before, decisions: [] }
function proposals(draft) {
  const suggestions = fixture.review.map(({ row, suggestion }) => ({ row, value: suggestion, reason: '試験' }))
  return workshopProposals(suggestions, parse(draft.text, true).fields, draft.decisions)
}

test('S07-A 採用だけを下書きに反映し、保留と原稿の全バイトを維持する', async () => {
  const [a, b] = proposals(initial)
  const accepted = await changeDraft(workshop, initial, [a, b], a.item.fieldId, a.value, 'accept')
  const held = await changeDraft(workshop, accepted, proposals(accepted), b.item.fieldId, b.item.text, 'hold')
  assert.equal(held.text, expected.after)
  assert.equal(await sha256(held.text), expected.afterSha256)
  assert.equal(await sha256(workshop.text), expected.beforeSha256)
  assert.deepEqual(initial.decisions, [])
  assert.deepEqual(proposals(held).map(p => p.review.status), ['accepted', 'held'])
  assert.equal(proposals(held)[1].review.finalValue, undefined)
  assert.equal(await changeDraft(workshop, held, proposals(held), a.item.fieldId, a.value, 'accept'), held)
})

test('S07-B 修正して採用した最終値と提案を区別し、却下・再提案依頼・再送は書き込まない', async () => {
  const [a, b] = proposals(initial)
  const value = '2027年4月13日'
  const revised = await changeDraft(workshop, initial, [a, b], a.item.fieldId, value, 'revise')
  assert.equal(revised.text, await edit(workshop, a.item.fieldId, value))
  for (const [action, status] of [['reject', 'rejected'], ['retry', 'retry']]) {
    const next = await changeDraft(workshop, revised, proposals(revised), b.item.fieldId, b.item.text, action)
    const [first, second] = proposals(next).map(p => p.review)
    assert.equal(first.original, a.value)
    assert.equal(first.finalValue, value)
    assert.equal(first.revised, true)
    assert.equal(second.status, status)
    assert.equal(second.finalValue, undefined)
    assert.equal(next.text, revised.text)
    assert.equal(await changeDraft(workshop, next, proposals(next), a.item.fieldId, value, 'revise'), next)
  }
  await assert.rejects(changeDraft(workshop, revised, [a, b], a.item.fieldId, a.value, 'accept'), /再確認/)
  await assert.rejects(changeDraft(workshop, revised, proposals(revised), a.item.fieldId, '2027年4月31日', 'revise'))
  assert.equal(proposals(revised)[0].review.finalValue, value)
  assert.equal(workshop.text, before)
})

test('S07 同じ欄の別案・操作IDの不正再利用・過去の判断の遅延再送を区別する', () => {
  const a = proposals(initial)[0].model
  const b = { ...a, proposalId: 'another', newValue: '2027年4月13日' }
  const choice = Object.freeze({
    proposalId: a.proposalId, itemId: a.itemId, action: 'accept', actor: '人', eventId: '1',
  })
  const history = Object.freeze([Object.freeze({ ...choice, at: '2026-05-01T00:00:00Z' })])
  const other = { ...choice, proposalId: b.proposalId, eventId: '2' }
  assert.equal(proposalReview(b, history).status, 'pending')
  assert.throws(() => reviewDecision([a, b], history, other), /別の採用案/)
  assert.throws(() => reviewDecision([a, b], history, { ...choice, action: 'reject' }), /操作ID/)
  const later = [...history, { ...choice, action: 'hold', eventId: '3', reason: '確認中' }]
  const replay = reviewDecision([a, b], later, choice)
  assert.equal(replay.changed, false)
  assert.equal(replay.status, 'held')
  assert.equal(replay.finalValue, undefined)
  assert.equal(reviewDecision([a, b], later, other).changed, true)
  assert.deepEqual(reviewDecision([a], history, { ...choice, reason: undefined }).choice, history[0])
})

test('S07 不明・重複する提案や誤った選択を拒否し、既存の履歴は変更しない', () => {
  const a = proposals(initial)[0].model
  const choice = { proposalId: a.proposalId, itemId: a.itemId, action: 'accept' }
  for (const items of [[], [a, a]]) assert.throws(() => reviewDecision(items, [], choice))
  for (const invalid of [
    { action: 'revise' }, { action: 'constructor' }, { action: 'approve' },
    { newValue: '2027年4月10日' }, { reason: 123 }, { eventId: '' },
  ]) assert.throws(() => reviewDecision([a], [], { ...choice, ...invalid }))
  const applied = reviewDecision([a], [{ ...choice, at: '2026-05-01T00:00:00Z' }], {
    ...choice, at: '2026-05-02T00:00:00Z', newValue: undefined,
  })
  assert.equal(applied.changed, false)
  assert.equal(applied.choice.at, '2026-05-01T00:00:00Z')
})

test('Proof の実行先は明示された絶対パスだけを許可する', async () => {
  const { spawnSync } = await import('node:child_process')
  const file = new URL('../apps/studio/proof.mjs', import.meta.url).href
  for (const python of ['', 'python', './python.exe', process.execPath]) {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', 'await import(' + JSON.stringify(file) + ')'], {
      encoding: 'utf8', env: { ...process.env, VICUGNA_PROOF_PYTHON: python },
    })
    assert.equal(result.status, python === process.execPath ? 0 : 1, result.stderr)
    if (result.status) assert.match(result.stderr, /VICUGNA_PROOF_PYTHON/)
  }
})
