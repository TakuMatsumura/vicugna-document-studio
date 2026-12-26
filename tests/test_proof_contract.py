"""Cross-check two design snapshots. Only the live test invokes vicugna-proof."""

import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import unittest

STUDIO = Path(__file__).resolve().parents[1] / "00_input"
# Status, checked pairs, findings, unverified documents, error, expected CLI exit.
CASES = {
    "clean": ("clean", 1, 0, 0, None, 0),
    "findings": ("findings", 1, 1, 0, None, 1),
    "failed": ("failed", 0, 0, 0, "rules-digest-mismatch", 2),
    "unavailable": ("failed", 0, 0, 0, "engine-unavailable", 3),
    "unverified": ("unverified", 1, 1, 1, None, 3),
}


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def digest(items):
    return sha(json.dumps(items, ensure_ascii=False, sort_keys=True, separators=(",", ":")))


def workshop_cases():
    sample = read(STUDIO / "fixtures/workshop.json")
    literal = sample["edit"]["replacement"]
    rules = [{"code": "DOC001", "kind": "forbidden-literal", "literal": literal}]
    for name, source, expected in (
        ("before", sample["before"], "clean"),
        ("after", sample["expected"]["after"], "findings"),
        ("external", sample["external"], "clean"),
    ):
        inputs = [{"documentId": "workshop", "format": "markdown",
                   "text": source, "sourceSha256": sha(source)}]
        yield {
            "contractVersion": "1.0.0", "requestId": "workshop-" + name,
            "inputs": inputs, "inputSetSha256": digest(inputs),
            "rules": rules, "rulesSha256": digest(rules),
        }, expected


class ProofContract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        repo = os.environ.get("VICUGNA_PROOF_REPO")
        if not repo:
            raise unittest.SkipTest("Set VICUGNA_PROOF_REPO to the Proof checkout")
        from jsonschema import Draft202012Validator

        cls.proof = Path(repo).resolve() / "00_input"
        if cls.proof == STUDIO or not (cls.proof / "fixtures/criteria.json").is_file():
            raise ValueError("Expected a separate vicugna-document-proof checkout")
        cls.requests = Draft202012Validator(read(cls.proof / "contracts/CheckRequest.schema.json"))
        cls.results = Draft202012Validator(read(STUDIO / "contracts/CheckResult.schema.json"))

    def request(self, name):
        return read(STUDIO / "contracts/examples" / f"{name}.request.json")

    def result(self, name):
        return read(self.proof / "contracts/examples" / f"{name}.result.json")

    def check_pair(self, request, result, name, *, engine=None):
        self.requests.validate(request)
        self.results.validate(result)
        for key in ("contractVersion", "requestId", "inputSetSha256", "rulesSha256"):
            self.assertEqual(result[key], request[key], key)
        if engine is not None:
            self.assertEqual(result["engineVersion"], engine, "engineVersion")
        self.assertEqual(request["inputSetSha256"], digest(request["inputs"]))
        self.assertEqual(request["rulesSha256"] != digest(request["rules"]), name == "failed")
        for doc in request["inputs"]:
            if "text" in doc:
                self.assertEqual(doc["sourceSha256"], sha(doc["text"]))
        self.assertEqual(
            (result["status"], result["checkedCount"], len(result["findings"]),
             len(result["unverified"]), result.get("error")), CASES[name][:5],
        )
        if result["unverified"]:
            self.assertEqual(result["unverified"][0]["documentId"], request["inputs"][1]["documentId"])
        # These cases have a single text input and a single, unique literal hit.
        for item in result["findings"]:
            doc, rule = request["inputs"][0], request["rules"][0]
            self.assertEqual((item["documentId"], item["code"]), (doc["documentId"], rule["code"]))
            literal = rule["literal"].encode()
            start = doc["text"].encode().index(literal)
            loc = item["location"]
            self.assertEqual((loc["kind"], loc["startByte"], loc["endByte"]),
                             ("utf8-range", start, start + len(literal)))

    def test_studio_requests_and_proof_responses(self):
        for name in CASES:
            with self.subTest(case=name):
                self.check_pair(self.request(name), self.result(name), name)

    def test_invalid_contracts(self):
        request, result = self.request("clean"), self.result("clean")
        for validator, payload in ((self.requests, request), (self.results, result)):
            for change in ({"contractVersion": "2.0.0"}, {"requestId": 7}):
                self.assertFalse(validator.is_valid(payload | change))
            self.assertFalse(validator.is_valid({k: v for k, v in payload.items() if k != "requestId"}))
        self.assertFalse(self.results.is_valid(result | {"checkedCount": 0}))
        self.assertFalse(self.results.is_valid(self.result("unverified") | {"status": "clean"}))

    def test_mispaired_or_inconsistent_responses(self):
        request, result = self.request("clean"), self.result("clean")
        for change in ({"requestId": "older"}, {"inputSetSha256": "a" * 64},
                       {"rulesSha256": "b" * 64}, {"engineVersion": "older"},
                       {"checkedCount": 2}):
            with self.subTest(field=next(iter(change))):
                altered = result | change
                self.results.validate(altered)  # Schema alone allows the mismatch.
                with self.assertRaises(AssertionError):
                    self.check_pair(request, altered, "clean", engine=result["engineVersion"])
        shifted = self.result("findings")
        shifted["findings"][0]["location"]["startByte"] += 1
        self.results.validate(shifted)
        with self.assertRaises(AssertionError):
            self.check_pair(self.request("findings"), shifted, "findings")

    def test_late_clean_example_against_current_request(self):
        current = self.request("findings")
        self.check_pair(current, self.result("findings"), "findings")
        with self.assertRaisesRegex(AssertionError, "requestId"):
            self.check_pair(current, self.result("clean"), "clean")

    def test_workshop_request_versions(self):
        versions = list(workshop_cases())
        for request, _ in versions:
            self.requests.validate(request)
        self.assertEqual(len({req["inputSetSha256"] for req, _ in versions}), 3)
        self.assertEqual(len({req["rulesSha256"] for req, _ in versions}), 1)
        expected = read(STUDIO / "fixtures/workshop.json")["expected"]
        for (request, _), key in zip(versions, ("beforeSha256", "afterSha256")):
            self.assertEqual(request["inputs"][0]["sourceSha256"], expected[key])

    @unittest.skipUnless(shutil.which("vicugna-proof"), "vicugna-proof CLI not installed")
    def test_live_proof_cli(self):
        # A running engine cannot be expected to replay the unavailable example.
        cases = [(self.request(k), k) for k in CASES if k != "unavailable"]
        for request, name in cases + list(workshop_cases()):
            with self.subTest(request=request["requestId"]):
                run = subprocess.run(
                    ["vicugna-proof", "check", "--stdin"], timeout=10, capture_output=True,
                    input=json.dumps(request, ensure_ascii=False).encode("utf-8"),
                )
                self.assertEqual(run.returncode, CASES[name][-1])
                self.check_pair(request, json.loads(run.stdout.decode("utf-8")), name)
