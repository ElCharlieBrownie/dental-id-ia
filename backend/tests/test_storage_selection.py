"""Explicit storage selection (Part 1): no silent fallback, ever."""

import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from domain.storage import (
    MockEvidenceStorage,
    S3EvidenceStorage,
    StorageConfigError,
    build_evidence_storage,
)


class StorageSelectionTests(unittest.TestCase):
    def test_default_is_mock(self):
        self.assertIsInstance(build_evidence_storage({}), MockEvidenceStorage)

    def test_explicit_mock_ignores_bucket_name(self):
        storage = build_evidence_storage(
            {"STORAGE_BACKEND": "mock", "BUCKET_NAME": "some-bucket"}
        )
        self.assertIsInstance(storage, MockEvidenceStorage)

    def test_bucket_name_alone_never_activates_s3(self):
        storage = build_evidence_storage({"BUCKET_NAME": "some-bucket"})
        self.assertIsInstance(storage, MockEvidenceStorage)

    def test_s3_requires_explicit_opt_in_and_bucket(self):
        storage = build_evidence_storage(
            {"STORAGE_BACKEND": "s3", "BUCKET_NAME": "some-bucket"},
            client=object(),
        )
        self.assertIsInstance(storage, S3EvidenceStorage)

    def test_s3_without_bucket_is_loud_error_not_fallback(self):
        with self.assertRaises(StorageConfigError) as ctx:
            build_evidence_storage({"STORAGE_BACKEND": "s3"})
        self.assertIn("BUCKET_NAME", str(ctx.exception))
        with self.assertRaises(StorageConfigError):
            build_evidence_storage({"STORAGE_BACKEND": "s3", "BUCKET_NAME": "  "})

    def test_s3_client_defaults_to_us_east_2_region(self):
        # Regression T-10: global-endpoint signing caused S3 307 redirects.
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("AWS_REGION", None)
            os.environ.pop("AWS_DEFAULT_REGION", None)
            storage = build_evidence_storage(
                {"STORAGE_BACKEND": "s3", "BUCKET_NAME": "bucket-x"}
            )
        self.assertIsInstance(storage, S3EvidenceStorage)
        self.assertEqual(storage._client.meta.region_name, "us-east-2")

    def test_presigned_upload_url_uses_regional_virtual_host(self):
        # Regression T-10: global-endpoint signing caused S3 307 redirects.
        with patch.dict(
            os.environ,
            {
                "AWS_ACCESS_KEY_ID": "AKIAEXAMPLE",
                "AWS_SECRET_ACCESS_KEY": "secretsecretsecretsecretsecretse",
            },
            clear=False,
        ):
            os.environ.pop("AWS_REGION", None)
            storage = build_evidence_storage(
                {"STORAGE_BACKEND": "s3", "BUCKET_NAME": "bucket-x"}
            )
            signed = storage.create_upload_url(
                "cases/c/records/r/original/a.png", "image/png", 900
            )
        self.assertTrue(
            signed.url.startswith("https://bucket-x.s3.us-east-2.amazonaws.com/"),
            signed.url.split("?")[0],
        )

    def test_unknown_backend_rejected(self):
        with self.assertRaises(StorageConfigError) as ctx:
            build_evidence_storage({"STORAGE_BACKEND": "auto"})
        self.assertIn("no válido", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
