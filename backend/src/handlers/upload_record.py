"""Evidence handler (T-04 association + T-05 upload flow).

Routes:
  POST /cases/{caseId}/records/presign            -> 201 presigned upload (mock locally)
  POST /cases/{caseId}/records/{recordId}/confirm -> 200 record UPLOADED (SHA-256 verified)
  GET  /cases/{caseId}/records/{recordId}/download-url -> 200 presigned download
  POST /cases/{caseId}/records                    -> 201 metadata registration (T-04, route pending SAM)
  GET  /cases/{caseId}/records[?recordType=]      -> 200 list
  GET  /cases/{caseId}/records/{recordId}         -> 200 record

Storage selection is explicit (STORAGE_BACKEND, default mock; s3 only by
opt-in with BUCKET_NAME — see domain.storage.build_evidence_storage).
No AWS call happens in local tests.
"""

import logging
import os

from pydantic import ValidationError

from domain.errors import DomainError, NotFoundError
from domain.repository import DynamoDBCaseRepository, InMemoryCaseRepository
from domain.schemas import ConfirmUploadRequest, CreateRecordRequest, RecordType
from domain.services import CaseService
from domain.storage import build_evidence_storage
from domain.upload_service import EvidenceUploadService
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


def _parse_ttl() -> int:
    try:
        return int(os.environ.get("PRESIGN_TTL_SECONDS", "900"))
    except ValueError:
        return 900


def make_handler(service: CaseService, upload_service: EvidenceUploadService | None = None):
    if upload_service is None:
        # Repositories are encapsulated behind the service; for the default
        # wiring the upload service shares the service's repository object
        # when it is the known in-memory adapter, else it builds its own
        # from the environment (DynamoDB path in Lambda).
        repository = getattr(service, "_repo", None)
        if repository is None:  # pragma: no cover
            repository = InMemoryCaseRepository()
        storage = build_evidence_storage()
        upload_service = EvidenceUploadService(
            service, repository, storage, presign_ttl_seconds=_parse_ttl()
        )

    def handler(event, context):
        request_id = getattr(context, "aws_request_id", None)
        method = request_method(event)
        segments = path_segments(event)
        try:
            if len(segments) == 4 and segments[0] == "cases" and segments[2] == "records" and segments[3] == "presign" and method == "POST":
                result = upload_service.presign_upload(
                    segments[1], CreateRecordRequest.model_validate(parse_body(event))
                )
                return json_response(201, _dump(result), request_id)

            if len(segments) == 5 and segments[0] == "cases" and segments[2] == "records" and segments[4] == "confirm" and method == "POST":
                record = upload_service.confirm_upload(
                    segments[1],
                    segments[3],
                    ConfirmUploadRequest.model_validate(parse_body(event)),
                )
                return json_response(200, _dump(record), request_id)

            if len(segments) == 5 and segments[0] == "cases" and segments[2] == "records" and segments[4] == "download-url" and method == "GET":
                result = upload_service.create_download_url(segments[1], segments[3])
                return json_response(200, _dump(result), request_id)

            if len(segments) == 3 and segments[0] == "cases" and segments[2] == "records" and method == "POST":
                record = service.register_record(
                    segments[1], CreateRecordRequest.model_validate(parse_body(event))
                )
                return json_response(201, _dump(record), request_id)

            if len(segments) == 3 and segments[0] == "cases" and segments[2] == "records" and method == "GET":
                raw_type = query_params(event).get("recordType")
                record_type = RecordType(raw_type) if raw_type else None
                records = service.list_records(segments[1], record_type)
                return json_response(200, {"items": [_dump(r) for r in records]}, request_id)

            if len(segments) == 4 and segments[0] == "cases" and segments[2] == "records" and method == "GET":
                record = service.get_record(segments[1], segments[3])
                return json_response(200, _dump(record), request_id)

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
            logger.exception("unhandled error in upload_record handler")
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


def _default_pair() -> tuple[CaseService, EvidenceUploadService]:
    table_name = os.environ.get("TABLE_NAME")
    repository = (
        DynamoDBCaseRepository(table_name) if table_name else InMemoryCaseRepository()
    )
    service = CaseService(repository)
    storage = build_evidence_storage()
    uploads = EvidenceUploadService(
        service, repository, storage, presign_ttl_seconds=_parse_ttl()
    )
    return service, uploads


_default_service, _default_uploads = _default_pair()
handler = make_handler(_default_service, _default_uploads)
