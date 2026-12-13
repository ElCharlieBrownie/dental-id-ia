"""Static checks for the T-02 SAM template (no AWS calls).

Run with:  python -m unittest discover -s backend/tests -v
Requires PyYAML locally (declared here only for tests; not a Lambda dep).
"""

import unittest
from pathlib import Path

try:
    import yaml
except ImportError:  # pragma: no cover
    yaml = None


if yaml is not None:
    # Tolerate CloudFormation intrinsic tags (!Ref, !Sub, !GetAtt, ...)
    # by constructing their underlying scalar/sequence/mapping values.
    class _CfnLoader(yaml.SafeLoader):
        pass

    def _construct_unknown(loader, _tag_suffix, node):
        if isinstance(node, yaml.ScalarNode):
            return loader.construct_scalar(node)
        if isinstance(node, yaml.SequenceNode):
            return loader.construct_sequence(node)
        return loader.construct_mapping(node)

    _CfnLoader.add_multi_constructor("!", _construct_unknown)
else:  # pragma: no cover
    _CfnLoader = None

TEMPLATE_PATH = (
    Path(__file__).resolve().parents[2] / "infrastructure" / "template.yaml"
)

EXPECTED_ROUTES = {
    ("POST", "/cases"),
    ("GET", "/cases"),
    ("GET", "/cases/{caseId}"),
    ("PATCH", "/cases/{caseId}"),
    ("POST", "/cases/{caseId}/persons"),
    ("GET", "/cases/{caseId}/persons"),
    ("GET", "/cases/{caseId}/persons/{personId}"),
    ("POST", "/cases/{caseId}/records"),
    ("POST", "/cases/{caseId}/records/presign"),
    ("POST", "/cases/{caseId}/records/{recordId}/confirm"),
    ("GET", "/cases/{caseId}/records"),
    ("GET", "/cases/{caseId}/records/{recordId}"),
    ("GET", "/cases/{caseId}/records/{recordId}/download-url"),
    ("POST", "/cases/{caseId}/records/{recordId}/analyze"),
    ("POST", "/cases/{caseId}/comparisons"),
    ("GET", "/cases/{caseId}/comparisons"),
    ("GET", "/cases/{caseId}/comparisons/{comparisonId}"),
}


@unittest.skipUnless(yaml is not None, "PyYAML not installed in this environment")
class TemplateTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = TEMPLATE_PATH.read_text(encoding="utf-8")
        cls.doc = yaml.load(cls.raw, Loader=_CfnLoader)
        cls.resources = cls.doc["Resources"]

    def test_model_is_single_region_default_and_mock_is_default(self):
        params = self.doc["Parameters"]
        self.assertEqual(params["ModelId"]["Default"], "amazon.nova-lite-v1:0")
        self.assertEqual(params["AnalysisMode"]["Default"], "mock")
        self.assertEqual(params["StorageBackend"]["Default"], "mock")
        self.assertEqual(
            set(params["StorageBackend"]["AllowedValues"]), {"mock", "s3"}
        )
        # The cross-region profile name may appear in warning text, but
        # neither the default nor any Bedrock resource may use it.
        self.assertFalse(
            params["ModelId"]["Default"].startswith(("us.", "global."))
        )
        self.assertNotIn("foundation-model/us.", self.raw)
        self.assertNotIn("foundation-model/global.", self.raw)

    def test_bucket_is_fully_private_and_encrypted(self):
        bucket = self.resources["EvidenceBucket"]["Properties"]
        block = bucket["PublicAccessBlockConfiguration"]
        for key in (
            "BlockPublicAcls",
            "IgnorePublicAcls",
            "BlockPublicPolicy",
            "RestrictPublicBuckets",
        ):
            self.assertIs(block[key], True, key)
        encryption = bucket["BucketEncryption"]["ServerSideEncryptionConfiguration"][0]
        self.assertEqual(
            encryption["ServerSideEncryptionByDefault"]["SSEAlgorithm"], "AES256"
        )

    def test_table_is_pay_per_request_with_gsi1(self):
        table = self.resources["DentalIdTable"]["Properties"]
        self.assertEqual(table["BillingMode"], "PAY_PER_REQUEST")
        gsi = table["GlobalSecondaryIndexes"][0]
        self.assertEqual(gsi["IndexName"], "GSI1")

    def test_all_design_routes_present(self):
        routes = set()
        for resource in self.resources.values():
            if resource.get("Type") != "AWS::Serverless::Function":
                continue
            for event in (resource["Properties"].get("Events") or {}).values():
                if event.get("Type") == "HttpApi":
                    props = event["Properties"]
                    routes.add((props["Method"].upper(), props["Path"]))
        self.assertEqual(routes, EXPECTED_ROUTES)

    def test_worker_triggered_by_s3_cases_prefix(self):
        worker = self.resources["AnalyzeRecordWorkerFunction"]["Properties"]
        trigger = worker["Events"]["EvidenceCreated"]
        self.assertEqual(trigger["Type"], "S3")
        rules = trigger["Properties"]["Filter"]["S3Key"]["Rules"]
        self.assertIn({"Name": "prefix", "Value": "cases/"}, rules)

    def test_no_wildcard_iam_actions(self):
        self.assertNotIn("bedrock:*", self.raw)
        self.assertNotIn("s3:*", self.raw)
        self.assertNotIn("dynamodb:*", self.raw)
        self.assertNotIn('"Action": "*"', self.raw)


if __name__ == "__main__":
    unittest.main()
