# @vicugna/editor

型付きの ESM として、DocumentView から1欄の EditIntent を作成します。ファイルの読み書き、原稿の構文解析、権限の付与はホストが管理します。エディターはファイルへの書き込みを行いません。

リポジトリ直下で `npm ci`、`npm run pack:editor` を実行すると `dist/vicugna-editor-0.1.2.tgz` を作成します。別のホストで `npm install /path/to/vicugna-editor-0.1.2.tgz` を実行します。公開入口は `@vicugna/editor`、実体は `dist/index.js` と `dist/index.d.ts` です。外部の実行時依存はありません。Web Crypto、UTF-8 の TextEncoder・TextDecoder、Intl.Segmenter が使える環境が必要です。開発確認には Node.js 24 と Chromium 156 を使っています。

```ts
import { createIntent, replaceField, type DocumentView } from '@vicugna/editor'

async function apply(view: DocumentView, source: string, fieldId: string, value: string) {
  const intent = await createIntent(view, fieldId, value)
  if (!intent) return source
  return replaceField(source, view, intent)
}
```

ホストは原稿の BOM と改行を保持し、UTF-8 バイト単位の半開区間を指定します。入力確定後に明示的に反映した場合だけ `createIntent` を呼びます。適用時に原稿と表示版を再取得し、現在の権限と制約を確認します。返った文字列はメモリ上で再解析し、他の項目に影響していないことを確認してから採用してください。例外時は下書きをそのまま保持します。

## 反映前の比較と取消

```ts
import { fieldDiff, mountEditor, type DocumentView } from '@vicugna/editor'

function connect(area: HTMLTextAreaElement, view: DocumentView, id: string) {
  const field = view.fields.find(f => f.fieldId === id)!
  area.value = field.text
  const editor = mountEditor(area, view, id)
  return {
    preview: () => fieldDiff(field.text, area.value),
    cancel: () => editor.cancel(),
    submit: () => editor.commit(),
    dispose: () => editor.destroy(),
  }
}
```

- `fieldDiff(before, after)` の `prefix` と `suffix` は共通の両端です。`removed` を挟むと反映前、`added` を挟むと入力中の文字列になります。絵文字や結合文字を分割しません。差分が複数ある場合は最初から最後の変更をまとめます。表示にはテキストノードを使い、置換のバイト範囲は必ず元の DocumentView から解決します。
- `mountEditor` はホストが本文または下書きを初期設定した textarea に接続します。`cancel()` は接続時の値、`cancel(saved)` は明示した直近の保存値に戻します。IME 変換中は入力を維持します。ホストで入力状態を管理する場合は戻り値を画面にも反映します。
- `commit()` は変更がある場合だけ `Promise<EditIntent | null>` で変更案を返します。IME 変換中、無変更、処理中の再入力・取消・再接続・破棄では `null` を返します。入力不正時は例外になります。表示版や権限が変わる際は `destroy()` を呼んでから再接続します。
- `fieldError(value, kind)` は入力可能な場合に空文字、入力できない場合に理由を返します。日付形式などの業務規則は利用側で追加します。

## 欄の形式

契約は DocumentView・EditIntent 1.0.0 のままです。0.1.1 では `mountEditor`、`createIntent`、`replaceField` の末尾の引数で欄の形式を指定できます。指定はホスト側の設定であり、変更案には含めません。

| 形式 | 制約 |
|---|---|
| `cell`（既定） | 1欄を保護するため、縦線・バックスラッシュ・改行などを拒否します。0.1.0 の利用側が通常段落を編集する際は、次の形式を指定します |
| `paragraph` | 表の外にある単一行。本文中の縦線を許可します。構造の変化はホストで再検査します |
| `encoded-cell` | ALPACA-editor のように表示値を原稿へ逆変換して再解析できるホスト用。`replaceField` では使えません |

どの形式でも空欄、前後の空白、改行、不正な UTF-16 は拒否します。変更対象と別の欄の範囲が重なる場合は変更案を作りません。

## 提案ごとの判断

0.1.2 で `proposalReview` と `reviewDecision` を追加しました。どちらも同期関数で、引数を変更せず、ファイル保存や通信を行いません。対象版ごとに提案を固定し、判断履歴を古い順に渡します。提案の識別には `proposalId` と `itemId` の組を使います。

```ts
import { proposalReview, reviewDecision, type ProposalItem, type ReviewChoice } from '@vicugna/editor'

const items: ProposalItem[] = [
  { proposalId: 'workshop', itemId: 'EVT-07', fieldId: 'deadline-7', newValue: '2027年4月12日' },
  { proposalId: 'workshop', itemId: 'EVT-08', fieldId: 'deadline-8', newValue: '2027年4月14日' },
]
const history: ReviewChoice[] = []
const choice: ReviewChoice = {
  proposalId: 'workshop', itemId: 'EVT-07', action: 'revise', newValue: '2027年4月13日',
}
const result = reviewDecision(items, history, choice)
if (result.changed) history.push(choice)
const first = proposalReview(items[0], history)
const second = proposalReview(items[1], history)
```

上記の例では `first.original` が元案の12日、`first.finalValue` が人の決めた13日です。`first.revised` は真になり、`second.status` は `pending` です。どの操作でも元の提案を保持します。

| 操作 | 状態 | 下書き候補 `finalValue` |
|---|---|---|
| `accept` | `accepted` | 元案の `newValue` |
| `revise` | `accepted` | 判断の `newValue` |
| `hold` | `held` | なし |
| `reject` | `rejected` | なし |
| `retry` | `retry` | なし |

- `proposalReview(item, history)` は当該案の直近の判断を `choice` として返します。`reviewDecision(items, history, choice)` は判断した場合の状態と `changed` を返します。対象不明、重複した対象、同じ欄で他の案が採用中の場合は例外になります。
- `changed` が偽なら記録と反映を省きます。同じ提案への直近と同じ操作・修正値・理由・判断者の再送は、時刻 `at` が違っても無視されます。後続の判断をまたいで古い操作が届き得る場合は、受理済みの履歴を保持し、操作ごとに一意で再送時に同じ `eventId` を渡します。別の判断への操作 ID の流用は例外になります。
- ホストが権限、提案と対象版の対応、根拠、項目の入力制約、判断者 `actor`・理由 `reason`・時刻の要件を検証します。反映を伴う場合は現在の表示から変更要求を作り、下書きの検証成功と判断の記録を同時に確定します。採用を取り消す場合も、ホストが既存の下書きと判断を合わせて戻します。正式な承認処理は行いません。
