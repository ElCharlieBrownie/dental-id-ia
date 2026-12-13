"""Async, idempotent analysis worker service (T-06, local phase).

Flow per design.md section 4: deterministic auto attempt from
SHA-256(s3Key|eTag) -> conditional claim PENDING->PROCESSING -> provider
(mock SIMULADO locally; Bedrock prepared but not invoked in this phase)
-> tolerant JSON extraction -> strict Pydantic validation -> COMPLETED
with traceability, or FAILED with no findings. Duplicate deliveries of
the same object never re-invoke the provider; recovery from FAILED is
only via an explicit manual re-analysis (new attempt), never automatic.
"""

import hashlib
import uuid
from dataclasses import dataclass

from pydantic import ValidationError

from domain.analysis_provider import (
    AnalysisProvider,
    AnalysisProviderError,
    extract_json_object,
)
from domain.errors import ConflictError, NotFoundError
from domain.repository import CaseRepository
from domain.schemas import (
    AnalysisOutput,
    AnalysisRecord,
    AnalysisStatus,
    QualityLevel,
    RecordStatus,
    utcnow,
)
from domain.services import CaseService
from domain.storage import EvidenceStorage, ObjectNotFoundError

_TERMINAL = {AnalysisStatus.COMPLETED, AnalysisStatus.FAILED}


@dataclass(frozen=True)
class ProcessResult:
    analysis_id: str
    status: AnalysisStatus
    duplicate: bool = False


def auto_analysis_id(idempotency_key: str) -> str:
    return f"auto-{idempotency_key[:32]}"


def compute_idempotency_key(s3_key: str, etag: str) -> str:
    return hashlib.sha256(f"{s3_key}|{etag}".encode()).hexdigest()


class AnalysisWorkerService:
    def __init__(
        self,
        cases: CaseService,
        repository: CaseRepository,
        storage: EvidenceStorage,
        provider: AnalysisProvider,
    ) -> None:
        self._cases = cases
        self._repo = repository
        self._storage = storage
        self._provider = provider

    # ----------------------------------------------------------- entrypoints
    def process_s3_event(
        self, case_id: str, record_id: str, s3_key: str, etag: str
    ) -> ProcessResult:
        record = self._cases.get_record(case_id, record_id)
        idempotency_key = compute_idempotency_key(s3_key, etag)
        analysis_id = auto_analysis_id(idempotency_key)

        existing = self._find_by_idempotency(case_id, record_id, idempotency_key)
        if existing is not None:
            return ProcessResult(existing.analysis_id, existing.status, duplicate=True)

        attempt = AnalysisRecord(
            analysis_id=analysis_id,
            record_id=record_id,
            case_id=case_id,
            status=AnalysisStatus.PENDING,
            idempotency_key=idempotency_key,
            source_etag=etag,
            simulated=self._provider.simulated,
        )
        created = self._repo.create_analysis_if_absent(attempt)
        if not created:
            current = self._repo.get_analysis(case_id, record_id, analysis_id)
            if current is not None:
                return ProcessResult(current.analysis_id, current.status, duplicate=True)
        return self._run_attempt(case_id, record_id, analysis_id)

    def process_attempt(self, case_id: str, record_id: str, analysis_id: str) -> ProcessResult:
        attempt = self._repo.get_analysis(case_id, record_id, analysis_id)
        if attempt is None:
            raise NotFoundError("Intento de análisis no encontrado.")
        if attempt.status in _TERMINAL or attempt.status is AnalysisStatus.PROCESSING:
            return ProcessResult(analysis_id, attempt.status, duplicate=True)
        return self._run_attempt(case_id, record_id, analysis_id)

    def request_analysis(self, case_id: str, record_id: str) -> AnalysisRecord:
        """Manual (re)analysis: returns the active attempt or creates a new one."""
        record = self._cases.get_record(case_id, record_id)
        if record.status is RecordStatus.PENDING_UPLOAD:
            raise ConflictError("La evidencia aún no está cargada.")

        analyses = self._repo.list_analyses(case_id, record_id)
        if analyses and analyses[0].status in {
            AnalysisStatus.PENDING,
            AnalysisStatus.PROCESSING,
        }:
            return analyses[0]

        attempt = AnalysisRecord(
            analysis_id=str(uuid.uuid4()),
            record_id=record_id,
            case_id=case_id,
            status=AnalysisStatus.PENDING,
            idempotency_key=f"manual-{uuid.uuid4().hex}",
            simulated=self._provider.simulated,
        )
        self._repo.create_analysis_if_absent(attempt)
        return attempt

    # -------------------------------------------------------------- internals
    def _find_by_idempotency(
        self, case_id: str, record_id: str, idempotency_key: str
    ) -> AnalysisRecord | None:
        for analysis in self._repo.list_analyses(case_id, record_id):
            if analysis.idempotency_key == idempotency_key:
                return analysis
        return None

    def _run_attempt(self, case_id: str, record_id: str, analysis_id: str) -> ProcessResult:
        claimed_at = utcnow()
        if not self._repo.try_claim_analysis(case_id, record_id, analysis_id, claimed_at):
            current = self._repo.get_analysis(case_id, record_id, analysis_id)
            status = current.status if current else AnalysisStatus.PROCESSING
            return ProcessResult(analysis_id, status, duplicate=True)

        attempt = self._repo.get_analysis(case_id, record_id, analysis_id)
        record = self._cases.get_record(case_id, record_id)
        record.status = RecordStatus.PROCESSING
        record.updated_at = utcnow()
        self._repo.put_record(record)

        raw_key: str | None = None
        try:
            if not record.s3_key:
                raise _AttemptFailure("OBJECT_NOT_FOUND")
            if self._storage.head_object(record.s3_key) is None:
                raise _AttemptFailure("OBJECT_NOT_FOUND")
            image_bytes = b"".join(self._storage.iter_object_chunks(record.s3_key))
            result = self._provider.analyze(image_bytes, record.content_type)
        except _AttemptFailure as failure:
            return self._fail(attempt, record, failure.code)
        except ObjectNotFoundError:
            return self._fail(attempt, record, "OBJECT_NOT_FOUND")
        except AnalysisProviderError as exc:
            return self._fail(attempt, record, exc.code)
        except Exception:
            return self._fail(attempt, record, "PROVIDER_ERROR")

        raw_key = (
            f"cases/{case_id}/records/{record_id}/analysis/"
            f"{analysis_id}/raw-response.json"
        )
        try:
            self._storage.put_object_bytes(
                raw_key, result.raw_text.encode("utf-8"), "application/json"
            )
        except Exception:
            return self._fail(attempt, record, "STORAGE_ERROR", raw_key=None)

        try:
            validated = AnalysisOutput.model_validate(extract_json_object(result.raw_text))
        except (ValueError, ValidationError):
            return self._fail(attempt, record, "FAILED_VALIDATION", raw_key=raw_key)

        attempt.status = AnalysisStatus.COMPLETED
        attempt.findings = validated.findings
        attempt.image_quality = validated.image_quality
        attempt.model_id = result.model_id
        attempt.prompt_version = result.prompt_version
        attempt.simulated = result.simulated
        attempt.raw_response_s3_key = raw_key
        attempt.error_code = None
        attempt.completed_at = utcnow()
        self._repo.put_analysis(attempt)

        record.status = (
            RecordStatus.NOT_ASSESSABLE
            if validated.image_quality.level
            in {QualityLevel.POOR, QualityLevel.NOT_ASSESSABLE}
            else RecordStatus.ANALYZED
        )
        record.updated_at = utcnow()
        self._repo.put_record(record)
        return ProcessResult(analysis_id, AnalysisStatus.COMPLETED)

    def _fail(
        self,
        attempt: AnalysisRecord,
        record,
        error_code: str,
        raw_key: str | None = None,
    ) -> ProcessResult:
        attempt.status = AnalysisStatus.FAILED
        attempt.error_code = error_code
        attempt.findings = []
        attempt.image_quality = None
        if raw_key:
            attempt.raw_response_s3_key = raw_key
        attempt.completed_at = utcnow()
        self._repo.put_analysis(attempt)

        record.status = RecordStatus.FAILED
        record.updated_at = utcnow()
        self._repo.put_record(record)
        return ProcessResult(attempt.analysis_id, AnalysisStatus.FAILED)


class _AttemptFailure(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code
