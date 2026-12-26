# S05・S06 の実結合とリリース判定

**今回の環境での限定試用は可。一般公開は保留。** Debian のブラウザー版で、合成原稿の編集から出力、実際の Proof との照合までを確認した。Windows と Ubuntu の実機、日本語 IME、Microsoft Word での確認は残っている。検査結果は指定された登録期限に限る。文書全体の承認や紙面の確認は人が行う。

## 検証した版と環境

- Studio は `c55d5bfc57f1d43da45722b7cb7845f395e8ae5e` に本記録と同じコミットの変更を加えた版。Proof は [bc9087b](https://github.com/TakuMatsumura/vicugna-document-proof/commit/bc9087bad22e78737bddba023c5903fb3612f21b)（0.2.0.dev4）。共有契約 1.0.0 と Proof の欄別照合 1.1.0-rc.1 を使用した。
- Debian GNU/Linux 13、Node.js 24.22.3、Python 3.12.14、Chromium 156.0.8078.79、LibreOfficeDev Writer 26.8.0.0.alpha0、Poppler 25.03.0、PyMuPDF 1.26.6。日本語は Noto Sans CJK JP、絵文字は Noto Color Emoji を使用した。
- 両リポジトリで入力資料とスキーマの検査に成功し、共有契約の差分はなかった。[受入条件](../00_input/03_acceptance.md) と [研修会の合成原稿](../00_input/fixtures/workshop.json) は変更していない。

## 修正と再試験

| 項目 | 観察した結果 |
| --- | --- |
| S05-A | 同じ下書きから一覧表と縦並びの HTML、DOCX、Chromium 印刷 PDF を生成。6件の出力後も下書きは BOM と CRLF を含めて元のバイト列と一致した。会場列だけを除外した別の3件でも両行の期限が一致し、会場名は残らなかった。 |
| S05-B | 6件とも必須語と行ごとの日付を確認した。HTML 全体、DOCX 内の全ファイル、PDF の抽出本文・属性・注釈・添付を点検し、除外語や埋め込んだ原稿は見つからなかった。Writer で日本語と絵文字を含む見出しの日本語が消える現象を再現し、DOCX の東アジア用書体を Noto Sans CJK JP に変更。修正後に6件の画面と紙面を目視し、見出し、文字の収まり、行の対応と意図しない改ページがないことを確認した。 |
| S06-A | 生成した DOCX の EVT-07 だけを試験コードで4月12日から18日に変更。同じファイル名でも変更を識別し、原稿7行目と出力の表1・2行目・3列目を示した。EVT-08 は4月10日のまま一致し、原稿は不変。Writer で実際に再保存した両様式と、42行の複数ページ PDF でも各1件の差異を検出した。 |
| S06-B | 検査器の実行先が存在しない場合と画像だけの PDF を別々に試験し、いずれも未検証。過去の依頼、異なる出力版、未記入印の欠落と重複、日付と判定が矛盾する応答はブラウザー試験で模擬した。修正前に検出できなかった未記入印の欠落と日付の矛盾を含め、修正後は誤った合格表示がなかった。 |

## 試験の内訳

| 実行対象 | 成功件数 |
| --- | ---: |
| Studio の編集・出力・契約部品 | 21 |
| Studio のブラウザー操作（模擬応答と入力イベントを含む） | 22 |
| ブラウザーから Proof 実行器への接続 | 18 |
| Writer の DOCX 印刷結果の抽出検査 | 2 |
| Studio 側の Python 契約試験 | 6 |
| Proof 側の自動試験 | 83 |
| Proof 側からの Studio 統合試験 | 9 |
| **合計** | **161** |

失敗は0件。目視確認、入力点検、別ディレクトリに導入した編集部品 0.1.2 のホスト試験は合計に含めていない。

## 再現手順

両リポジトリを同じ親ディレクトリに置き、Studio 直下で実行する。Chromium、Writer、Poppler、日本語・絵文字フォントと Proof 用の libseccomp を用意する。Writer と pdftotext の両方を設定すると `test:proof` は実接続18件と印刷検査2件を実行する。

```sh
export VICUGNA_PROOF_REPO="$(cd ../vicugna-document-proof && pwd)"
python3 -m venv "$VICUGNA_PROOF_REPO/.venv"
. "$VICUGNA_PROOF_REPO/.venv/bin/activate"
python3 -m pip install -e "$VICUGNA_PROOF_REPO[test]"
export VICUGNA_PROOF_PYTHON="$VICUGNA_PROOF_REPO/.venv/bin/python"
export VICUGNA_SOFFICE="$(command -v soffice)"
export VICUGNA_PDFTOTEXT="$(command -v pdftotext)"
npm ci
python3 -B 00_input/check_inputs.py --schema
(cd "$VICUGNA_PROOF_REPO" && python3 -B 00_input/check_inputs.py --schema)
diff -qr 00_input/contracts "$VICUGNA_PROOF_REPO/00_input/contracts"
npm test
npm run test:proof
python3 -B -m unittest discover -s tests -p test_proof_contract.py -v
(cd "$VICUGNA_PROOF_REPO" && python3 -B -m unittest discover -v)
python3 -I -B "$VICUGNA_PROOF_REPO/integration/studio.py" . --proof "$(command -v vicugna-proof)"
```

## 一般公開前の確認

- **Windows で未実施**　[Windows の準備](proof-integration.md#準備と実行)に従い、WSL2 経由で両様式を照合する。Microsoft Word で表示し、EVT-07 だけを変更して再保存後、差異1件と根拠位置を確認する。Noto Sans CJK JP がない環境での代替書体にも注意する。
- **Ubuntu で未実施**　上記の試験を実行し、6件の出力を目視する。Windows と別に結果を残す。
- **実 IME は両 OS で未実施**　各 OS の日本語 IME で日付を変換し、確定キーでは変更要求が0件、明示的な反映で1件になることを確認する。Chromium の変換イベント試験だけを今回の集計に入れた。
- **版の確認範囲**　記録するのは同一画面で直近に生成した HTML または DOCX 1件。印刷 PDF の指紋はファイル選択時点のもの。出力の編集後は再選択して照合する。詳しくは[照合手順](proof-integration.md)を参照。
