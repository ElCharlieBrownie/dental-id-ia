"""Analysis provider port (T-06).

- MockAnalysisProvider: deterministic SIMULADO findings for local/demo use.
  It never calls AWS and its output is always flagged simulated=True.
- BedrockAnalysisProvider: real Converse implementation, prepared for the
  authorized deploy phase. It is NOT invoked in this local phase; its
  boto3 client is created lazily only when analyze() is actually called
  after explicit ANALYSIS_MODE=bedrock selection.
"""

import json
import re
from dataclasses import dataclass, field
from typing import Protocol

from domain.prompt import PROMPT_VERSION, build_analysis_prompt

MOCK_MODEL_ID = "mock-synthetic-demo"
MOCK_PROMPT_VERSION = "mock-v1"


class AnalysisProviderError(Exception):
    def __init__(self, code: str, retryable: bool = False, message: str | None = None):
        super().__init__(message or code)
        self.code = code
        self.retryable = retryable


@dataclass
class ProviderResult:
    raw_text: str
    model_id: str
    prompt_version: str
    simulated: bool
    usage: dict = field(default_factory=dict)


class AnalysisProvider(Protocol):
    simulated: bool

    def analyze(self, image_bytes: bytes, content_type: str) -> ProviderResult: ...


def extract_json_object(text: str) -> dict:
    """Tolerantly extract the first JSON object from model text output."""
    cleaned = re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.MULTILINE).strip()
    start, end = cleaned.find("{"), cleaned.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("no JSON object found in provider output")
    parsed = json.loads(cleaned[start : end + 1])
    if not isinstance(parsed, dict):
        raise ValueError("provider output is not a JSON object")
    return parsed


_MOCK_PAYLOAD = {
    "imageQuality": {
        "level": "LIMITED",
        "limitations": [
            "SIMULADO (mock): imagen sintética de demostración; estos hallazgos "
            "no son observaciones reales de IA."
        ],
    },
    "findings": [
        {
            "fdiCode": "11",
            "presence": "PRESENT",
            "restorationVisible": False,
            "crownVisible": None,
            "endodonticTreatmentVisible": None,
            "confidence": "LOW",
            "note": "SIMULADO: ejemplo sin observación real",
        },
        {
            "fdiCode": "16",
            "presence": "PRESENT",
            "restorationVisible": True,
            "crownVisible": None,
            "endodonticTreatmentVisible": None,
            "confidence": "LOW",
            "note": "SIMULADO: ejemplo sin observación real",
        },
        {
            "fdiCode": "36",
            "presence": "UNKNOWN",
            "restorationVisible": None,
            "crownVisible": None,
            "endodonticTreatmentVisible": None,
            "confidence": "LOW",
            "note": "SIMULADO: no evaluable en el ejemplo",
        },
    ],
}


class MockAnalysisProvider:
    """Deterministic SIMULADO provider. Makes no AWS call whatsoever."""

    simulated = True

    def analyze(self, image_bytes: bytes, content_type: str) -> ProviderResult:
        return ProviderResult(
            raw_text=json.dumps(_MOCK_PAYLOAD, ensure_ascii=False),
            model_id=MOCK_MODEL_ID,
            prompt_version=MOCK_PROMPT_VERSION,
            simulated=True,
            usage={"inputTokens": 0, "outputTokens": 0, "totalTokens": 0},
        )


_RETRYABLE_CODES = {
    "ThrottlingException",
    "ModelTimeoutException",
    "ServiceUnavailableException",
    "InternalServerException",
}


class BedrockAnalysisProvider:
    """Real Bedrock Converse provider (prepared; dormant in local phase)."""

    simulated = False

    def __init__(
        self,
        model_id: str = "amazon.nova-lite-v1:0",
        max_tokens: int = 3072,
        region: str = "us-east-2",
        client=None,
    ) -> None:
        self._model_id = model_id
        self._max_tokens = max_tokens
        self._region = region
        self._client = client  # lazy: created only inside analyze()

    def _bedrock_client(self):
        if self._client is None:
            import boto3
            from botocore.config import Config

            self._client = boto3.client(
                "bedrock-runtime",
                region_name=self._region,
                config=Config(
                    retries={"max_attempts": 5, "mode": "adaptive"},
                    read_timeout=240,
                ),
            )
        return self._client

    def analyze(self, image_bytes: bytes, content_type: str) -> ProviderResult:
        from botocore.exceptions import ClientError

        image_format = "png" if content_type == "image/png" else "jpeg"
        try:
            response = self._bedrock_client().converse(
                modelId=self._model_id,
                messages=[
                    {
                        "role": "user",
                        "content": [
                            {
                                "image": {
                                    "format": image_format,
                                    "source": {"bytes": image_bytes},
                                }
                            },
                            {"text": build_analysis_prompt()},
                        ],
                    }
                ],
                inferenceConfig={"maxTokens": self._max_tokens},
            )
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "ProviderError")
            raise AnalysisProviderError(
                code=code,
                retryable=code in _RETRYABLE_CODES,
                message=f"Bedrock provider error: {code}",
            ) from exc

        text = ""
        for block in (response.get("output") or {}).get("message", {}).get("content", []):
            if "text" in block:
                text = block["text"]
                break
        return ProviderResult(
            raw_text=text,
            model_id=self._model_id,
            prompt_version=PROMPT_VERSION,
            simulated=False,
            usage=response.get("usage") or {},
        )


def build_analysis_provider(mode: str | None, model_id: str, max_tokens: int) -> AnalysisProvider:
    """Explicit provider selection. Default mock; unknown is a loud error."""
    value = (mode or "mock").strip().lower()
    if value == "mock":
        return MockAnalysisProvider()
    if value == "bedrock":
        return BedrockAnalysisProvider(model_id=model_id, max_tokens=max_tokens)
    raise AnalysisProviderError(
        code="INVALID_ANALYSIS_MODE",
        retryable=False,
        message=f"ANALYSIS_MODE no válido: {mode!r}. Valores aceptados: mock, bedrock.",
    )
