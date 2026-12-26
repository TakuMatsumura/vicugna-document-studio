"""補足試験。信頼する Proof の旧 PoC と合成資料のみを使う。製品接続試験とは別。"""
import argparse
import json
import re
import runpy
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

from docx import Document

FIXTURE = Path(__file__).resolve().parents[1] / "00_input/fixtures/workshop.json"
# 出力や検査器から独立した照合基準。
REFERENCE = {"EVT-07": "2027-04-12", "EVT-08": "2027-04-10"}


def check(condition, reason):
    if not condition:
        raise AssertionError(reason)


def deadlines(source):
    pairs = re.findall(r"^\| (EVT-0[78]) \| [^|\r\n]+ \| ([^|\r\n]+) \|\r?$", source, re.M)
    check(len(pairs) == 2 and dict(pairs).keys() == REFERENCE.keys(), "行IDまたは期限の不備")
    return dict(pairs)


def probe(proof, tmp):
    demo = proof / "00_input/reference/document-check"
    audit = runpy.run_path(str(demo / "check.py"))["audit"]
    fixture = json.loads(FIXTURE.read_bytes())
    source = tmp / "after.md"
    source.write_bytes(fixture["expected"]["after"].encode("utf-8"))
    check(sha256(source.read_bytes()).hexdigest() == fixture["expected"]["afterSha256"], "原稿の版")
    initial = deadlines(source.read_bytes().decode("utf-8"))
    external = deadlines(fixture["external"])
    check(external == {**initial, "EVT-07": "2027年4月18日"}, "変更対象の不備")

    reference, rules = tmp / "reference.json", tmp / "rules.json"
    reference.write_text(json.dumps(REFERENCE), encoding="utf-8")
    labels = {key: f"{key} 登録期限" for key in REFERENCE}
    rules.write_text(json.dumps({"fields": dict.fromkeys(REFERENCE, "date"),
                                 "labels": {"出力": labels}, "markers": []}), encoding="utf-8")
    before, edited, tabular = (tmp / f"{name}.docx" for name in ("before", "edited", "table"))
    paragraphs, table_doc = Document(), Document()
    paragraphs.add_heading("研修会", 1)
    table = table_doc.add_table(rows=0, cols=2)
    for key, label in labels.items():
        paragraphs.add_paragraph(f"{label}：{initial[key]}")
        left, right = table.add_row().cells
        left.text, right.text = label, initial[key]
    paragraphs.save(before)
    table_doc.save(tabular)
    modified = Document(before)
    modified.paragraphs[1].text = f"{labels['EVT-07']}：{external['EVT-07']}"
    modified.save(edited)

    scan = demo / "fixtures/scan.pdf"
    files = (FIXTURE, source, reference, rules, before, edited, tabular, scan)
    hashes = {path: sha256(path.read_bytes()).hexdigest() for path in files}
    check(hashes[before] != hashes[edited], "出力版の区別")
    for path, expected in [(before, ["一致", "一致"]), (edited, ["差異", "一致"]),
                           (tabular, ["未検証"] * 2), (scan, ["未検証"] * 2)]:
        report = audit(reference, {"出力": path}, rules)
        checks = report["checks"]
        check(report["files"]["出力"]["sha256"] == hashes[path], "検査対象の版")
        check(report["reference_sha256"] == hashes[reference] and
              report["rules_sha256"] == hashes[rules], "基準と規則の版")
        check(report["result"] == ("指定項目一致" if path == before else "要確認"), "総合判定")
        check([r["field"] for r in checks] == list(REFERENCE), "検査項目")
        check([r["status"] for r in checks] == expected, path.name)
        if path in (before, edited):
            values = initial if path == before else external
            for number, row in enumerate(checks, 2):
                check(row["matches"] == [{"where": f"本文{number}段落", "raw": values[row["field"]]}],
                      "本文段落と値")
        else:
            check(all(r["reason"] == "抽出不能または未対応" for r in checks), "未検証の理由")
        print(path.name, *expected)
    check(all(sha256(path.read_bytes()).hexdigest() == digest for path, digest in hashes.items()),
          "照合で原稿・出力・試験資料が変化")
    print("OK 旧PoC補足試験。EVT-07 本文2段落 4月12日→18日。照合前後の各SHA-256は不変。")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("proof", type=Path, help="信頼できる vicugna-document-proof のルート")
    with TemporaryDirectory() as directory:
        probe(parser.parse_args().proof, Path(directory))
