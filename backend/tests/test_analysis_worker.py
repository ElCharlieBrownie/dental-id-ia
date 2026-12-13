"""T-06 worker tests with test doubles only (no Bedrock, no AWS)."""

import hashlib
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from domain.analysis_provider import (
    AnalysisProviderError,
    BedrockAnalysisProvider,
    MockAnalysisProvider,
    ProviderResult,
    build_analysis_provider,
)
from domain.analysis_service import (
    AnalysisWorkerService,
    compute_idempotency_key,
)
from domain.errors import ConflictError
from domain.repository import InMemoryCaseRepository
from domain.schemas import (
    AnalysisStatus,
    CreateCaseRequest,
    CreatePersonRequest,
    CreateRecordRequest,
    RecordStatus,
    utcnow,
)
from domain.services import CaseService
from domain.storage import MockEvidenceStorage
from domain.upload_service import EvidenceUploadService
from handlers.analyze_record import make_api_handler, make_worker_handler

DATA = b"synthetic-dental-image-bytes"
SHA = hashlib.sha256(DATA).hexdigest()


class SpyProvider:
    """Counts calls; delegates to a real provider implementation."""

    simulated = True

    def __init__(self, inner):
        self.inner = inner
        self.calls = 0

    def analyze(self, image_bytes, content_type):
        self.calls += 1
        return self.inner.analyze(image_bytes, content_type)


class FailingProvider:
    simulated = False

    def __init__(self):
        self.calls = 0

    def analyze(self, image_bytes, content_type):
        self.calls += 1
        raise AnalysisProviderError(code="ThrottlingException", retryable=True)


class Ctx:
    aws_request_id = "req-worker-test"


def api_event(method, path):
    return {
        "requestContext": {"http": {"method": method}},
        "rawPath": path,
        "path": path,
        "body": None,
        "queryStringParameters": {},
    }


class WorkerTests(unittest.TestCase):
    def setUp(self):
        self.repo = InMemoryCaseRepository()
        self.cases = CaseService(self.repo)
        self.storage = MockEvidenceStorage()
        self.uploads = EvidenceUploadService(
            self.cases, self.repo, self.storage, presign_ttl_seconds=900
        )
        self.spy = SpyProvider(MockAnalysisProvider())
        self.worker = AnalysisWorkerService(
            self.cases, self.repo, self.storage, self.spy
        )
        self.case = self.cases.create_case(CreateCaseRequest(caseReference="CASO-600"))
        self.person = self.cases.create_person(
            self.case.case_id, CreatePersonRequest(displayReference="AM-DEMO-600")
        )
        presigned = self.uploads.presign_upload(
            self.case.case_id,
            CreateRecordRequest(
                recordType="ANTE_MORTEM",
                personId=self.person.person_id,
                originalFileName="am.png",
                contentType="image/png",
                sizeBytes=len(DATA),
            ),
        )
        self.presigned = presigned
        self.etag = self.storage.simulate_put(presigned.upload_url, DATA, "image/png")
        self.record = self.uploads.confirm_upload(self.case.case_id, presigned.record_id)

    def _process_event(self, worker=None):
        service = worker or self.worker
        return service.process_s3_event(
            self.case.case_id, self.record.record_id, self.presigned.s3_key, self.etag
        )

    def test_valid_event_completes_with_traceability_and_no_bedrock(self):
        result = self._process_event()
        self.assertEqual(result.status, AnalysisStatus.COMPLETED)
        self.assertEqual(self.spy.calls, 1)

        analysis = self.repo.get_analysis(
            self.case.case_id, self.record.record_id, result.analysis_id
        )
        self.assertIsNotNone(analysis)
        assert analysis is not None
        # Traceability (RF-14): evidence, model, prompt, timestamps, key.
        self.assertEqual(analysis.record_id, self.record.record_id)
        self.assertEqual(analysis.case_id, self.case.case_id)
        self.assertEqual(analysis.model_id, "mock-synthetic-demo")
        self.assertEqual(analysis.prompt_version, "mock-v1")
        self.assertTrue(analysis.simulated)
        self.assertEqual(analysis.source_etag, self.etag)
        self.assertEqual(
            analysis.idempotency_key,
            compute_idempotency_key(self.presigned.s3_key, self.etag),
        )
        self.assertIsNotNone(analysis.created_at)
        self.assertIsNotNone(analysis.claimed_at)
        self.assertIsNotNone(analysis.completed_at)
        assert analysis.completed_at and analysis.created_at
        self.assertGreaterEqual(analysis.completed_at, analysis.created_at)
        self.assertTrue(analysis.findings)

        # Raw provider response persisted and parseable to the same findings.
        self.assertIsNotNone(analysis.raw_response_s3_key)
        raw = b"".join(
            self.storage.iter_object_chunks(analysis.raw_response_s3_key)
        )
        parsed = json.loads(raw.decode())
        self.assertEqual(len(parsed["findings"]), len(analysis.findings))

        record = self.cases.get_record(self.case.case_id, self.record.record_id)
        self.assertEqual(record.status, RecordStatus.ANALYZED)

    def test_duplicate_event_does_not_reinvoke_provider(self):
        first = self._process_event()
        second = self._process_event()
        self.assertEqual(first.analysis_id, second.analysis_id)
        self.assertTrue(second.duplicate)
        self.assertEqual(self.spy.calls, 1)

    def test_two_workers_race_only_one_claims(self):
        result = self._process_event()  # baseline completed attempt exists
        self.assertEqual(result.status, AnalysisStatus.COMPLETED)

        # Fresh attempt: create via manual request, then race two claims.
        manual = self.worker.request_analysis(self.case.case_id, self.record.record_id)
        self.assertNotEqual(manual.analysis_id, result.analysis_id)
        first_claim = self.repo.try_claim_analysis(
            self.case.case_id, self.record.record_id, manual.analysis_id, utcnow()
        )
        second_claim = self.repo.try_claim_analysis(
            self.case.case_id, self.record.record_id, manual.analysis_id, utcnow()
        )
        self.assertTrue(first_claim)
        self.assertFalse(second_claim)

        # The worker that lost the race reports duplicate without provider call.
        calls_before = self.spy.calls
        lost = self.worker.process_attempt(
            self.case.case_id, self.record.record_id, manual.analysis_id
        )
        self.assertTrue(lost.duplicate)
        self.assertEqual(self.spy.calls, calls_before)

    def test_provider_failure_marks_failed_without_findings(self):
        failing = FailingProvider()
        worker = AnalysisWorkerService(self.cases, self.repo, self.storage, failing)
        result = worker.process_s3_event(
            self.case.case_id, self.record.record_id, self.presigned.s3_key, self.etag
        )
        self.assertEqual(result.status, AnalysisStatus.FAILED)
        analysis = self.repo.get_analysis(
            self.case.case_id, self.record.record_id, result.analysis_id
        )
        assert analysis is not None
        self.assertEqual(analysis.error_code, "ThrottlingException")
        self.assertEqual(analysis.findings, [])
        record = self.cases.get_record(self.case.case_id, self.record.record_id)
        self.assertEqual(record.status, RecordStatus.FAILED)

    def test_failed_attempt_recovers_only_via_manual_reanalysis(self):
        failing = FailingProvider()
        worker = AnalysisWorkerService(self.cases, self.repo, self.storage, failing)
        failed = worker.process_s3_event(
            self.case.case_id, self.record.record_id, self.presigned.s3_key, self.etag
        )
        self.assertEqual(failed.status, AnalysisStatus.FAILED)

        # Duplicate S3 event must NOT auto-retry the failed attempt.
        again = worker.process_s3_event(
            self.case.case_id, self.record.record_id, self.presigned.s3_key, self.etag
        )
        self.assertTrue(again.duplicate)
        self.assertEqual(failing.calls, 1)

        # Manual re-analysis creates a NEW attempt that can succeed.
        retry_service = AnalysisWorkerService(
            self.cases, self.repo, self.storage, self.spy
        )
        manual = retry_service.request_analysis(self.case.case_id, self.record.record_id)
        self.assertNotEqual(manual.analysis_id, failed.analysis_id)
        recovered = retry_service.process_attempt(
            self.case.case_id, self.record.record_id, manual.analysis_id
        )
        self.assertEqual(recovered.status, AnalysisStatus.COMPLETED)

    def test_manual_request_returns_active_attempt_without_duplicating(self):
        first = self.worker.request_analysis(self.case.case_id, self.record.record_id)
        second = self.worker.request_analysis(self.case.case_id, self.record.record_id)
        self.assertEqual(first.analysis_id, second.analysis_id)
        self.assertEqual(first.status, AnalysisStatus.PENDING)

    def test_manual_request_on_pending_upload_conflicts(self):
        presigned = self.uploads.presign_upload(
            self.case.case_id,
            CreateRecordRequest(
                recordType="POST_MORTEM",
                originalFileName="pm.png",
                contentType="image/png",
                sizeBytes=len(DATA),
            ),
        )
        with self.assertRaises(ConflictError):
            self.worker.request_analysis(self.case.case_id, presigned.record_id)

    def test_bedrock_provider_is_never_constructed_or_called_locally(self):
        # Selection defaults to the mock provider.
        default_provider = build_analysis_provider(None, "amazon.nova-lite-v1:0", 3072)
        self.assertIsInstance(default_provider, MockAnalysisProvider)
        # The Bedrock provider exists but stays dormant: client is lazy and
        # analyze() is never called in this suite. Assert laziness only.
        bedrock = BedrockAnalysisProvider(model_id="amazon.nova-lite-v1:0")
        self.assertIsNone(bedrock._client)
        self.assertFalse(bedrock.simulated)

    def test_worker_handler_parses_s3_event_and_ignores_foreign_keys(self):
        handler = make_worker_handler(self.worker)
        event = {
            "Records": [
                {
                    "s3": {
                        "object": {
                            "key": self.presigned.s3_key,
                            "eTag": self.etag,
                        }
                    }
                },
                {"s3": {"object": {"key": "unrelated/file.png", "eTag": "x"}}},
            ]
        }
        result = handler(event, Ctx())
        self.assertEqual(len(result["processed"]), 1)
        self.assertEqual(result["ignored"], 1)
        self.assertEqual(self.spy.calls, 1)

    def test_api_handler_returns_202_and_invokes_worker_async(self):
        payloads = []
        api = make_api_handler(self.worker, lambda payload: payloads.append(payload))
        path = f"/cases/{self.case.case_id}/records/{self.record.record_id}/analyze"
        resp = api(api_event("POST", path), Ctx())
        self.assertEqual(resp["statusCode"], 202, resp)
        body = json.loads(resp["body"])
        self.assertEqual(body["status"], "PROCESSING")
        self.assertEqual(len(payloads), 1)
        self.assertEqual(payloads[0]["analysisId"], body["analysisId"])
        # Async means the provider was not called by the API handler itself.
        self.assertEqual(self.spy.calls, 0)


if __name__ == "__main__":
    unittest.main()
