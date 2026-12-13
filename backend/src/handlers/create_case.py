"""Case/person management handler (T-04).

Routes (design.md section 8 plus the T-04 additions, whose SAM routes are
pending a later template change — see validation-log.md):
  POST  /cases                                   create case
  GET   /cases?limit=                            list cases
  GET   /cases/{caseId}                          get case
  PATCH /cases/{caseId}                          update description/status
  POST  /cases/{caseId}/persons                  associate AM person
  GET   /cases/{caseId}/persons[/{personId}]     list/get persons
"""

import logging
import os

from pydantic import ValidationError

from domain.errors import DomainError, NotFoundError, ValidationError as DomainValidationError
from domain.repository import DynamoDBCaseRepository, InMemoryCaseRepository
from domain.schemas import CreateCaseRequest, CreatePersonRequest, UpdateCaseRequest
from domain.services import CaseService
from handlers.http import (
    error_response,
    json_response,
    parse_body,
    path_segments,
    query_params,
    request_method,
    validation_response,
)

logger = logging.getLogger(__name__)


def _dump(model) -> dict:
    return model.model_dump(mode="json", by_alias=True)


def make_handler(service: CaseService):
    def handler(event, context):
        request_id = getattr(context, "aws_request_id", None)
        method = request_method(event)
        segments = path_segments(event)
        try:
            if segments == ["cases"] and method == "POST":
                case = service.create_case(CreateCaseRequest.model_validate(parse_body(event)))
                return json_response(201, _dump(case), request_id)

            if segments == ["cases"] and method == "GET":
                raw_limit = query_params(event).get("limit", "50")
                try:
                    limit = int(raw_limit)
                except (TypeError, ValueError):
                    raise DomainValidationError(
                        "El parámetro limit debe ser un entero entre 1 y 200."
                    )
                cases = service.list_cases(limit)
                return json_response(200, {"items": [_dump(c) for c in cases]}, request_id)

            if len(segments) == 2 and segments[0] == "cases" and method == "GET":
                return json_response(200, _dump(service.get_case(segments[1])), request_id)

            if len(segments) == 2 and segments[0] == "cases" and method == "PATCH":
                case = service.update_case(
                    segments[1], UpdateCaseRequest.model_validate(parse_body(event))
                )
                return json_response(200, _dump(case), request_id)

            if len(segments) == 3 and segments[0] == "cases" and segments[2] == "persons" and method == "POST":
                person = service.create_person(
                    segments[1], CreatePersonRequest.model_validate(parse_body(event))
                )
                return json_response(201, _dump(person), request_id)

            if len(segments) == 3 and segments[0] == "cases" and segments[2] == "persons" and method == "GET":
                persons = service.list_persons(segments[1])
                return json_response(200, {"items": [_dump(p) for p in persons]}, request_id)

            if len(segments) == 4 and segments[0] == "cases" and segments[2] == "persons" and method == "GET":
                return json_response(200, _dump(service.get_person(segments[1], segments[3])), request_id)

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
            logger.exception("unhandled error in create_case handler")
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


def _default_service() -> CaseService:
    table_name = os.environ.get("TABLE_NAME")
    if table_name:
        return CaseService(DynamoDBCaseRepository(table_name))
    return CaseService(InMemoryCaseRepository())


handler = make_handler(_default_service())
