"""T-04 domain service tests (in-memory repository, no AWS)."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from domain.errors import ConflictError, NotFoundError, UnprocessableError
from domain.repository import InMemoryCaseRepository
from domain.schemas import (
    CaseStatus,
    CreateCaseRequest,
    CreatePersonRequest,
    CreateRecordRequest,
    UpdateCaseRequest,
)
from domain.services import CaseService


class CaseServiceTests(unittest.TestCase):
    def setUp(self):
        self.service = CaseService(InMemoryCaseRepository())
        self.case = self.service.create_case(
            CreateCaseRequest(caseReference="CASO-001", description="demo")
        )

    def _person(self, ref="AM-DEMO-001"):
        return self.service.create_person(
            self.case.case_id, CreatePersonRequest(displayReference=ref)
        )

    def _record_req(self, record_type, person_id=None):
        return CreateRecordRequest(
            recordType=record_type,
            personId=person_id,
            originalFileName="img.png",
            contentType="image/png",
            sizeBytes=2048,
        )

    def test_create_and_get_case(self):
        fetched = self.service.get_case(self.case.case_id)
        self.assertEqual(fetched.case_reference, "CASO-001")
        self.assertIn(self.case, self.service.list_cases())

    def test_duplicate_case_reference_conflict(self):
        with self.assertRaises(ConflictError):
            self.service.create_case(CreateCaseRequest(caseReference="CASO-001"))

    def test_missing_case_not_found(self):
        with self.assertRaises(NotFoundError):
            self.service.get_case("nope")

    def test_update_only_allowed_fields(self):
        updated = self.service.update_case(
            self.case.case_id,
            UpdateCaseRequest.model_validate({"status": "CLOSED", "description": "cerrado"}),
        )
        self.assertIs(updated.status, CaseStatus.CLOSED)
        self.assertEqual(updated.description, "cerrado")
        self.assertEqual(updated.case_reference, "CASO-001")

    def test_am_record_requires_person_of_same_case(self):
        with self.assertRaises(UnprocessableError):
            self.service.register_record(self.case.case_id, self._record_req("ANTE_MORTEM"))
        person = self._person()
        record = self.service.register_record(
            self.case.case_id, self._record_req("ANTE_MORTEM", person.person_id)
        )
        self.assertEqual(record.person_id, person.person_id)
        # multiple AM records per person allowed
        second = self.service.register_record(
            self.case.case_id, self._record_req("ANTE_MORTEM", person.person_id)
        )
        self.assertNotEqual(record.record_id, second.record_id)

    def test_pm_record_must_not_have_person_and_multiple_candidates_allowed(self):
        person = self._person()
        with self.assertRaises(UnprocessableError):
            self.service.register_record(
                self.case.case_id, self._record_req("POST_MORTEM", person.person_id)
            )
        first = self.service.register_record(self.case.case_id, self._record_req("POST_MORTEM"))
        second = self.service.register_record(self.case.case_id, self._record_req("POST_MORTEM"))
        self.assertIsNone(first.person_id)
        self.assertNotEqual(first.record_id, second.record_id)

    def test_person_from_other_case_rejected(self):
        other = self.service.create_case(CreateCaseRequest(caseReference="CASO-002"))
        foreign = self.service.create_person(
            other.case_id, CreatePersonRequest(displayReference="AM-OTRA-001")
        )
        with self.assertRaises(NotFoundError):
            self.service.register_record(
                self.case.case_id, self._record_req("ANTE_MORTEM", foreign.person_id)
            )

    def test_duplicate_person_reference_in_case_conflict(self):
        self._person()
        with self.assertRaises(ConflictError):
            self._person()

    def test_closed_case_rejects_new_associations(self):
        self.service.update_case(
            self.case.case_id, UpdateCaseRequest.model_validate({"status": "CLOSED"})
        )
        with self.assertRaises(ConflictError):
            self._person()
        with self.assertRaises(ConflictError):
            self.service.register_record(self.case.case_id, self._record_req("POST_MORTEM"))

    def test_case_detail_aggregate(self):
        person = self._person()
        self.service.register_record(
            self.case.case_id, self._record_req("ANTE_MORTEM", person.person_id)
        )
        detail = self.service.get_case_detail(self.case.case_id)
        self.assertEqual(len(detail["persons"]), 1)
        self.assertEqual(len(detail["records"]), 1)


if __name__ == "__main__":
    unittest.main()
