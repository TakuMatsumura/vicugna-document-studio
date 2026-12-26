# Studio と Proof の連動試験

Studio で原稿を開き「Proof で検査」を選ぶ。検査はこの端末で実行する。原稿の自動更新や正式な承認は行わない。

[S05・S06 の試験結果とリリース判定](release-check.md) に、列の選択と出力版の確認を含む再試験の手順と結果を記載した。

- **下書きを検査** は共有契約 1.0.0 を使い、コメントを含む下書きの「【要記入】」を探す。行番号のボタンで原文を開ける。
- **出力と登録期限を照合** は Proof の候補版 1.1.0-rc.1 を使う。原稿には ID と登録期限のある表を用意する。ID は重複不可、最大128行。「書き出し」で HTML、Word（.docx）または印刷用 PDF を生成し、確認するファイルを選んで照合する。出力ファイルは8 MiB以下。下書きと出力それぞれの SHA-256 の先頭12桁が画面に表示される。
- **出力の根拠を表示** で該当する値と位置を確認できる。同じ ID に複数の候補があるときは「出力の候補を表示」で各候補を開ける。「原文の○行目を確認」で下書き側の該当行を開く。Word アプリ自体の起動やセル選択は行わない。
- 結果が3件以上なら「差異」「未検証」「一致」で絞り込める。行 ID の一部を入力してさらに絞り込むこともできる。検索時は英字の大文字・小文字を区別しない。照合の判定や件数は変わらない。
- ID と登録期限の対応を確定できない場合は未検証になる。検査対象は本文の指定された日付だけで、原稿外の ID の有無や紙面全体は目視確認が必要。

## 書き出したファイルを選び直すとき

「書き出し」で出力する列を選ぶ。認識した表のうち、同じ名前の列すべてに適用する。本文は残り、選んだ列がない表は省く。登録期限の照合には ID と登録期限の両方が必要になる。

ブラウザーは直近の HTML または Word 1件について、書き出し時の下書きとファイルの SHA-256、ファイル名、形式、様式、除外した列、変換器の版をメモリーに保持する。原稿を開き直すかページを再読み込みすると記録は消える。ダウンロードの完了は保存先で確認する。

同じ形式でファイル名または指紋が一致する場合、照合結果の「書き出し時の版を確認」で元の情報を開ける。保存し直すだけでもファイル全体の指紋は変わり得る。登録期限が同じかは各行の結果で確認する。下書きだけが変わった場合も別に表示する。ブラウザーで印刷する PDF は保存時のデータを取得できないため、照合用に選択した時点で指紋を計算する。

## 対応する出力と位置

| Studio の様式 | HTML と Word | PDF |
| --- | --- | --- |
| 一覧表 | 表番号・見出し行を含む行番号・列番号 | ページ番号・同じ高さの見出しやセルを1行と数えた抽出行番号 |
| 行ごとに縦並び | 見出しを含む本文の段落番号 | ページ番号・見出しを含む抽出行番号 |

- HTML は Studio の標準書式と本文構造を確認して読み取る。スタイルの変更やスクリプトの挿入、非表示の欄は未検証となる。選択した HTML はブラウザーで開かない。
- Word は本文の表、または見出しと段落で構成した行に対応する。再保存で日付が複数の文字列に分かれ、間に校正用の印、ブックマークや自動改ページの記録が入っても読み取れる。縦並びの ID 見出しは段落スタイルが示す見出しレベルも確認する。結合セル、変更履歴や非表示文字、外部参照、書式の解釈が曖昧な文書は未検証となる。
- PDF は Chromium の「PDF に保存」で A4・倍率100%・ヘッダーとフッターなしを選ぶ。上限は64ページ。一覧表は罫線と文字の位置からセル内の折り返しをまとめ、改ページ時は同じ列見出しの繰り返しを確認する。縦並びでは、同じ文字ブロック内で続く折り返しや、隣のページに続く同じ ID の項目を照合できる。後者には、項目名と順序が同じで1ページに収まる別の行が必要。根拠には登録期限があるページと抽出行を示す。
- 表の途中で見出しが変わる、罫線や文字が重なる、値の続きがどの行に属するか判別できない場合は未検証となる。画像や注釈のある PDF、別の印刷ドライバーやフォントによる出力も未検証になることがある。OCR は行わない。

## Editor rc.6 との連携

Editor の Windows 統合版には Studio の共通編集部品と固定版の Proof を同梱する。Studio 単体の開発時には、信頼するホスト側で `VICUGNA_PROOF_PYTHON` に Python の絶対パスを設定すると、原稿と出力の両方の検査で同じ Python の `-m vicugna_proof` を使う。Windows の場合は Editor のインストール先にある `python\python.exe` を指定できる。設定した実行ファイルが使えなくても別の Python を検索しない。文書やブラウザーから実行先は指定できない。

## 準備と実行

Studio 本体は Proof なしで動作する。実接続には Python 3.10 以上、Proof の CLI と Python パッケージを同じ仮想環境に用意する。以下は Linux と libseccomp.so.2 を使い、Studio と Proof 0.2.0.dev4 を同じ親ディレクトリに配置し、Studio 直下から起動する例。

```sh
export VICUGNA_PROOF_REPO="$(cd ../vicugna-document-proof && pwd)"
python3 -m venv .venv
. .venv/bin/activate
python3 -m pip install "$VICUGNA_PROOF_REPO[test]"
export VICUGNA_PROOF_PYTHON="$PWD/.venv/bin/python"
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

[検査の呼出処理](../apps/studio/proof.mjs) は実行器 0.2.0.dev4 を期待する。旧版に切り替えると、対応する形式と様式が制限される。[欄別照合](../apps/studio/field_check.py) では Proof 提供の検証関数により依頼、対象・規則の指紋、検査器版、状態と終了値を検証する。画面でも依頼 ID と下書き・出力の指紋を照合し、ファイル選び直し時に結果と絞り込みを破棄する。結果は選択時のコピーに対応し、ディスク上のファイルを監視しない。変更後は再選択する。

## 以前の S06 の再保存・複数ページ試験（Proof 0.2.0.dev4）

Debian GNU/Linux 13、Python 3.12.14、Node.js 24.22.3、Chromium 156、LibreOfficeDev 26.8.0.0.alpha0 で合成原稿を使用した。下記の手順は Studio 直下で Proof の仮想環境と `VICUGNA_PROOF_REPO` を設定して実行する。`VICUGNA_SOFFICE` に実行ファイルを指定すると、通常の14件に Writer での再保存2件を追加する。試験用の一時ディレクトリと独立したユーザープロファイルを使い、処理後に削除する。

```sh
python3 -B 00_input/check_inputs.py --schema
diff -qr 00_input/contracts "$VICUGNA_PROOF_REPO/00_input/contracts"
python3 -B -m unittest discover -s tests -p 'test_proof_contract.py' -v
npm test
VICUGNA_SOFFICE="$(command -v soffice)" npm run test:proof
```

入力点検に合格し、共有契約に差分なし。契約試験6件、部品18件、ブラウザー操作21件、[Proof 実接続16件](../tests/proof-live.spec.ts)が成功した。

| 試験 | 結果 |
| --- | --- |
| Word 再保存時の構造を模した DOCX | Studio の一覧表・縦並びに日付の分割、校正用の印、ブックマークと自動改ページの記録を追加。縦並びの ID は見出しスタイルで指定した。両様式とも EVT-07 の4月12日と18日の差異だけを検出。変更履歴付きの版は両行とも未検証 |
| Microsoft Open XML SDK 3.3.0 | 見出しセルの網かけに必須の `w:val="clear"` を設定。Editor の `npm run test:openxml` で Studio の両様式の同一版と変更版を Office 2019 の規格で検証。SDK での保存前後ともエラー0件、保存後も指定行の一致と差異を検出 |
| Writer で再保存した DOCX | 一覧表は表1の2行3列、縦並びは第4段落で EVT-07 の差異を検出し、EVT-08 は4月10日で一致 |
| 一覧表 PDF | 42行中14行に長い会場名を設定。表の折り返しと見出しの再掲を含む全3ページで41件一致。EVT-42 の差異は3ページ3行目 |
| 縦並び PDF | 同じ原稿を全6ページに印刷。EVT-42 の見出しは5ページ、登録期限は6ページ1行目。41件一致、差異1件。両 PDF で差異と行 ID の絞り込み、根拠の展開、原文46行目への移動、下書きの不変を確認 |
| 不正な結果と再選択 | 模擬応答で65ページ目や33候補を含む結果の表示を拒否。同名のファイルを選び直すと以前の絞り込みと根拠が消えることを確認 |

Microsoft Word 本体による再保存と Windows 実機の操作はこの環境で未確認。Word の構造を模した試験と、別アプリである Writer の実保存を分けて記録した。フォントや印刷設定によって改ページの位置は変わり得る。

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
