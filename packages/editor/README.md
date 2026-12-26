# @vicugna/editor

型付きの ESM として、DocumentView から1欄の EditIntent を作成します。ファイルの読み書き、原稿の構文解析、権限の付与はホストが管理します。エディターはファイルへの書き込みを行いません。

リポジトリ直下で `npm ci`、`npm run pack:editor` を実行すると `dist/vicugna-editor-0.1.0.tgz` を作成します。別のホストで `npm install /path/to/vicugna-editor-0.1.0.tgz` を実行します。公開入口は `@vicugna/editor`、実体は `dist/index.js` と `dist/index.d.ts` です。外部の実行時依存はありません。Web Crypto と UTF-8 の TextEncoder・TextDecoder が使える環境が必要です。開発確認には Node.js 24 を使っています。

```ts
import { createIntent, replaceField, type DocumentView } from '@vicugna/editor'

async function apply(view: DocumentView, source: string, fieldId: string, value: string) {
  const intent = await createIntent(view, fieldId, value)
  if (!intent) return source
  return replaceField(source, view, intent)
}
```

ホストは原稿の BOM と改行を保持し、UTF-8 バイト単位の半開区間を指定します。入力確定後に明示的に反映した場合だけ `createIntent` を呼びます。適用時に原稿と表示版を再取得し、現在の権限と制約を確認します。返った文字列はメモリ上で再解析し、他の項目に影響していないことを確認してから採用してください。例外時は下書きをそのまま保持します。表の区切り文字や日付の検証はホスト固有の処理です。
