"""Comparison service (T-07): validates the explicitly selected AM/PM pair
and delegates every classification decision to the deterministic engine.
No LLM and no candidate search: the specialist chooses the pair.
"""

from domain.comparison import compare_findings
from domain.errors import NotFoundError, UnprocessableError
from domain.repository import CaseRepository
from domain.schemas import (
    AnalysisRecord,
    AnalysisStatus,
    ComparisonRecord,
    RecordStatus,
    RecordType,
)
from domain.services import CaseService


class ComparisonService:
    def __init__(self, cases: CaseService, repository: CaseRepository) -> None:
        self._cases = cases
        self._repo = repository

    def create_comparison(
        self, case_id: str, ante_mortem_record_id: str, post_mortem_record_id: str
    ) -> ComparisonRecord:
        self._cases.get_case(case_id)
        am_record = self._cases.get_record(case_id, ante_mortem_record_id)
        pm_record = self._cases.get_record(case_id, post_mortem_record_id)

        if am_record.record_type is not RecordType.ANTE_MORTEM:
            raise UnprocessableError(
                "El registro ante mortem debe ser de tipo ANTE_MORTEM."
            )
        if pm_record.record_type is not RecordType.POST_MORTEM:
            raise UnprocessableError(
                "El registro post mortem debe ser de tipo POST_MORTEM."
            )
        if am_record.record_id == pm_record.record_id:
            raise UnprocessableError("AM y PM deben ser registros distintos.")

        am_analysis = self._latest_completed(case_id, am_record.record_id, "ante mortem")
        pm_analysis = self._latest_completed(case_id, pm_record.record_id, "post mortem")

        if am_record.status is RecordStatus.NOT_ASSESSABLE or (
            pm_record.status is RecordStatus.NOT_ASSESSABLE
        ):
            raise UnprocessableError(
                "Una de las evidencias quedó NOT_ASSESSABLE por calidad de imagen "
                "y no es comparable."
            )

        comparison = compare_findings(
            case_id=case_id,
            ante_mortem_record_id=am_record.record_id,
            post_mortem_record_id=pm_record.record_id,
            am_analysis_id=am_analysis.analysis_id,
            pm_analysis_id=pm_analysis.analysis_id,
            am_findings=am_analysis.findings,
            pm_findings=pm_analysis.findings,
        )
        if not self._repo.put_comparison_if_absent(comparison):
            existing = self._repo.get_comparison(case_id, comparison.comparison_id)
            if existing is not None:
                return existing
        return comparison

    def get_comparison(self, case_id: str, comparison_id: str) -> ComparisonRecord:
        self._cases.get_case(case_id)
        comparison = self._repo.get_comparison(case_id, comparison_id)
        if comparison is None:
            raise NotFoundError("Comparación no encontrada en este expediente.")
        return comparison

    def list_comparisons(self, case_id: str) -> list[ComparisonRecord]:
        self._cases.get_case(case_id)
        return self._repo.list_comparisons(case_id)

    def _latest_completed(
        self, case_id: str, record_id: str, side_label: str
    ) -> AnalysisRecord:
        analyses = self._repo.list_analyses(case_id, record_id)
        if not analyses or analyses[0].status is not AnalysisStatus.COMPLETED:
            raise UnprocessableError(
                f"El registro {side_label} requiere un análisis COMPLETED válido "
                "para compararse."
            )
        return analyses[0]
