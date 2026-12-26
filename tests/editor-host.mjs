// Run in a separate consumer directory with only the packed editor installed.
import { createIntent, replaceField } from '@vicugna/editor'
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
console.log('ホストで契約例の変更要求と置換結果が一致しました。')
