// Run in a separate consumer directory with only the packed editor installed.
import { createIntent, fieldDiff, mountEditor, proposalReview, replaceField, reviewDecision } from '@vicugna/editor'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const example = (name) => JSON.parse(readFileSync(resolve(process.argv[2], name + '.json'), 'utf8'))
const view = example('DocumentView')
const expected = example('EditIntent')
const { before, after } = example('edit-case')
const intent = await createIntent(view, expected.fieldId, expected.newValue)
assert.deepEqual(intent, expected)
assert.equal(await replaceField(before, view, intent), after)
const initial = view.fields[0].text
const area = Object.assign(new EventTarget(), { value: initial })
const editor = mountEditor(area, view, expected.fieldId)
area.value = expected.newValue
const diff = fieldDiff(initial, area.value)
assert.equal(diff.prefix + diff.removed + diff.suffix, initial)
assert.equal(diff.prefix + diff.added + diff.suffix, area.value)
assert.deepEqual(await editor.commit(), expected)
editor.cancel()
assert.equal(await editor.commit(), null)
area.value = 'a|b'
await assert.rejects(editor.commit())
editor.destroy()
console.log('ホストで契約例の変更要求と置換結果が一致しました。')

const item = { proposalId: 'p', itemId: 'x', fieldId: expected.fieldId, newValue: '元の提案' }
const choice = { proposalId: 'p', itemId: 'x', action: 'revise', newValue: expected.newValue }
const result = reviewDecision([item], [], choice)
assert.equal(result.changed, true)
assert.equal(result.original, item.newValue)
assert.equal(result.revised, true)
assert.deepEqual(await createIntent(view, item.fieldId, result.finalValue), expected)
assert.equal(reviewDecision([item], [choice], choice).changed, false)
assert.equal(proposalReview(item, [choice, { proposalId: 'p', itemId: 'x', action: 'hold' }]).finalValue, undefined)
console.log('ホストで元案と修正採用の区別、再送抑止、保留を確認しました。')
