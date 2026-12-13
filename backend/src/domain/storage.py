"""Evidence storage port and adapters (T-05).

The upload service depends only on EvidenceStorage. Locally (and in all
tests) MockEvidenceStorage is used: presigned URLs are simulated tokens
with expiry, objects live in memory, and no AWS call is ever made. The
real S3EvidenceStorage mirrors the same operations with boto3 and is
selected ONLY by explicit opt-in (see build_evidence_storage).
"""

import hashlib
import os
import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Protocol
from urllib.parse import parse_qs, urlparse


class StorageError(Exception):
    pass


class UrlExpiredError(StorageError):
    pass


class ObjectNotFoundError(StorageError):
    pass


class StorageMismatchError(StorageError):
    pass


class StorageConfigError(StorageError):
    """Invalid/missing explicit storage selection (fail fast, no fallback)."""


@dataclass(frozen=True)
class SignedUrl:
    url: str
    expires_at: datetime


@dataclass(frozen=True)
class StoredObjectMetadata:
    content_length: int
    content_type: str
    e_tag: str | None = None


class EvidenceStorage(Protocol):
    def create_upload_url(self, key: str, content_type: str, expires_seconds: int) -> SignedUrl: ...
    def create_download_url(self, key: str, expires_seconds: int) -> SignedUrl: ...
    def head_object(self, key: str) -> StoredObjectMetadata | None: ...
    def iter_object_chunks(self, key: str, chunk_size: int = 65_536) -> Iterator[bytes]: ...
    def put_object_bytes(self, key: str, data: bytes, content_type: str) -> str: ...


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class MockEvidenceStorage:
    """In-memory S3 stand-in with expiring signed URL tokens."""

    def __init__(self, now_fn=None) -> None:
        self._now = now_fn or _utcnow
        self._objects: dict[str, tuple[bytes, str, str]] = {}
        self._pending: dict[str, dict] = {}

    def _issue(self, operation: str, key: str, content_type: str | None, expires_seconds: int) -> SignedUrl:
        token = uuid.uuid4().hex
        expires_at = self._now() + timedelta(seconds=expires_seconds)
        self._pending[token] = {
            "op": operation,
            "key": key,
            "content_type": content_type,
            "expires_at": expires_at,
        }
        url = (
            f"https://mock-s3.local/{key}"
            f"?mock-token={token}&mock-op={operation}"
        )
        return SignedUrl(url=url, expires_at=expires_at)

    def create_upload_url(self, key: str, content_type: str, expires_seconds: int) -> SignedUrl:
        return self._issue("PUT", key, content_type, expires_seconds)

    def create_download_url(self, key: str, expires_seconds: int) -> SignedUrl:
        return self._issue("GET", key, None, expires_seconds)

    def _validate_token(self, url: str, operation: str) -> dict:
        token = parse_qs(urlparse(url).query).get("mock-token", [None])[0]
        op = parse_qs(urlparse(url).query).get("mock-op", [None])[0]
        entry = self._pending.get(token or "")
        if entry is None or entry["op"] != operation or op != operation:
            raise UrlExpiredError("La URL firmada no es válida para esta operación.")
        if self._now() > entry["expires_at"]:
            raise UrlExpiredError("La URL firmada ha expirado.")
        return entry

    # -- simulation helpers (test/client side of the mock) --
    def simulate_put(self, url: str, data: bytes, content_type: str) -> str:
        entry = self._validate_token(url, "PUT")
        if content_type != entry["content_type"]:
            raise StorageMismatchError(
                "El Content-Type no coincide con el firmado en la URL."
            )
        e_tag = hashlib.md5(data).hexdigest()
        self._objects[entry["key"]] = (data, content_type, e_tag)
        return e_tag

    def simulate_get(self, url: str) -> bytes:
        entry = self._validate_token(url, "GET")
        stored = self._objects.get(entry["key"])
        if stored is None:
            raise ObjectNotFoundError("Objeto no encontrado en el almacenamiento mock.")
        return stored[0]

    # -- EvidenceStorage protocol --
    def head_object(self, key: str) -> StoredObjectMetadata | None:
        stored = self._objects.get(key)
        if stored is None:
            return None
        data, content_type, e_tag = stored
        return StoredObjectMetadata(
            content_length=len(data), content_type=content_type, e_tag=e_tag
        )

    def iter_object_chunks(self, key: str, chunk_size: int = 65_536) -> Iterator[bytes]:
        stored = self._objects.get(key)
        if stored is None:
            raise ObjectNotFoundError("Objeto no encontrado en el almacenamiento mock.")
        data = stored[0]
        for start in range(0, len(data), chunk_size):
            yield data[start : start + chunk_size]

    def put_object_bytes(self, key: str, data: bytes, content_type: str) -> str:
        e_tag = hashlib.md5(data).hexdigest()
        self._objects[key] = (data, content_type, e_tag)
        return e_tag


def build_evidence_storage(environ=None, client=None) -> EvidenceStorage:
    """Explicit storage selection (no silent fallback, ever):

    - STORAGE_BACKEND unset or "mock" -> MockEvidenceStorage (default;
      BUCKET_NAME alone NEVER activates S3).
    - STORAGE_BACKEND="s3"            -> S3EvidenceStorage, requires
      BUCKET_NAME; missing bucket is a loud StorageConfigError.
    - anything else                   -> StorageConfigError.
    """
    env = os.environ if environ is None else environ
    raw = env.get("STORAGE_BACKEND", "mock")
    value = str(raw).strip().lower()
    if value == "mock":
        return MockEvidenceStorage()
    if value == "s3":
        bucket = str(env.get("BUCKET_NAME", "")).strip()
        if not bucket:
            raise StorageConfigError(
                "STORAGE_BACKEND=s3 requiere BUCKET_NAME configurado; "
                "no se aplica fallback a mock."
            )
        return S3EvidenceStorage(bucket, client=client)
    raise StorageConfigError(
        f"STORAGE_BACKEND no válido: {raw!r}. Valores aceptados: mock, s3."
    )


class S3EvidenceStorage:
    """Real S3 adapter (boto3). Selected only via build_evidence_storage
    with STORAGE_BACKEND=s3; not exercised in local tests."""

    def __init__(self, bucket_name: str, client=None) -> None:
        self._bucket = bucket_name
        if client is None:
            import boto3
            from botocore.config import Config

            # Explicit regional endpoint + virtual-hosted style: the default
            # global endpoint makes S3 answer presigned PUTs with a 307 to
            # the regional endpoint (breaking direct browser/client uploads).
            region = os.environ.get("AWS_REGION", "us-east-2")
            client = boto3.client(
                "s3",
                region_name=region,
                endpoint_url=f"https://s3.{region}.amazonaws.com",
                config=Config(s3={"addressing_style": "virtual"}),
            )
        self._client = client

    def create_upload_url(self, key: str, content_type: str, expires_seconds: int) -> SignedUrl:
        url = self._client.generate_presigned_url(
            "put_object",
            Params={"Bucket": self._bucket, "Key": key, "ContentType": content_type},
            ExpiresIn=expires_seconds,
        )
        return SignedUrl(url=url, expires_at=_utcnow() + timedelta(seconds=expires_seconds))

    def create_download_url(self, key: str, expires_seconds: int) -> SignedUrl:
        url = self._client.generate_presigned_url(
            "get_object",
            Params={"Bucket": self._bucket, "Key": key},
            ExpiresIn=expires_seconds,
        )
        return SignedUrl(url=url, expires_at=_utcnow() + timedelta(seconds=expires_seconds))

    def head_object(self, key: str) -> StoredObjectMetadata | None:
        from botocore.exceptions import ClientError

        try:
            resp = self._client.head_object(Bucket=self._bucket, Key=key)
        except ClientError as exc:
            if exc.response["Error"]["Code"] in {"404", "NoSuchKey", "NotFound"}:
                return None
            raise
        return StoredObjectMetadata(
            content_length=int(resp["ContentLength"]),
            content_type=resp.get("ContentType", ""),
            e_tag=resp.get("ETag"),
        )

    def iter_object_chunks(self, key: str, chunk_size: int = 65_536) -> Iterator[bytes]:
        body = self._client.get_object(Bucket=self._bucket, Key=key)["Body"]
        try:
            yield from body.iter_chunks(chunk_size)
        finally:
            body.close()

    def put_object_bytes(self, key: str, data: bytes, content_type: str) -> str:
        resp = self._client.put_object(
            Bucket=self._bucket, Key=key, Body=data, ContentType=content_type
        )
        return resp.get("ETag", "")
