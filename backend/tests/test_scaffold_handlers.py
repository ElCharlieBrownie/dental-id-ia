"""Remaining inert paths (comparison is T-07).

Run: python -m unittest discover -s backend/tests -v
"""

import importlib
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))


class FakeContext:
    aws_request_id = "local-test-request"


class RemainingStubTests(unittest.TestCase):
    def test_compare_records_unknown_route_404(self):
        module = importlib.import_module("handlers.compare_records")
        result = module.handler(
            {"requestContext": {"http": {"method": "GET"}}, "rawPath": "/nope", "path": "/nope"},
            FakeContext(),
        )
        self.assertEqual(result["statusCode"], 404)

    def test_analyze_worker_ignores_event_without_records(self):
        module = importlib.import_module("handlers.analyze_record")
        # Default wiring is the explicit mock provider + mock storage:
        # importing and calling with an empty event must make no AWS call.
        result = module.worker_handler({"Records": []}, FakeContext())
        self.assertEqual(result, {"processed": [], "ignored": 1})

    def test_analyze_api_unknown_route_returns_404_envelope(self):
        module = importlib.import_module("handlers.analyze_record")
        event = {
            "requestContext": {"http": {"method": "GET"}},
            "rawPath": "/nope",
            "path": "/nope",
            "body": None,
            "queryStringParameters": {},
        }
        result = module.api_handler(event, FakeContext())
        self.assertEqual(result["statusCode"], 404)
        self.assertEqual(json.loads(result["body"])["error"]["code"], "NOT_FOUND")


if __name__ == "__main__":
    unittest.main()
