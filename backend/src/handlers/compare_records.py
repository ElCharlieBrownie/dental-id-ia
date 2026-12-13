"""Deterministic AM/PM comparison handler (T-07).

Routes:
  POST /cases/{caseId}/comparisons                  -> 201 comparison
  GET  /cases/{caseId}/comparisons                  -> 200 list
  GET  /cases/{caseId}/comparisons/{comparisonId}   -> 200 comparison

The comparison decision is made only by domain/comparison.py; no model
generativo participates. Re-running the same selected pair with the same
latest analyses is idempotent (deterministic comparisonId).
"""

import logging
import os

from pydantic import ValidationError

from domain.comparison_service import ComparisonService
from domain.errors import DomainError, NotFoundError
from domain.repository import DynamoDBCaseRepository, InMemoryCaseRepository
from domain.schemas import CreateComparisonRequest
from domain.services import CaseService
from handlers.http import (
    error_response,
    json_response,
    parse_body,
    path_segments,
    request_method,
    validation_response,
)

logger = logging.getLogger(__name__)


def _dump(model) -> dict:
    return model.model_dump(mode="json", by_alias=True)


def make_handler(service: ComparisonService):
    def handler(event, context):
        request_id = getattr(context, "aws_request_id", None)
        method = request_method(event)
        segments = path_segments(event)
        try:
            if len(segments) == 3 and segments[0] == "cases" and segments[2] == "comparisons" and method == "POST":
                request = CreateComparisonRequest.model_validate(parse_body(event))
                comparison = service.create_comparison(
                    segments[1],
                    request.ante_mortem_record_id,
                    request.post_mortem_record_id,
                )
                return json_response(201, _dump(comparison), request_id)

            if len(segments) == 3 and segments[0] == "cases" and segments[2] == "comparisons" and method == "GET":
                items = service.list_comparisons(segments[1])
                return json_response(200, {"items": [_dump(c) for c in items]}, request_id)

            if len(segments) == 4 and segments[0] == "cases" and segments[2] == "comparisons" and method == "GET":
                comparison = service.get_comparison(segments[1], segments[3])
                return json_response(200, _dump(comparison), request_id)

            raise NotFoundError("Ruta no encontrada.")
        except ValidationError as exc:
            return validation_response(exc, request_id)
        except DomainError as exc:
            return error_response(exc, request_id)
        except (ValueError, TypeError) as exc:
            return json_response(
                400,
                {
                    "error": {
                        "code": "VALIDATION_ERROR",
                        "message": "Los datos enviados no son válidos.",
                        "requestId": request_id,
                        "details": [{"field": "body", "message": str(exc)}],
                    }
                },
                request_id,
            )
        except Exception:  # pragma: no cover - exercised only in Lambda
            logger.exception("unhandled error in compare_records handler")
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


def _default_service() -> ComparisonService:
    table_name = os.environ.get("TABLE_NAME")
    repository = (
        DynamoDBCaseRepository(table_name) if table_name else InMemoryCaseRepository()
    )
    return ComparisonService(CaseService(repository), repository)


handler = make_handler(_default_service())
