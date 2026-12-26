# Studio と Proof の連動試験

Studio で原稿を開き「Proof で検査」を選ぶ。検査はこの端末で実行する。原稿の自動更新や正式な承認は行わない。

- **下書きを検査** は共有契約 1.0.0 を使い、コメントを含む下書きの「【要記入】」を探す。行番号のボタンで原文を開ける。
- **出力と登録期限を照合** は Proof の候補版 1.1.0-rc.1 を使う。原稿には ID と登録期限のある表を用意する。ID は重複不可、最大128行。「書き出し」で HTML、Word（.docx）または印刷用 PDF を生成し、確認するファイルを選んで照合する。出力ファイルは8 MiB以下。下書きと出力それぞれの SHA-256 の先頭12桁が画面に表示される。
- **出力の根拠を表示** で該当する値と位置を確認できる。同じ ID に複数の候補があるときは「出力の候補を表示」で各候補を開ける。「原文の○行目を確認」で下書き側の該当行を開く。Word アプリ自体の起動やセル選択は行わない。
- ID と登録期限の対応を確定できない場合は未検証になる。検査対象は本文の指定された日付だけで、原稿外の ID の有無や紙面全体は目視確認が必要。

## 対応する出力と位置

| Studio の様式 | HTML と Word | PDF |
| --- | --- | --- |
| 一覧表 | 表番号・見出し行を含む行番号・列番号 | ページ番号・同じ高さの見出しやセルを1行と数えた抽出行番号 |
| 行ごとに縦並び | 見出しを含む本文の段落番号 | ページ番号・見出しを含む抽出行番号 |

- HTML は Studio の標準書式と本文構造を確認して読み取る。スタイルの変更やスクリプトの挿入、非表示の欄は未検証となる。選択した HTML はブラウザーで開かない。
- Word は単純な本文の表、または見出しと段落で構成した行に対応する。結合セルや変更履歴付きの文書は未検証となる。
- PDF は Chromium の「PDF に保存」で A4・倍率100%・ヘッダーとフッターなしを選ぶ。本文の文字位置と列の対応を確認する。画像、注釈、重なる文字や読み取れない文字、複数行に折り返した表、別の印刷ドライバーやフォントでは未検証になることがある。OCR は行わない。

## 準備と実行

Studio 本体は Proof なしで動作する。実接続には Python 3.10 以上、Proof の CLI と Python パッケージを同じ仮想環境に用意する。以下は Linux と libseccomp.so.2 を使い、Studio と Proof 0.2.0.dev3 を同じ親ディレクトリに配置し、Studio 直下から起動する例。

```sh
export VICUGNA_PROOF_REPO="$(cd ../vicugna-document-proof && pwd)"
python3 -m venv .venv
. .venv/bin/activate
python3 -m pip install "$VICUGNA_PROOF_REPO[test]"
vicugna-proof --version
npm ci
npm start
```

Windows では Proof の `docs/windows.md` に従って Windows x64 の Python 3.12 仮想環境と既定の WSL2 環境を準備する。Windows の PowerShell でその仮想環境を有効にし、Studio 直下から次を実行する。

```powershell
$env:VICUGNA_PROOF_REPO = (Resolve-Path ..\vicugna-document-proof).Path
python -I -B "$env:VICUGNA_PROOF_REPO\scripts\setup-reader-wsl.py"
vicugna-proof --version
npm ci
npm start
```

起動後に http://127.0.0.1:4173/ を開く。単一 HTML を直接開いた場合、ローカルサーバー経由の検査は利用できない。アプリは同一オリジンのループバック接続に限定して検査を受け付ける。ユーザーの明示操作で下書きと選択ファイルのコピーだけを渡す。照合用コピーを一時ディレクトリに作り、処理後に削除する。ブラウザーから任意のパスやコマンドは受け取らない。

[検査の呼出処理](../apps/studio/proof.mjs) は実行器 0.2.0.dev3 を期待する。旧版に切り替えると、対応する形式と様式が制限される。[欄別照合](../apps/studio/field_check.py) では Proof 提供の検証関数により依頼、対象・規則の指紋、検査器版、状態と終了値を検証する。画面でも依頼 ID と下書き・出力の指紋を照合し、ファイル選び直し時に結果を破棄する。結果は選択時のコピーに対応し、ディスク上のファイルを監視しない。変更後は再選択する。

## S06 の試験記録（Proof 0.2.0.dev3）

Debian GNU/Linux 13、Python 3.12、Node.js 24、Chromium 156 で `npm run test:proof` を実行し、[実接続10件](../tests/proof-live.spec.ts) が成功した。Studio の書き出し画面を操作し、PDF は Chromium の印刷処理を使った。全形式で研修会原稿と出力の同一版、次いで同名の変更版を照合した。

| 試験 | 結果 |
| --- | --- |
| S06-A 一覧表 | HTML・Word は表1の2行3列、PDF は1ページ3行目で EVT-07 の4月12日から4月18日への変更を検出 |
| S06-A 縦並び | HTML・Word は第4段落、PDF は1ページ4行目で同じ変更を検出 |
| S06-A 共通 | 同一版は2件一致。変更版は EVT-08 が4月10日のまま一致し、差異は1件。根拠を開き、原文7行目に移動。下書きは不変 |
| S06-B | Word の結合セル、画像 PDF、非表示やスクリプト付き HTML を未検証と判定。重複 ID のある HTML では該当 ID の2候補を保持し、別の ID は一致 |

Windows 実機、Microsoft Word アプリでの再保存、用紙やフォントを変えた全環境での紙面は未確認。

## 過去の試験記録

Proof 0.2.0.dev2 での再試験結果は [S02 の試験記録](S02.md) を参照。以下は以前の組み合わせでの記録。

[Proof a71302e](https://github.com/TakuMatsumura/vicugna-document-proof/tree/a71302e12ae584196b5b5bc798b85ab49a6585f6) とこのコミットの Studio を使った。Debian GNU/Linux 13、Python 3.12.14、Node.js 24.22.3、Chromium 156、jsonschema 4.26.0、defusedxml 0.7.1、pypdf 6.21.4、補足試験には python-docx 1.2.0 を使用。

| 対象 | 結果 |
| --- | --- |
| 設計資料 | 両側の共有契約18ファイルが一致。両リポジトリの入力点検に成功 |
| [契約試験](../tests/test_proof_contract.py) | 6件成功。固定例、版違い、件数や状態の矛盾、遅れて届く旧応答、UTF-8位置を検証。実 CLI には固定入力4件と研修会原稿の3版を渡した |
| [実接続試験](../tests/proof-live.spec.ts) | ブラウザーから2件成功。未入力印を原文2行目で確認し、修正後に再検査。Studio が書き出した Word を読み直して2行一致を確認 |
| S06-A | 同名の Word の EVT-07 だけを試験コードで変更。原稿7行目の4月12日と、出力の表1・2行目・3列目の4月18日の差異を1件検出した。EVT-08 は4月10日のまま一致。表示版の更新、出力根拠の展開、原文への移動、元ファイルの不変を確認 |
| S06-B | CLI 未導入時は未検証。画像のみの PDF は実 CLI で両行とも未検証。Studio の一覧表 PDF も visual-content で両行とも未検証。停止応答、異なる依頼 ID、別の出力版の後着はブラウザーの模擬応答でも検証。いずれも合格と表示しない |
| [旧デモによる補足](../tests/probe_proof_demo.py) | 4事例。段落形式の DOCX で1件の変更を検出。表形式と画像 PDF は未検証。上記の実 CLI とは別に集計 |

再検証には同じ仮想環境、環境変数、Chromium を使い、Studio のルートで実行する。Playwright は試験用サーバーをポート4174に起動する。

```sh
python3 -B 00_input/check_inputs.py --schema
(cd "$VICUGNA_PROOF_REPO" && python3 -B 00_input/check_inputs.py --schema)
diff -qr 00_input/contracts "$VICUGNA_PROOF_REPO/00_input/contracts"
python3 -B -m unittest discover -s tests -p 'test_proof_contract.py' -v
python3 -B tests/probe_proof_demo.py "$VICUGNA_PROOF_REPO"
npm test
npm run test:proof
```
