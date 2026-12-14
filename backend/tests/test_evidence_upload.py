"""T-05 evidence upload tests against MockEvidenceStorage (no AWS)."""

import hashlib
import json
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from pydantic import ValidationError

from domain.errors import ConflictError, UnprocessableError
from domain.repository import InMemoryCaseRepository
from domain.schemas import (
    ConfirmUploadRequest,
    CreateCaseRequest,
    CreatePersonRequest,
    CreateRecordRequest,
    RecordStatus,
)
from domain.services import CaseService
from domain.storage import MockEvidenceStorage, StorageMismatchError, UrlExpiredError
from domain.upload_service import EvidenceUploadService
from handlers import upload_record

DATA = b"synthetic-dental-image-bytes"
SHA = hashlib.sha256(DATA).hexdigest()


class FakeClock:
    def __init__(self):
        self.now = datetime(2026, 12, 13, 12, 0, tzinfo=timezone.utc)

    def __call__(self):
        return self.now

    def advance(self, seconds):
        self.now += timedelta(seconds=seconds)


def event(method, path, body=None):
    return {
        "requestContext": {"http": {"method": method}},
        "rawPath": path,
        "path": path,
        "body": json.dumps(body) if body is not None else None,
        "queryStringParameters": {},
    }


class Ctx:
    aws_request_id = "req-upload-test"


class EvidenceUploadTests(unittest.TestCase):
    def setUp(self):
        self.clock = FakeClock()
        self.repo = InMemoryCaseRepository()
        self.service = CaseService(self.repo)
        self.storage = MockEvidenceStorage(now_fn=self.clock)
        self.uploads = EvidenceUploadService(
            self.service, self.repo, self.storage, presign_ttl_seconds=900
        )
        self.case = self.service.create_case(CreateCaseRequest(caseReference="CASO-500"))
        self.person = self.service.create_person(
            self.case.case_id, CreatePersonRequest(displayReference="AM-DEMO-500")
        )

    def _presign_am(self, size=None, file_name="am.png"):
        return self.uploads.presign_upload(
            self.case.case_id,
            CreateRecordRequest(
                recordType="ANTE_MORTEM",
                personId=self.person.person_id,
                originalFileName=file_name,
                contentType="image/png",
                sizeBytes=len(DATA) if size is None else size,
            ),
        )

    def _upload_ok(self, result):
        return self.storage.simulate_put(result.upload_url, DATA, "image/png")

    # ------------------------------------------------------------ happy path
    def test_presign_confirm_and_idempotent_reconfirm(self):
        result = self._presign_am()
        self.assertIn("mock-s3.local", result.upload_url)
        self.assertEqual(result.expires_in_seconds, 900)
        self._upload_ok(result)

        record = self.uploads.confirm_upload(
            self.case.case_id, result.record_id, ConfirmUploadRequest(sha256=SHA)
        )
        self.assertEqual(record.status.value, "UPLOADED")
        self.assertEqual(record.sha256, SHA)

        again = self.uploads.confirm_upload(
            self.case.case_id, result.record_id, ConfirmUploadRequest(sha256=SHA)
        )
        self.assertEqual(again.record_id, record.record_id)

    def test_analyzed_record_without_hash_computes_and_persists_hash_without_state_regression(self):
        result = self._presign_am()
        self._upload_ok(result)
        record = self.service.get_record(self.case.case_id, result.record_id)
        record.status = RecordStatus.ANALYZED
        self.repo.put_record(record)

        confirmed = self.uploads.confirm_upload(self.case.case_id, result.record_id)

        persisted = self.service.get_record(self.case.case_id, result.record_id)
        self.assertEqual(confirmed.sha256, SHA)
        self.assertEqual(persisted.sha256, SHA)
        self.assertEqual(confirmed.status, RecordStatus.ANALYZED)
        self.assertEqual(persisted.status, RecordStatus.ANALYZED)
        self.assertEqual(
            b"".join(self.storage.iter_object_chunks(result.s3_key)),
            DATA,
        )

    def test_analyzed_record_with_hash_remains_idempotent(self):
        result = self._presign_am()
        self._upload_ok(result)
        self.uploads.confirm_upload(self.case.case_id, result.record_id)
        record = self.service.get_record(self.case.case_id, result.record_id)
        record.status = RecordStatus.ANALYZED
        self.repo.put_record(record)

        confirmed = self.uploads.confirm_upload(
            self.case.case_id, result.record_id, ConfirmUploadRequest(sha256=SHA)
        )

        self.assertEqual(confirmed.status, RecordStatus.ANALYZED)
        self.assertEqual(confirmed.sha256, SHA)
        with self.assertRaises(UnprocessableError):
            self.uploads.confirm_upload(
                self.case.case_id,
                result.record_id,
                ConfirmUploadRequest(sha256="0" * 64),
            )
        self.assertEqual(record.status, RecordStatus.ANALYZED)
        self.assertEqual(record.sha256, SHA)

    def test_analyzed_record_without_hash_rejects_incorrect_declared_hash_preserving_status(self):
        result = self._presign_am()
        self._upload_ok(result)
        record = self.service.get_record(self.case.case_id, result.record_id)
        record.status = RecordStatus.ANALYZED
        self.repo.put_record(record)

        with self.assertRaises(UnprocessableError):
            self.uploads.confirm_upload(
                self.case.case_id,
                result.record_id,
                ConfirmUploadRequest(sha256="0" * 64),
            )

        persisted = self.service.get_record(self.case.case_id, result.record_id)
        self.assertEqual(persisted.status, RecordStatus.ANALYZED)
        self.assertIsNone(persisted.sha256)

    def test_analyzed_record_without_hash_rejects_missing_object_preserving_status(self):
        result = self._presign_am()
        record = self.service.get_record(self.case.case_id, result.record_id)
        record.status = RecordStatus.ANALYZED
        self.repo.put_record(record)

        with self.assertRaises(UnprocessableError):
            self.uploads.confirm_upload(self.case.case_id, result.record_id)

        persisted = self.service.get_record(self.case.case_id, result.record_id)
        self.assertEqual(persisted.status, RecordStatus.ANALYZED)
        self.assertIsNone(persisted.sha256)

    def test_duplicate_content_on_analyzed_record_still_conflicts_without_changing_status(self):
        first = self._presign_am()
        self._upload_ok(first)
        self.uploads.confirm_upload(self.case.case_id, first.record_id)

        duplicate = self._presign_am(file_name="am-duplicate.png")
        self._upload_ok(duplicate)
        record = self.service.get_record(self.case.case_id, duplicate.record_id)
        record.status = RecordStatus.ANALYZED
        self.repo.put_record(record)

        with self.assertRaises(ConflictError):
            self.uploads.confirm_upload(self.case.case_id, duplicate.record_id)

        persisted = self.service.get_record(self.case.case_id, duplicate.record_id)
        self.assertEqual(persisted.status, RecordStatus.ANALYZED)
        self.assertIsNone(persisted.sha256)

    def test_download_url_after_upload_and_conflict_before(self):
        result = self._presign_am()
        with self.assertRaises(ConflictError):
            self.uploads.create_download_url(self.case.case_id, result.record_id)

        self._upload_ok(result)
        self.uploads.confirm_upload(self.case.case_id, result.record_id)
        download = self.uploads.create_download_url(self.case.case_id, result.record_id)
        self.assertEqual(self.storage.simulate_get(download.download_url), DATA)

    def test_pm_candidate_upload_without_person(self):
        result = self.uploads.presign_upload(
            self.case.case_id,
            CreateRecordRequest(
                recordType="POST_MORTEM",
                originalFileName="pm.png",
                contentType="image/png",
                sizeBytes=len(DATA),
            ),
        )
        self._upload_ok(result)
        record = self.uploads.confirm_upload(self.case.case_id, result.record_id)
        self.assertEqual(record.status.value, "UPLOADED")
        self.assertIsNone(record.person_id)

    # -------------------------------------------------------------- failures
    def test_expired_url_blocks_put_and_confirm_reports_not_found(self):
        result = self._presign_am()
        self.clock.advance(901)
        with self.assertRaises(UrlExpiredError):
            self.storage.simulate_put(result.upload_url, DATA, "image/png")

        with self.assertRaises(UnprocessableError):
            self.uploads.confirm_upload(self.case.case_id, result.record_id)
        record = self.service.get_record(self.case.case_id, result.record_id)
        self.assertEqual(record.status.value, "PENDING_UPLOAD")  # retryable

    def test_mock_put_rejects_content_type_mismatch(self):
        result = self._presign_am()
        with self.assertRaises(StorageMismatchError):
            self.storage.simulate_put(result.upload_url, DATA, "image/jpeg")

    def test_confirm_size_mismatch_fails_record(self):
        result = self._presign_am(size=len(DATA) + 10)
        self._upload_ok(result)
        with self.assertRaises(UnprocessableError):
            self.uploads.confirm_upload(self.case.case_id, result.record_id)
        record = self.service.get_record(self.case.case_id, result.record_id)
        self.assertEqual(record.status.value, "FAILED")

    def test_confirm_content_type_mismatch_fails_record(self):
        result = self._presign_am()
        self.storage.put_object_bytes(result.s3_key, DATA, "image/jpeg")
        with self.assertRaises(UnprocessableError):
            self.uploads.confirm_upload(self.case.case_id, result.record_id)
        record = self.service.get_record(self.case.case_id, result.record_id)
        self.assertEqual(record.status.value, "FAILED")

    def test_confirm_sha_mismatch_fails_record(self):
        result = self._presign_am()
        self._upload_ok(result)
        with self.assertRaises(UnprocessableError):
            self.uploads.confirm_upload(
                self.case.case_id,
                result.record_id,
                ConfirmUploadRequest(sha256="0" * 64),
            )
        record = self.service.get_record(self.case.case_id, result.record_id)
        self.assertEqual(record.status.value, "FAILED")
        self.assertIsNone(record.sha256)

    def test_duplicate_content_in_case_conflict(self):
        first = self._presign_am()
        self._upload_ok(first)
        self.uploads.confirm_upload(self.case.case_id, first.record_id)

        second = self._presign_am(file_name="am-copia.png")
        self._upload_ok(second)
        with self.assertRaises(ConflictError):
            self.uploads.confirm_upload(self.case.case_id, second.record_id)

    def test_presign_association_rules(self):
        with self.assertRaises(UnprocessableError):
            self.uploads.presign_upload(
                self.case.case_id,
                CreateRecordRequest(
                    recordType="ANTE_MORTEM",
                    originalFileName="am.png",
                    contentType="image/png",
                    sizeBytes=len(DATA),
                ),
            )
        with self.assertRaises(UnprocessableError):
            self.uploads.presign_upload(
                self.case.case_id,
                CreateRecordRequest(
                    recordType="POST_MORTEM",
                    personId=self.person.person_id,
                    originalFileName="pm.png",
                    contentType="image/png",
                    sizeBytes=len(DATA),
                ),
            )

    def test_extension_must_match_declared_content_type(self):
        with self.assertRaises(ValidationError):
            CreateRecordRequest(
                recordType="POST_MORTEM",
                originalFileName="pm.png",
                contentType="image/jpeg",
                sizeBytes=10,
            )
        with self.assertRaises(ValidationError):
            CreateRecordRequest(
                recordType="POST_MORTEM",
                originalFileName="pm.gif",
                contentType="image/png",
                sizeBytes=10,
            )

    # ---------------------------------------------------------------- handler
    def test_handler_presign_confirm_download_flow(self):
        handler = upload_record.make_handler(self.service, self.uploads)
        case_id = self.case.case_id

        presigned = handler(
            event(
                "POST",
                f"/cases/{case_id}/records/presign",
                {
                    "recordType": "ANTE_MORTEM",
                    "personId": self.person.person_id,
                    "originalFileName": "am.png",
                    "contentType": "image/png",
                    "sizeBytes": len(DATA),
                },
            ),
            Ctx(),
        )
        self.assertEqual(presigned["statusCode"], 201, presigned)
        body = json.loads(presigned["body"])
        self.storage.simulate_put(body["uploadUrl"], DATA, "image/png")

        confirmed = handler(
            event(
                "POST",
                f"/cases/{case_id}/records/{body['recordId']}/confirm",
                {"sha256": SHA},
            ),
            Ctx(),
        )
        self.assertEqual(confirmed["statusCode"], 200, confirmed)
        self.assertEqual(json.loads(confirmed["body"])["status"], "UPLOADED")

        download = handler(
            event("GET", f"/cases/{case_id}/records/{body['recordId']}/download-url"),
            Ctx(),
        )
        self.assertEqual(download["statusCode"], 200)
        self.assertIn("mock-s3.local", json.loads(download["body"])["downloadUrl"])


if __name__ == "__main__":
    unittest.main()
