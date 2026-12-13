"""Shared HTTP helpers for Lambda handlers (envelope per design.md §8)."""

import json
from urllib.parse import parse_qs

from pydantic import ValidationError

from domain.errors import DomainError


def json_response(status_code: int, payload: dict, request_id: str | None) -> dict:
    return {
        "statusCode": status_code,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(payload, ensure_ascii=False),
    }


def error_response(error: DomainError, request_id: str | None) -> dict:
    return json_response(
        error.status_code,
        {
            "error": {
                "code": error.code,
                "message": error.message,
                "requestId": request_id,
            }
        },
        request_id,
    )


def validation_response(exc: ValidationError, request_id: str | None) -> dict:
    details = [
        {"field": ".".join(str(p) for p in err["loc"]), "message": err["msg"]}
        for err in exc.errors()
    ]
    return json_response(
        400,
        {
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Los datos enviados no son válidos.",
                "requestId": request_id,
                "details": details,
            }
        },
        request_id,
    )


def parse_body(event: dict) -> dict:
    raw = event.get("body")
    if raw is None or raw == "":
        return {}
    if isinstance(raw, dict):
        return raw
    parsed = json.loads(raw)
    if not isinstance(parsed, dict):
        raise ValueError("request body must be a JSON object")
    return parsed


def path_segments(event: dict) -> list[str]:
    path = event.get("rawPath") or event.get("path") or ""
    segments = [segment for segment in path.split("/") if segment]
    # HTTP API payload format 1.0 includes the stage prefix (e.g. "/Prod/cases");
    # strip it so routing works under both payload formats and any stage name.
    if len(segments) >= 2 and segments[0] != "cases" and segments[1] == "cases":
        return segments[1:]
    return segments


def request_method(event: dict) -> str:
    method = (event.get("requestContext") or {}).get("http", {}).get("method")
    return (method or event.get("httpMethod") or "").upper()


def query_params(event: dict) -> dict[str, str]:
    multi = event.get("multiValueQueryStringParameters") or {}
    single = event.get("queryStringParameters") or {}
    parsed = parse_qs(
        "&".join(f"{k}={v}" for k, values in multi.items() for v in values)
    )
    return {**(parsed and {k: v[0] for k, v in parsed.items()} or {}), **single}
