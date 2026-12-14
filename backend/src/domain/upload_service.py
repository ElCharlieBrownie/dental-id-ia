"""Evidence upload flow (T-05): presign -> direct upload -> confirm.

Runs entirely against the EvidenceStorage port: MockEvidenceStorage in
local/dev tests, S3EvidenceStorage only after an authorized deployment.
Originals are never modified by the backend; confirmation only reads
(HEAD + streaming SHA-256) and transitions record status.
"""

import hashlib
import uuid

from domain.errors import ConflictError, UnprocessableError
from domain.repository import CaseRepository
from domain.schemas import (
    ConfirmUploadRequest,
    CreateRecordRequest,
    DentalRecord,
    DownloadUrlResult,
    PresignUploadResult,
    RecordStatus,
    utcnow,
)
from domain.services import CaseService
from domain.storage import EvidenceStorage

_SUCCESS_STATUSES = {
    RecordStatus.UPLOADED,
    RecordStatus.PROCESSING,
    RecordStatus.ANALYZED,
    RecordStatus.NOT_ASSESSABLE,
}


class EvidenceUploadService:
    def __init__(
        self,
        cases: CaseService,
        repository: CaseRepository,
        storage: EvidenceStorage,
        presign_ttl_seconds: int = 900,
    ) -> None:
        self._cases = cases
        self._repo = repository
        self._storage = storage
        self._ttl = presign_ttl_seconds

    def presign_upload(self, case_id: str, request: CreateRecordRequest) -> PresignUploadResult:
        case = self._cases.get_case(case_id)
        self._cases.ensure_case_open(case)
        self._cases.validate_association(case, request.record_type, request.person_id)

        record_id = str(uuid.uuid4())
        s3_key = f"cases/{case_id}/records/{record_id}/original/{request.original_file_name}"
        record = DentalRecord(
            record_id=record_id,
            case_id=case_id,
            person_id=request.person_id,
            record_type=request.record_type,
            status=RecordStatus.PENDING_UPLOAD,
            original_file_name=request.original_file_name,
            content_type=request.content_type,
            size_bytes=request.size_bytes,
            s3_key=s3_key,
        )
        self._repo.put_record(record)
        signed = self._storage.create_upload_url(s3_key, request.content_type, self._ttl)
        return PresignUploadResult(
            record_id=record_id,
            upload_url=signed.url,
            s3_key=s3_key,
            expires_in_seconds=self._ttl,
            expires_at=signed.expires_at,
        )

    def confirm_upload(
        self, case_id: str, record_id: str, request: ConfirmUploadRequest | None = None
    ) -> DentalRecord:
        record = self._cases.get_record(case_id, record_id)
        expected_sha = request.sha256 if request else None
        was_successful = record.status in _SUCCESS_STATUSES

        if was_successful and record.sha256 is not None:
            if expected_sha and expected_sha != record.sha256:
                raise UnprocessableError(
                    "El SHA-256 declarado no coincide con el de la evidencia ya confirmada."
                )
            return record  # idempotent re-confirmation

        head = self._storage.head_object(record.s3_key) if record.s3_key else None
        if head is None:
            # Reintentable: the client may not have finished (or the URL expired) yet.
            raise UnprocessableError(
                "El objeto no se encontró en el almacenamiento: la subida no se completó "
                "o la URL expiró antes de subir. Solicite una nueva URL de subida."
            )

        if head.content_length != record.size_bytes:
            if not was_successful:
                self._fail(record)
            raise UnprocessableError(
                "El tamaño del objeto subido no coincide con el tamaño declarado."
            )
        if head.content_type != record.content_type:
            if not was_successful:
                self._fail(record)
            raise UnprocessableError(
                "El tipo MIME del objeto subido no coincide con el declarado."
            )

        digest = hashlib.sha256()
        for chunk in self._storage.iter_object_chunks(record.s3_key):
            digest.update(chunk)
        computed_sha = digest.hexdigest()

        if expected_sha and expected_sha != computed_sha:
            if not was_successful:
                self._fail(record)
            raise UnprocessableError(
                "El SHA-256 declarado no coincide con el contenido subido."
            )

        for other in self._repo.list_records(case_id):
            if (
                other.record_id != record.record_id
                and other.sha256 == computed_sha
                and other.status in _SUCCESS_STATUSES
            ):
                if not was_successful:
                    self._fail(record)
                raise ConflictError(
                    "Ya existe una evidencia con el mismo contenido (SHA-256) en este expediente."
                )

        record.sha256 = computed_sha
        record.size_bytes = head.content_length
        if not was_successful:
            record.status = RecordStatus.UPLOADED
        record.updated_at = utcnow()
        self._repo.put_record(record)
        return record

    def create_download_url(self, case_id: str, record_id: str) -> DownloadUrlResult:
        record = self._cases.get_record(case_id, record_id)
        if record.status is RecordStatus.PENDING_UPLOAD or not record.s3_key:
            raise ConflictError("La evidencia aún no está cargada.")
        if self._storage.head_object(record.s3_key) is None:
            raise ConflictError("El objeto de la evidencia ya no está disponible.")
        signed = self._storage.create_download_url(record.s3_key, self._ttl)
        return DownloadUrlResult(
            download_url=signed.url,
            expires_in_seconds=self._ttl,
            expires_at=signed.expires_at,
        )

    def _fail(self, record: DentalRecord) -> None:
        record.status = RecordStatus.FAILED
        record.updated_at = utcnow()
        self._repo.put_record(record)
