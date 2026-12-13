"""T-10 deployed E2E check against the real API (synthetic data only).

Flow: health list -> create case/person -> presign -> PUT synthetic PNG
-> confirm (SHA-256) -> wait for async mock analysis -> create PM the
same way -> deterministic comparison -> fetch it back -> CORS preflight.
No Bedrock is invoked (worker runs ANALYSIS_MODE=mock).

Note: the PM object uses the same synthetic chart with one appended
byte so the duplicate-content guard (same SHA-256 in a case) does not
reject the second upload; the mock provider does not decode images.

Usage: python validation/e2e_deploy_check.py
Requires: boto3 available + AWS profile dental-id-ia credentials.
"""

import hashlib
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import boto3

PROFILE = "dental-id-ia"
REGION = "us-east-2"
STACK = "dental-id-ia"
IMAGE_PATH = Path("validation/synthetic-dental-chart.png")
ORIGIN = "http://127.0.0.1:5173"


def http(method, url, body=None, headers=None, raw=False):
    data = None
    hdrs = dict(headers or {})
    if body is not None:
        data = body if raw or isinstance(body, (bytes, bytearray)) else json.dumps(body).encode()
        if not raw:
            hdrs.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data, method=method, headers=hdrs)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            payload = resp.read()
            return resp.status, dict(resp.headers), json.loads(payload) if payload else {}
    except urllib.error.HTTPError as exc:
        payload = exc.read()
        try:
            parsed = json.loads(payload) if payload else {}
        except json.JSONDecodeError:
            parsed = {"raw": payload[:200].decode("utf-8", "replace")}
        return exc.code, dict(exc.headers), parsed


def api_base() -> str:
    session = boto3.Session(profile_name=PROFILE, region_name=REGION)
    cf = session.client("cloudformation")
    outputs = {
        o["OutputKey"]: o["OutputValue"]
        for o in cf.describe_stacks(StackName=STACK)["Stacks"][0]["Outputs"]
    }
    return f"https://{outputs['HttpApiId']}.execute-api.{REGION}.amazonaws.com/Prod"


def find_or_create_case(base):
    status, _, body = http("GET", f"{base}/cases?limit=50")
    assert status == 200, (status, body)
    for case in body.get("items", []):
        if case["caseReference"] == "T10-E2E-001":
            return case["caseId"]
    status, _, body = http(
        "POST",
        f"{base}/cases",
        {"caseReference": "T10-E2E-001", "description": "Sintetico E2E T-10 (mock, sin datos reales)"},
    )
    assert status == 201, (status, body)
    return body["caseId"]


def find_or_create_person(base, case_id):
    path = f"{base}/cases/{case_id}/persons"
    status, _, body = http("GET", path)
    assert status == 200, (status, body)
    for person in body.get("items", []):
        if person["displayReference"] == "AM-T10-001":
            return person["personId"]
    status, _, body = http("POST", path, {"displayReference": "AM-T10-001"})
    assert status == 201, (status, body)
    return body["personId"]


def upload_record(base, case_id, record_type, person_id, file_name, data):
    sha = hashlib.sha256(data).hexdigest()
    payload = {
        "recordType": record_type,
        "originalFileName": file_name,
        "contentType": "image/png",
        "sizeBytes": len(data),
    }
    if person_id:
        payload["personId"] = person_id
    status, _, body = http("POST", f"{base}/cases/{case_id}/records/presign", payload)
    assert status == 201, (status, body)
    record_id, upload_url = body["recordId"], body["uploadUrl"]

    status, _, body = http(
        "PUT", upload_url, body=data, headers={"Content-Type": "image/png"}, raw=True
    )
    assert status in (200, 204), (status, body)

    status, _, body = http(
        "POST",
        f"{base}/cases/{case_id}/records/{record_id}/confirm",
        {"sha256": sha},
    )
    assert status == 200, (status, body)
    assert body["status"] == "UPLOADED" and body["sha256"] == sha, body
    return record_id


def wait_analyzed(base, case_id, record_id):
    deadline = time.time() + 60
    triggered = False
    while time.time() < deadline:
        status, _, body = http("GET", f"{base}/cases/{case_id}/records/{record_id}")
        assert status == 200, (status, body)
        if body["status"] == "ANALYZED":
            return body
        if body["status"] == "FAILED":
            raise AssertionError(f"record analysis FAILED: {body}")
        if not triggered:
            triggered = True
            http("POST", f"{base}/cases/{case_id}/records/{record_id}/analyze", {})
        time.sleep(3)
    raise AssertionError("timeout waiting for ANALYZED status")


def main():
    base = api_base()
    print(f"API base: {base}")
    # Unique trailing bytes per run: distinct SHA-256 vs duplicate guard
    # on re-runs (the mock provider does not decode the image).
    am_bytes = IMAGE_PATH.read_bytes() + f"\nrun-{time.time_ns()}".encode()
    pm_bytes = am_bytes + b"\nPM"

    case_id = find_or_create_case(base)
    person_id = find_or_create_person(base, case_id)
    am_id = upload_record(base, case_id, "ANTE_MORTEM", person_id, "t10-am.png", am_bytes)
    print(f"AM record UPLOADED: {am_id}")
    pm_id = upload_record(base, case_id, "POST_MORTEM", None, "t10-pm.png", pm_bytes)
    print(f"PM record UPLOADED: {pm_id}")

    wait_analyzed(base, case_id, am_id)
    print("AM record ANALYZED (worker mock)")
    wait_analyzed(base, case_id, pm_id)
    print("PM record ANALYZED (worker mock)")

    status, _, comparison = http(
        "POST",
        f"{base}/cases/{case_id}/comparisons",
        {"anteMortemRecordId": am_id, "postMortemRecordId": pm_id},
    )
    assert status == 201, (status, comparison)
    assert comparison["counts"]["concordant"] >= 1, comparison["counts"]
    print(f"Comparison created: {comparison['comparisonId']} counts={comparison['counts']}")

    status, _, fetched = http(
        "GET", f"{base}/cases/{case_id}/comparisons/{comparison['comparisonId']}"
    )
    assert status == 200 and fetched["comparisonId"] == comparison["comparisonId"]

    status, headers, _ = http(
        "OPTIONS", f"{base}/cases", headers={"Origin": ORIGIN, "Access-Control-Request-Method": "GET"}
    )
    acao = headers.get("Access-Control-Allow-Origin") or headers.get("access-control-allow-origin")
    assert status in (200, 204) and acao == ORIGIN, (status, headers)
    print(f"CORS preflight OK ({acao})")
    print("E2E DEPLOY CHECK PASSED")


if __name__ == "__main__":
    main()
