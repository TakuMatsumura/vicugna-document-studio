"""Optional Proof 1.1.0-rc.1 adapter, run inside Proof's Python environment."""

import json
import subprocess
import sys
from hashlib import sha256
from pathlib import Path

from vicugna_proof import FIELD_VERSION, __version__
from vicugna_proof.contracts import digest, validate_current, validate_request


def inspect(data, path):
    if FIELD_VERSION != "1.1.0-rc.1" or __version__ != data["engineVersion"]:
        raise ValueError("unsupported-version")
    inputs = [
        {"documentId": "draft", "format": "markdown", "text": data["text"],
         "sourceSha256": sha256(data["text"].encode()).hexdigest()},
        {"documentId": "output", "format": data["format"], "inputRef": "copy",
         "sourceSha256": sha256(path.read_bytes()).hexdigest()},
    ]
    rules = [
        {"code": str(i), "kind": "field-equals", "documentId": "output",
         "label": "登録期限", "type": "date", "referenceId": "draft",
         "rowKey": {"label": "ID", "value": row["id"]}}
        for i, row in enumerate(data["rows"])
    ]
    request = {
        "requestId": data["requestId"], "contractVersion": FIELD_VERSION,
        "inputs": inputs, "inputSetSha256": digest(inputs),
        "rules": rules, "rulesSha256": digest(rules),
    }
    validate_request(request)
    process = subprocess.run(
        [sys.executable, "-I", "-B", "-X", "utf8", "-m", "vicugna_proof",
         "check", "--stdin", "--input", f"copy={path}"],
        input=json.dumps(request, ensure_ascii=False).encode(), timeout=22 if sys.platform == "win32" else 9,
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=False,
    )
    result = json.loads(process.stdout)
    if sha256(path.read_bytes()).hexdigest() != inputs[1]["sourceSha256"]:
        raise ValueError("source-changed")
    validate_current(request, result, engine_version=__version__, exit_code=process.returncode)
    if result["status"] == "failed":
        raise ValueError("failed")
    rows = []
    for group in ("findings", "unverified", "matches"):
        for item in result[group]:
            row = data["rows"][int(item["code"])]
            if group == "unverified":
                rows.append({
                    "id": row["id"], "status": group, "reason": item["reason"],
                    "line": row["line"], "reference": row["value"],
                    "candidates": item["candidates"] if item["side"] == "target" else [],
                })
                continue
            ref = item["reference"]
            loc = ref["location"]
            if (loc["startByte"], loc["endByte"], loc["line"], ref["value"]) != (
                row["startByte"], row["endByte"], row["line"], row["value"]
            ):
                raise ValueError("reference-mismatch")
            cell = item["actual"]["location"]
            rows.append({
                "id": row["id"], "status": group, "line": loc["line"],
                "reference": ref["value"], "actual": item["actual"]["value"], "cell": cell,
            })
    return {"requestId": request["requestId"], "engineVersion": __version__,
            "sourceSha256": inputs[0]["sourceSha256"],
            "outputSha256": inputs[1]["sourceSha256"], "rows": rows}


if __name__ == "__main__":
    print(json.dumps(inspect(json.load(sys.stdin.buffer), Path(sys.argv[1]))))
