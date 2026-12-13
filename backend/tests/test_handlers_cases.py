"""T-04 handler tests with simulated API Gateway events (no AWS)."""

import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from domain.repository import InMemoryCaseRepository
from domain.services import CaseService
from handlers import create_case, upload_record


class FakeContext:
    aws_request_id = "req-test"


def event(method, path, body=None, query=None):
    return {
        "requestContext": {"http": {"method": method}},
        "rawPath": path,
        "path": path,
        "body": json.dumps(body) if body is not None else None,
        "queryStringParameters": query or {},
    }


class HandlerTests(unittest.TestCase):
    def setUp(self):
        service = CaseService(InMemoryCaseRepository())
        self.cases = create_case.make_handler(service)
        self.uploads = upload_record.make_handler(service)
        self.ctx = FakeContext()

    def _create_case(self):
        resp = self.cases(
            event("POST", "/cases", {"caseReference": "CASO-100", "description": "demo"}),
            self.ctx,
        )
        self.assertEqual(resp["statusCode"], 201, resp)
        return json.loads(resp["body"])

    def test_create_list_get_case(self):
        created = self._create_case()
        self.assertEqual(created["caseReference"], "CASO-100")

        listed = self.cases(event("GET", "/cases"), self.ctx)
        self.assertEqual(listed["statusCode"], 200)
        self.assertEqual(len(json.loads(listed["body"])["items"]), 1)

        got = self.cases(event("GET", f"/cases/{created['caseId']}"), self.ctx)
        self.assertEqual(got["statusCode"], 200)

    def test_stage_prefixed_path_payload_v1(self):
        # HTTP API payload 1.0 includes the stage in path ("/Prod/cases").
        resp = self.cases(
            {
                "httpMethod": "GET",
                "resource": "/cases",
                "path": "/Prod/cases",
                "queryStringParameters": {},
                "requestContext": {"httpMethod": "GET"},
            },
            self.ctx,
        )
        self.assertEqual(resp["statusCode"], 200, resp)

    def test_validation_error_envelope(self):
        resp = self.cases(event("POST", "/cases", {"caseReference": "con espacios"}), self.ctx)
        self.assertEqual(resp["statusCode"], 400)
        body = json.loads(resp["body"])
        self.assertEqual(body["error"]["code"], "VALIDATION_ERROR")
        self.assertEqual(body["error"]["requestId"], "req-test")

    def test_duplicate_case_conflict_envelope(self):
        self._create_case()
        resp = self.cases(event("POST", "/cases", {"caseReference": "CASO-100"}), self.ctx)
        self.assertEqual(resp["statusCode"], 409)

    def test_not_found_envelope(self):
        resp = self.cases(event("GET", "/cases/nope"), self.ctx)
        self.assertEqual(resp["statusCode"], 404)
        self.assertEqual(json.loads(resp["body"])["error"]["code"], "NOT_FOUND")

    def test_patch_updates_allowed_fields_only(self):
        created = self._create_case()
        resp = self.cases(
            event("PATCH", f"/cases/{created['caseId']}", {"status": "CLOSED"}), self.ctx
        )
        self.assertEqual(resp["statusCode"], 200)
        self.assertEqual(json.loads(resp["body"])["status"], "CLOSED")

        bad = self.cases(
            event("PATCH", f"/cases/{created['caseId']}", {"caseReference": "OTRO-1"}),
            self.ctx,
        )
        self.assertEqual(bad["statusCode"], 400)

    def test_person_and_record_association_flow(self):
        created = self._create_case()
        case_id = created["caseId"]

        person_resp = self.cases(
            event("POST", f"/cases/{case_id}/persons", {"displayReference": "AM-DEMO-100"}),
            self.ctx,
        )
        self.assertEqual(person_resp["statusCode"], 201, person_resp)
        person = json.loads(person_resp["body"])

        am_resp = self.uploads(
            event(
                "POST",
                f"/cases/{case_id}/records",
                {
                    "recordType": "ANTE_MORTEM",
                    "personId": person["personId"],
                    "originalFileName": "am.png",
                    "contentType": "image/png",
                    "sizeBytes": 1000,
                },
            ),
            self.ctx,
        )
        self.assertEqual(am_resp["statusCode"], 201, am_resp)

        pm_resp = self.uploads(
            event(
                "POST",
                f"/cases/{case_id}/records",
                {
                    "recordType": "POST_MORTEM",
                    "personId": person["personId"],
                    "originalFileName": "pm.png",
                    "contentType": "image/png",
                    "sizeBytes": 1000,
                },
            ),
            self.ctx,
        )
        self.assertEqual(pm_resp["statusCode"], 422)

        lst = self.uploads(
            event("GET", f"/cases/{case_id}/records", query={"recordType": "ANTE_MORTEM"}),
            self.ctx,
        )
        self.assertEqual(len(json.loads(lst["body"])["items"]), 1)

    def test_presign_route_returns_mock_url_locally(self):
        created = self._create_case()
        resp = self.uploads(
            event(
                "POST",
                f"/cases/{created['caseId']}/records/presign",
                {
                    "recordType": "POST_MORTEM",
                    "originalFileName": "pm.png",
                    "contentType": "image/png",
                    "sizeBytes": 1000,
                },
            ),
            self.ctx,
        )
        self.assertEqual(resp["statusCode"], 201, resp)
        self.assertIn("mock-s3.local", json.loads(resp["body"])["uploadUrl"])


if __name__ == "__main__":
    unittest.main()
