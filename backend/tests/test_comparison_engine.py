"""T-07 deterministic comparison engine tests (synthetic fixtures only)."""

import hashlib
import json
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from domain.analysis_provider import ProviderResult
from domain.analysis_service import AnalysisWorkerService
from domain.comparison import compare_findings
from domain.comparison_service import ComparisonService
from domain.errors import NotFoundError, UnprocessableError
from domain.repository import InMemoryCaseRepository
from domain.schemas import (
    CreateCaseRequest,
    CreatePersonRequest,
    CreateRecordRequest,
    Finding,
)
from domain.services import CaseService
from domain.storage import MockEvidenceStorage
from domain.upload_service import EvidenceUploadService
from handlers import compare_records

FIXED_NOW = datetime(2026, 12, 13, 12, 0, tzinfo=timezone.utc)
DATA = b"synthetic-dental-image-bytes"


def finding(fdi, presence="PRESENT", restoration=False, crown=False, endo=False):
    return Finding(
        fdiCode=fdi,
        presence=presence,
        restorationVisible=restoration,
        crownVisible=crown,
        endodonticTreatmentVisible=endo,
        confidence="HIGH",
        note="fixture",
    )


def compare(am, pm):
    return compare_findings(
        case_id="case-1",
        ante_mortem_record_id="am-1",
        post_mortem_record_id="pm-1",
        am_analysis_id="ana-am",
        pm_analysis_id="ana-pm",
        am_findings=am,
        pm_findings=pm,
        created_at=FIXED_NOW,
    )


def tooth(result, fdi):
    return next(t for t in result.tooth_results if t.fdi_code == fdi)


def characteristic(result, fdi, name):
    return next(c for c in tooth(result, fdi).characteristics if c.characteristic == name)


class EngineTests(unittest.TestCase):
    def test_exact_matches_are_concordant(self):
        findings = [finding("11"), finding("16", presence="ABSENT")]
        result = compare(findings, findings)
        self.assertEqual(result.counts.concordant, 2)
        self.assertEqual(result.counts.discrepant, 0)
        self.assertEqual(result.characteristic_counts.concordant, 8)

    def test_discordant_presence_is_documented_not_exclusion(self):
        result = compare([finding("18", presence="ABSENT")], [finding("18")])
        self.assertEqual(tooth(result, "18").status.value, "DISCREPANT")
        presence = characteristic(result, "18", "presence")
        self.assertEqual(presence.status.value, "DISCORDANT")
        self.assertIn("no implica exclusión", result.tooth_results[0].characteristics[1].justification + presence.justification + " ".join(result.limitations))

    def test_discordant_characteristic(self):
        result = compare(
            [finding("16", crown=True)],
            [finding("16", crown=False)],
        )
        self.assertEqual(tooth(result, "16").status.value, "DISCREPANT")
        self.assertEqual(tooth(result, "16").discrepant_characteristics, ["crownVisible"])
        crown = characteristic(result, "16", "crownVisible")
        self.assertEqual(crown.status.value, "DISCORDANT")
        self.assertIn("especialista", crown.justification)

    def test_omitted_tooth_is_indeterminate_never_absent(self):
        result = compare([finding("46")], [])
        item = tooth(result, "46")
        self.assertEqual(item.status.value, "INDETERMINATE")
        self.assertIn("omitida", characteristic(result, "46", "presence").justification)
        self.assertNotIn("ausencia dental", characteristic(result, "46", "presence").justification.split("no ausencia dental")[0][-30:])
        self.assertEqual(result.counts.discrepant, 0)

    def test_explicit_unknown_is_not_comparable_not_discrepant(self):
        result = compare(
            [finding("36", presence="UNKNOWN", restoration=None, crown=None, endo=None)],
            [finding("36")],
        )
        item = tooth(result, "36")
        self.assertEqual(item.status.value, "NOT_ASSESSABLE")
        self.assertEqual(
            characteristic(result, "36", "presence").status.value, "NOT_COMPARABLE"
        )
        self.assertEqual(result.counts.discrepant, 0)

    def test_null_characteristic_is_not_comparable_but_tooth_concordant(self):
        result = compare(
            [finding("24", restoration=True)],
            [finding("24", restoration=None)],
        )
        self.assertEqual(
            characteristic(result, "24", "restorationVisible").status.value,
            "NOT_COMPARABLE",
        )
        self.assertEqual(tooth(result, "24").status.value, "CONCORDANT")

    def test_no_findings_no_comparable_teeth(self):
        result = compare([], [])
        self.assertEqual(result.tooth_results, [])
        self.assertEqual(result.counts.concordant, 0)
        self.assertIn("no constituye una identificación", result.summary)
        self.assertIn("especialista", result.warning)

    def test_deterministic_same_inputs_same_output(self):
        am = [finding("11"), finding("16", crown=True)]
        pm = [finding("11"), finding("16", crown=False)]
        first = compare(am, pm)
        second = compare(am, pm)
        self.assertEqual(first.comparison_id, second.comparison_id)
        self.assertEqual(
            first.model_dump(mode="json", by_alias=True),
            second.model_dump(mode="json", by_alias=True),
        )

    def test_duplicate_fdi_input_rejected(self):
        with self.assertRaises(ValueError):
            compare([finding("11"), finding("11")], [finding("11")])

    def test_no_identity_probability_language(self):
        result = compare([finding("11")], [finding("11")])
        # The word may appear only inside the explicit negation in limitations.
        self.assertIn("sin valoración de probabilidad de identidad", result.limitations[-1])
        self.assertNotIn("%", result.summary)
        self.assertNotIn("puntuación de identidad", result.summary.lower())


class StubProvider:
    simulated = True

    def __init__(self, payload):
        self.payload = payload
        self.calls = 0

    def analyze(self, image_bytes, content_type):
        self.calls += 1
        return ProviderResult(
            raw_text=json.dumps(self.payload),
            model_id="test-stub",
            prompt_version="test-v1",
            simulated=True,
        )


def payload(findings):
    return {
        "imageQuality": {"level": "GOOD", "limitations": []},
        "findings": [
            {
                "fdiCode": f.fdi_code,
                "presence": f.presence.value,
                "restorationVisible": f.restoration_visible,
                "crownVisible": f.crown_visible,
                "endodonticTreatmentVisible": f.endodontic_treatment_visible,
                "confidence": "HIGH",
                "note": "fixture",
            }
            for f in findings
        ],
    }


class Ctx:
    aws_request_id = "req-compare-test"


def event(method, path, body=None):
    return {
        "requestContext": {"http": {"method": method}},
        "rawPath": path,
        "path": path,
        "body": json.dumps(body) if body is not None else None,
        "queryStringParameters": {},
    }


class ServiceAndHandlerTests(unittest.TestCase):
    def setUp(self):
        self.repo = InMemoryCaseRepository()
        self.cases = CaseService(self.repo)
        self.storage = MockEvidenceStorage()
        self.uploads = EvidenceUploadService(
            self.cases, self.repo, self.storage, presign_ttl_seconds=900
        )
        self.comparisons = ComparisonService(self.cases, self.repo)
        self.case = self.cases.create_case(CreateCaseRequest(caseReference="CASO-700"))
        self.person = self.cases.create_person(
            self.case.case_id, CreatePersonRequest(displayReference="AM-DEMO-700")
        )

    def _analyzed_record(self, record_type, findings, file_name, data):
        provider = StubProvider(payload(findings))
        worker = AnalysisWorkerService(self.cases, self.repo, self.storage, provider)
        presigned = self.uploads.presign_upload(
            self.case.case_id,
            CreateRecordRequest(
                recordType=record_type,
                personId=self.person.person_id if record_type == "ANTE_MORTEM" else None,
                originalFileName=file_name,
                contentType="image/png",
                sizeBytes=len(data),
            ),
        )
        etag = self.storage.simulate_put(presigned.upload_url, data, "image/png")
        self.uploads.confirm_upload(self.case.case_id, presigned.record_id)
        worker.process_s3_event(
            self.case.case_id, presigned.record_id, presigned.s3_key, etag
        )
        return presigned.record_id

    def _fixture_pair(self):
        am_id = self._analyzed_record(
            "ANTE_MORTEM",
            [finding("11"), finding("16", crown=True), finding("18", presence="ABSENT")],
            "am.png",
            b"am-image-bytes",
        )
        pm_id = self._analyzed_record(
            "POST_MORTEM",
            [finding("11"), finding("16", crown=False), finding("18")],
            "pm.png",
            b"pm-image-bytes-different",
        )
        return am_id, pm_id

    def test_service_comparison_and_idempotent_recreate(self):
        am_id, pm_id = self._fixture_pair()
        first = self.comparisons.create_comparison(self.case.case_id, am_id, pm_id)
        self.assertEqual(first.counts.concordant, 1)
        self.assertEqual(first.counts.discrepant, 2)
        self.assertEqual(first.engine_version, "1")

        second = self.comparisons.create_comparison(self.case.case_id, am_id, pm_id)
        self.assertEqual(first.comparison_id, second.comparison_id)
        self.assertEqual(len(self.comparisons.list_comparisons(self.case.case_id)), 1)

    def test_cross_case_and_wrong_type_and_incomplete_rejected(self):
        am_id, pm_id = self._fixture_pair()
        other = self.cases.create_case(CreateCaseRequest(caseReference="CASO-701"))
        with self.assertRaises(NotFoundError):
            self.comparisons.create_comparison(other.case_id, am_id, pm_id)
        with self.assertRaises(UnprocessableError):
            self.comparisons.create_comparison(self.case.case_id, pm_id, am_id)

        pending = self.uploads.presign_upload(
            self.case.case_id,
            CreateRecordRequest(
                recordType="POST_MORTEM",
                originalFileName="pm2.png",
                contentType="image/png",
                sizeBytes=len(DATA),
            ),
        )
        with self.assertRaises(UnprocessableError):
            self.comparisons.create_comparison(self.case.case_id, am_id, pending.record_id)

    def test_handler_post_get_flow(self):
        am_id, pm_id = self._fixture_pair()
        handler = compare_records.make_handler(self.comparisons)
        case_id = self.case.case_id

        created = handler(
            event(
                "POST",
                f"/cases/{case_id}/comparisons",
                {"anteMortemRecordId": am_id, "postMortemRecordId": pm_id},
            ),
            Ctx(),
        )
        self.assertEqual(created["statusCode"], 201, created)
        body = json.loads(created["body"])
        self.assertTrue(body["toothResults"])
        self.assertIn("no constituye una identificación", body["summary"])

        fetched = handler(event("GET", f"/cases/{case_id}/comparisons/{body['comparisonId']}"), Ctx())
        self.assertEqual(fetched["statusCode"], 200)

        invalid = handler(event("POST", f"/cases/{case_id}/comparisons", {"x": 1}), Ctx())
        self.assertEqual(invalid["statusCode"], 400)


if __name__ == "__main__":
    unittest.main()
