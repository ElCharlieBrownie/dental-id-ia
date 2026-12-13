"""Minimal authorized Bedrock smoke test for Dental ID AI (T-00 closure).

Performs exactly ONE Converse invocation (no retries) against
amazon.nova-lite-v1:0 in us-east-2 using the dental-id-ia AWS profile and a
local synthetic image (never uploaded to S3). Validates the model output
with a minimal temporary Pydantic schema mirroring docs/spec/design.md 7.1.

Usage:
  python bedrock_minimal_test.py --dry-run   # builds request, no AWS call
  python bedrock_minimal_test.py             # the single real invocation
"""

import argparse
import json
import re
import time
from datetime import datetime, timezone
from enum import Enum
from pathlib import Path

import boto3
from botocore.config import Config
from pydantic import BaseModel, ConfigDict, Field, model_validator

PROFILE = "dental-id-ia"
REGION = "us-east-2"
MODEL_ID = "amazon.nova-lite-v1:0"
MAX_TOKENS = 2048
PRICE_INPUT_PER_1K = 0.00006  # USD, Pricing API us-east-2 (validation-log.md)
PRICE_OUTPUT_PER_1K = 0.00024

PROMPT = """\
You are describing a synthetic dental arch diagram created for software \
testing. It is NOT a real patient radiograph or clinical record.

Describe ONLY features that are visibly observable in the image. Do not \
diagnose, do not infer clinical history, and do not invent features.

For each permanent FDI tooth that you can actually observe (codes 11-48):
- presence: PRESENT if the tooth is drawn/visible, ABSENT only if its \
position clearly shows no tooth, UNKNOWN if you cannot tell.
- restorationVisible / crownVisible / endodonticTreatmentVisible: true or \
false only if clearly observable, otherwise null.
- confidence in THIS observation: HIGH, MEDIUM or LOW.
- note: one short phrase about what you observed.

Teeth you cannot observe must be OMITTED from the list (omitted means \
not assessable, never absent). Express uncertainty explicitly.

Also report the overall image quality (GOOD, LIMITED, POOR or \
NOT_ASSESSABLE) and any limitations of this analysis.

Return ONLY a JSON object with exactly this shape and no other text:
{"imageQuality": {"level": "LIMITED", "limitations": ["..."]},
 "findings": [{"fdiCode": "11", "presence": "PRESENT",
   "restorationVisible": false, "crownVisible": null,
   "endodonticTreatmentVisible": null, "confidence": "MEDIUM",
   "note": "short observable note"}]}
"""


class Presence(str, Enum):
    PRESENT = "PRESENT"
    ABSENT = "ABSENT"
    UNKNOWN = "UNKNOWN"


class Confidence(str, Enum):
    HIGH = "HIGH"
    MEDIUM = "MEDIUM"
    LOW = "LOW"


class QualityLevel(str, Enum):
    GOOD = "GOOD"
    LIMITED = "LIMITED"
    POOR = "POOR"
    NOT_ASSESSABLE = "NOT_ASSESSABLE"


class Finding(BaseModel):
    model_config = ConfigDict(extra="forbid")

    fdi_code: str = Field(pattern=r"^[1-4][1-8]$", alias="fdiCode")
    presence: Presence
    restoration_visible: bool | None = Field(alias="restorationVisible")
    crown_visible: bool | None = Field(alias="crownVisible")
    endodontic_treatment_visible: bool | None = Field(alias="endodonticTreatmentVisible")
    confidence: Confidence
    note: str = Field(max_length=200)


class ImageQuality(BaseModel):
    model_config = ConfigDict(extra="forbid")

    level: QualityLevel
    limitations: list[str] = Field(max_length=10)


class AnalysisOutput(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    image_quality: ImageQuality = Field(alias="imageQuality")
    findings: list[Finding]

    @model_validator(mode="after")
    def _no_duplicate_fdi(self):
        codes = [f.fdi_code for f in self.findings]
        if len(codes) != len(set(codes)):
            raise ValueError("duplicate fdiCode values")
        return self


def build_request(image_bytes: bytes) -> dict:
    return {
        "modelId": MODEL_ID,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"image": {"format": "png", "source": {"bytes": image_bytes}}},
                    {"text": PROMPT},
                ],
            }
        ],
        "inferenceConfig": {"maxTokens": MAX_TOKENS},
    }


def extract_json(text: str):
    cleaned = re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.MULTILINE).strip()
    start, end = cleaned.find("{"), cleaned.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("no JSON object found in model output")
    return json.loads(cleaned[start : end + 1])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="build request only, no AWS call")
    ap.add_argument("--image", default="validation/synthetic-dental-chart.png")
    ap.add_argument("--output", default="validation/bedrock-test-result.json")
    args = ap.parse_args()

    image_bytes = Path(args.image).read_bytes()
    request = build_request(image_bytes)

    if args.dry_run:
        # sanity: schema classes work, request shape is as expected
        Finding.model_validate(
            {
                "fdiCode": "11",
                "presence": "PRESENT",
                "restorationVisible": False,
                "crownVisible": None,
                "endodonticTreatmentVisible": None,
                "confidence": "MEDIUM",
                "note": "dry run",
            }
        )
        print("dry-run OK: request built, schema imports fine, NO AWS call made")
        print(f"image={args.image} bytes={len(image_bytes)} modelId={MODEL_ID} "
              f"maxTokens={MAX_TOKENS} messages={len(request['messages'])} "
              f"content_blocks={len(request['messages'][0]['content'])}")
        return 0

    session = boto3.Session(profile_name=PROFILE, region_name=REGION)
    client = session.client(
        "bedrock-runtime",
        config=Config(
            retries={"max_attempts": 1, "total_max_attempts": 1},
            connect_timeout=10,
            read_timeout=240,
        ),
    )

    result = {
        "executedAtUTC": datetime.now(timezone.utc).isoformat(),
        "modelId": MODEL_ID,
        "region": REGION,
        "profile": PROFILE,
        "invocations": 1,
        "maxTokens": MAX_TOKENS,
        "image": {"path": args.image, "bytes": len(image_bytes), "format": "png"},
        "pricingBasisUSDper1K": {"input": PRICE_INPUT_PER_1K, "output": PRICE_OUTPUT_PER_1K},
    }

    started = time.perf_counter()
    try:
        response = client.converse(**request)
    except Exception as exc:  # single attempt; no retries by configuration
        result["elapsedSeconds"] = round(time.perf_counter() - started, 3)
        result["error"] = {"type": type(exc).__name__, "message": str(exc)[:1000]}
        Path(args.output).write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"INVOCATION FAILED after {result['elapsedSeconds']}s: {result['error']}")
        return 1
    result["elapsedSeconds"] = round(time.perf_counter() - started, 3)

    usage = response.get("usage") or {}
    result["usage"] = usage
    result["stopReason"] = response.get("stopReason")
    result["metricsLatencyMs"] = (response.get("metrics") or {}).get("latencyMs")
    in_tok, out_tok = usage.get("inputTokens", 0), usage.get("outputTokens", 0)
    result["estimatedCostUSD"] = round(
        in_tok / 1000 * PRICE_INPUT_PER_1K + out_tok / 1000 * PRICE_OUTPUT_PER_1K, 6
    )

    text = ""
    for block in (response.get("output") or {}).get("message", {}).get("content", []):
        if "text" in block:
            text = block["text"]
            break
    result["rawResponseText"] = text

    try:
        parsed = extract_json(text)
        result["parsedJson"] = parsed
        validated = AnalysisOutput.model_validate(parsed)
        result["pydanticValidation"] = {
            "valid": True,
            "imageQuality": validated.image_quality.level.value,
            "findingsCount": len(validated.findings),
            "fdiCodes": [f.fdi_code for f in validated.findings],
        }
    except Exception as exc:
        result["pydanticValidation"] = {
            "valid": False,
            "errorType": type(exc).__name__,
            "error": str(exc)[:1500],
        }

    Path(args.output).write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")
    v = result["pydanticValidation"]
    print(f"elapsed={result['elapsedSeconds']}s usage={usage} costUSD={result['estimatedCostUSD']} "
          f"stopReason={result.get('stopReason')} pydantic_valid={v['valid']}")
    if v["valid"]:
        print(f"quality={v['imageQuality']} findings={v['findingsCount']} fdi={v['fdiCodes']}")
    else:
        print(f"validation error: {v.get('error')}")
    print(f"result written to {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
