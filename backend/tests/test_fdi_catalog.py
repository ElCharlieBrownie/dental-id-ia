"""FDI anatomical catalog tests (backend source of truth)."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from pydantic import ValidationError

from domain.comparison import compare_findings
from domain.fdi_catalog import (
    FDI_CATALOG,
    anatomical_name,
    format_fdi_label,
    get_tooth,
    list_by_dentition,
)
from domain.schemas import Finding


class CatalogTests(unittest.TestCase):
    def test_counts_permanent_and_primary(self):
        self.assertEqual(len(list_by_dentition("permanent")), 32)
        self.assertEqual(len(list_by_dentition("primary")), 20)
        self.assertEqual(len(FDI_CATALOG), 52)

    def test_four_quadrants_each_dentition(self):
        permanent = {t.quadrant for t in list_by_dentition("permanent")}
        primary = {t.quadrant for t in list_by_dentition("primary")}
        self.assertEqual(permanent, {1, 2, 3, 4})
        self.assertEqual(primary, {5, 6, 7, 8})
        for quadrant in (1, 2, 3, 4):
            codes = [c for c in FDI_CATALOG if c.startswith(str(quadrant))]
            self.assertEqual(len(codes), 8, codes)

    def test_no_duplicate_display_names(self):
        names = [t.display_name for t in FDI_CATALOG.values()]
        self.assertEqual(len(names), len(set(names)))

    def test_spot_checks_match_frontend_contract(self):
        expected = {
            "11": "Incisivo central superior derecho",
            "16": "Primer molar superior derecho",
            "18": "Tercer molar superior derecho (muela del juicio)",
            "21": "Incisivo central superior izquierdo",
            "28": "Tercer molar superior izquierdo (muela del juicio)",
            "33": "Canino inferior izquierdo",
            "38": "Tercer molar inferior izquierdo (muela del juicio)",
            "44": "Primer premolar inferior derecho",
            "48": "Tercer molar inferior derecho (muela del juicio)",
            "51": "Incisivo central superior derecho (temporal)",
            "55": "Segundo molar superior derecho (temporal)",
            "65": "Segundo molar superior izquierdo (temporal)",
            "71": "Incisivo central inferior izquierdo (temporal)",
            "75": "Segundo molar inferior izquierdo (temporal)",
            "85": "Segundo molar inferior derecho (temporal)",
        }
        for code, display in expected.items():
            self.assertEqual(anatomical_name(code), display, code)
            self.assertEqual(get_tooth(code).fdi_code, code)

    def test_format_label_keeps_fdi_first(self):
        self.assertEqual(
            format_fdi_label("16"), "16 — Primer molar superior derecho"
        )

    def test_unknown_code_is_never_inferred(self):
        self.assertIsNone(get_tooth("99"))
        self.assertIsNone(anatomical_name("sector"))
        self.assertEqual(format_fdi_label("99"), "99")
        self.assertEqual(format_fdi_label(""), "")

    def test_temporal_codes_resolve_but_findings_remain_permanent_only(self):
        self.assertEqual(get_tooth("54").dentition, "primary")
        with self.assertRaises(ValidationError):
            Finding(
                fdiCode="54",
                presence="PRESENT",
                restorationVisible=False,
                crownVisible=None,
                endodonticTreatmentVisible=None,
                confidence="HIGH",
                note="fixture",
            )

    def test_engine_results_carry_name_without_changing_classification(self):
        def finding(fdi, presence="PRESENT", crown=False):
            return Finding(
                fdiCode=fdi,
                presence=presence,
                restorationVisible=False,
                crownVisible=crown,
                endodonticTreatmentVisible=False,
                confidence="HIGH",
                note="fixture",
            )

        result = compare_findings(
            case_id="c1",
            ante_mortem_record_id="am",
            post_mortem_record_id="pm",
            am_analysis_id="a-am",
            pm_analysis_id="a-pm",
            am_findings=[finding("16", crown=True)],
            pm_findings=[finding("16", crown=False)],
        )
        tooth = result.tooth_results[0]
        self.assertEqual(tooth.fdi_code, "16")
        self.assertEqual(tooth.anatomical_name, "Primer molar superior derecho")
        self.assertEqual(tooth.status.value, "DISCREPANT")  # T-07 rule unchanged


if __name__ == "__main__":
    unittest.main()
