"""T-03 schema tests. Run: python -m unittest discover -s backend/tests -v"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from pydantic import ValidationError

from domain.schemas import (
    MAX_IMAGE_BYTES,
    AnalysisOutput,
    CaseFile,
    CreateCaseRequest,
    CreateRecordRequest,
    DentalRecord,
    RecordType,
    UpdateCaseRequest,
)


def finding(fdi="11", **overrides):
    base = {
        "fdiCode": fdi,
        "presence": "PRESENT",
        "restorationVisible": False,
        "crownVisible": None,
        "endodonticTreatmentVisible": None,
        "confidence": "MEDIUM",
        "note": "visible",
    }
    base.update(overrides)
    return base


class SchemaTests(unittest.TestCase):
    def test_valid_case_and_person_shapes(self):
        case = CaseFile(caseId="c1", caseReference="CASO-001")
        self.assertEqual(case.status.value, "OPEN")
        req = CreateRecordRequest(
            recordType="ANTE_MORTEM",
            personId="p1",
            originalFileName="am.png",
            contentType="image/png",
            sizeBytes=1024,
        )
        self.assertIs(req.record_type, RecordType.ANTE_MORTEM)

    def test_extra_fields_forbidden(self):
        with self.assertRaises(ValidationError):
            CreateCaseRequest.model_validate({"caseReference": "X-1", "patientName": "Nadie"})

    def test_case_reference_pattern_rejects_spaces_and_pii_like_text(self):
        with self.assertRaises(ValidationError):
            CreateCaseRequest.model_validate({"caseReference": "caso con espacios"})

    def test_update_requires_at_least_one_updatable_field(self):
        with self.assertRaises(ValidationError):
            UpdateCaseRequest.model_validate({})
        with self.assertRaises(ValidationError):
            UpdateCaseRequest.model_validate({"caseReference": "HACK-1"})
        ok = UpdateCaseRequest.model_validate({"description": None})
        self.assertIn("description", ok.model_fields_set)

    def test_fdi_validation(self):
        for bad in ["00", "19", "49", "50", "51", "99", "1", "111", "ab"]:
            with self.assertRaises(ValidationError, msg=bad):
                AnalysisOutput.model_validate(
                    {
                        "imageQuality": {"level": "GOOD", "limitations": []},
                        "findings": [finding(fdi=bad)],
                    }
                )

    def test_duplicate_fdi_rejected(self):
        with self.assertRaises(ValidationError):
            AnalysisOutput.model_validate(
                {
                    "imageQuality": {"level": "GOOD", "limitations": []},
                    "findings": [finding("11"), finding("11")],
                }
            )

    def test_omitted_teeth_are_not_invented(self):
        output = AnalysisOutput.model_validate(
            {
                "imageQuality": {"level": "LIMITED", "limitations": ["parcial"]},
                "findings": [finding("11")],
            }
        )
        self.assertEqual(len(output.findings), 1)  # omitted != ABSENT

    def test_characteristics_must_be_bool_or_null(self):
        with self.assertRaises(ValidationError):
            AnalysisOutput.model_validate(
                {
                    "imageQuality": {"level": "GOOD", "limitations": []},
                    "findings": [finding(restorationVisible="yes")],
                }
            )

    def test_record_person_rules_at_schema_level(self):
        # PM with person -> invalid at model level too
        with self.assertRaises(ValidationError):
            DentalRecord(
                recordId="r1",
                caseId="c1",
                personId="p1",
                recordType="POST_MORTEM",
                originalFileName="pm.png",
                contentType="image/png",
                sizeBytes=10,
            )
        # AM without person -> invalid
        with self.assertRaises(ValidationError):
            DentalRecord(
                recordId="r2",
                caseId="c1",
                recordType="ANTE_MORTEM",
                originalFileName="am.png",
                contentType="image/png",
                sizeBytes=10,
            )

    def test_image_metadata_limits(self):
        with self.assertRaises(ValidationError):
            CreateRecordRequest.model_validate(
                {
                    "recordType": "POST_MORTEM",
                    "originalFileName": "pm.gif",
                    "contentType": "image/gif",
                    "sizeBytes": 10,
                }
            )
        with self.assertRaises(ValidationError):
            CreateRecordRequest.model_validate(
                {
                    "recordType": "POST_MORTEM",
                    "originalFileName": "pm.png",
                    "contentType": "image/png",
                    "sizeBytes": MAX_IMAGE_BYTES + 1,
                }
            )
        with self.assertRaises(ValidationError):
            CreateRecordRequest.model_validate(
                {
                    "recordType": "POST_MORTEM",
                    "originalFileName": "carpeta/pm.png",
                    "contentType": "image/png",
                    "sizeBytes": 10,
                }
            )

    def test_sha256_pattern(self):
        with self.assertRaises(ValidationError):
            DentalRecord(
                recordId="r3",
                caseId="c1",
                recordType="POST_MORTEM",
                originalFileName="pm.png",
                contentType="image/png",
                sizeBytes=10,
                sha256="XYZ",
            )


if __name__ == "__main__":
    unittest.main()
