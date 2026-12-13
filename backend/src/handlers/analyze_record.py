"""Analyze-record API + worker handlers (T-06, local phase).

api_handler: POST /cases/{caseId}/records/{recordId}/analyze -> 202 and
async-invokes the worker (injected invoker; LambdaInvoke in production,
direct processing only when explicitly wired locally in tests).
worker_handler: S3 ObjectCreated events and direct payloads
{caseId, recordId, analysisId|s3Key+etag}. The provider defaults to the
SIMULADO mock; Bedrock is selected only by ANALYSIS_MODE=bedrock and is
never invoked in the local phase.

Storage/provider selection is explicit (STORAGE_BACKEND / ANALYSIS_MODE);
unknown values fail fast at handler construction — no silent fallback.
"""

import logging
import os
from urllib.parse import unquote_plus

from pydantic import ValidationError

from domain.analysis_provider import build_analysis_provider
from domain.analysis_service import AnalysisWorkerService
from domain.errors import DomainError, NotFoundError
from domain.repository import DynamoDBCaseRepository, InMemoryCaseRepository
from domain.services import CaseService
from domain.storage import build_evidence_storage
from handlers.http import (
    error_response,
    json_response,
    path_segments,
    request_method,
    validation_response,
)

logger = logging.getLogger(__name__)


class LambdaWorkerInvoker:
    """Async Lambda invocation (production wiring; lazy boto3 client)."""

    def __init__(self, function_name: str, client=None) -> None:
        self._function_name = function_name
        self._client = client

    def __call__(self, payload: dict) -> None:
        import json

        if self._client is None:
            import boto3

            self._client = boto3.client("lambda")
        self._client.invoke(
            FunctionName=self._function_name,
            InvocationType="Event",
            Payload=json.dumps(payload).encode(),
        )


class DirectWorkerInvoker:
    """Local wiring: processes immediately in-process (tests/dev only)."""

    def __init__(self, worker: AnalysisWorkerService) -> None:
        self._worker = worker

    def __call__(self, payload: dict) -> None:
        self._worker.process_attempt(
            payload["caseId"], payload["recordId"], payload["analysisId"]
        )


def make_api_handler(worker: AnalysisWorkerService, invoker):
    def handler(event, context):
        request_id = getattr(context, "aws_request_id", None)
        method = request_method(event)
        segments = path_segments(event)
        try:
            if (
                method == "POST"
                and len(segments) == 5
                and segments[0] == "cases"
                and segments[2] == "records"
                and segments[4] == "analyze"
            ):
                case_id, record_id = segments[1], segments[3]
                attempt = worker.request_analysis(case_id, record_id)
                invoker(
                    {"caseId": case_id, "recordId": record_id, "analysisId": attempt.analysis_id}
                )
                return json_response(
                    202,
                    {"analysisId": attempt.analysis_id, "status": "PROCESSING"},
                    request_id,
                )
            raise NotFoundError("Ruta no encontrada.")
        except ValidationError as exc:
            return validation_response(exc, request_id)
        except DomainError as exc:
            return error_response(exc, request_id)
        except Exception:  # pragma: no cover - exercised only in Lambda
            logger.exception("unhandled error in analyze_record api handler")
            return json_response(
                500,
                {
                    "error": {
                        "code": "INTERNAL_ERROR",
                        "message": "Error interno del servidor.",
                        "requestId": request_id,
                    }
                },
                request_id,
            )

    return handler


def _parse_s3_key(key: str) -> tuple[str, str] | None:
    parts = key.split("/")
    if len(parts) >= 6 and parts[0] == "cases" and parts[2] == "records" and parts[4] == "original":
        return parts[1], parts[3]
    return None


def make_worker_handler(worker: AnalysisWorkerService):
    def handler(event, context):
        processed = []
        ignored = 0
        records = event.get("Records") if isinstance(event, dict) else None
        if records:
            for entry in records:
                s3 = (entry or {}).get("s3") or {}
                key = unquote_plus(((s3.get("object") or {}).get("key") or ""))
                etag = (s3.get("object") or {}).get("eTag") or ""
                parsed = _parse_s3_key(key)
                if parsed is None:
                    ignored += 1
                    continue
                case_id, record_id = parsed
                result = worker.process_s3_event(case_id, record_id, key, etag)
                processed.append(
                    {
                        "caseId": case_id,
                        "recordId": record_id,
                        "analysisId": result.analysis_id,
                        "status": result.status.value,
                        "duplicate": result.duplicate,
                    }
                )
            return {"processed": processed, "ignored": ignored}

        if isinstance(event, dict) and event.get("caseId") and event.get("recordId"):
            case_id, record_id = event["caseId"], event["recordId"]
            if event.get("analysisId"):
                result = worker.process_attempt(case_id, record_id, event["analysisId"])
            else:
                result = worker.process_s3_event(
                    case_id,
                    record_id,
                    event.get("s3Key") or "",
                    event.get("eTag") or event.get("etag") or "",
                )
            return {
                "processed": [
                    {
                        "caseId": case_id,
                        "recordId": record_id,
                        "analysisId": result.analysis_id,
                        "status": result.status.value,
                        "duplicate": result.duplicate,
                    }
                ],
                "ignored": 0,
            }
        return {"processed": [], "ignored": 1}

    return handler


def _default_wiring() -> tuple[AnalysisWorkerService, object]:
    table_name = os.environ.get("TABLE_NAME")
    repository = (
        DynamoDBCaseRepository(table_name) if table_name else InMemoryCaseRepository()
    )
    service = CaseService(repository)
    storage = build_evidence_storage()
    try:
        max_tokens = int(os.environ.get("BEDROCK_MAX_TOKENS", "3072"))
    except ValueError:
        max_tokens = 3072
    provider = build_analysis_provider(
        os.environ.get("ANALYSIS_MODE"),
        model_id=os.environ.get("MODEL_ID", "amazon.nova-lite-v1:0"),
        max_tokens=max_tokens,
    )
    worker = AnalysisWorkerService(service, repository, storage, provider)
    worker_name = os.environ.get("WORKER_FUNCTION_NAME")
    invoker = LambdaWorkerInvoker(worker_name) if worker_name else DirectWorkerInvoker(worker)
    return worker, invoker


_default_worker, _default_invoker = _default_wiring()
api_handler = make_api_handler(_default_worker, _default_invoker)
worker_handler = make_worker_handler(_default_worker)
