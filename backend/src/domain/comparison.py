"""Deterministic AM/PM comparison engine (T-07, design.md section 7.2).

Two levels, no generative model anywhere:
- Per characteristic (presence, restoration, crown, endodontic treatment):
  CONCORDANT / DISCORDANT / INDETERMINATE / NOT_COMPARABLE, each with a
  recorded justification.
- Per tooth roll-up to the approved spec states: any DISCORDANT ->
  DISCREPANT; else any CONCORDANT -> CONCORDANT; else all NOT_COMPARABLE
  -> NOT_ASSESSABLE; else INDETERMINATE.

Fundamental rules: omitted teeth are missing information, never dental
absence; UNKNOWN/not comparable is never a discrepancy; only recorded,
compatible characteristics are compared; no weights, no percentages, no
identity probabilities and no same-person conclusions. A discrepancy is
documented for the specialist, never auto-interpreted as exclusion.
"""

import hashlib
from datetime import datetime

from domain.fdi_catalog import anatomical_name
from domain.schemas import (
    COMPARISON_LIMITATIONS,
    COMPARISON_WARNING,
    CharacteristicComparisonResult,
    CharacteristicComparisonStatus,
    CharacteristicCounts,
    ComparisonCounts,
    ComparisonRecord,
    ComparisonStatus,
    Finding,
    Presence,
    ToothComparisonResult,
    utcnow,
)

ENGINE_VERSION = "1"

_BOOL_LABELS = {True: "visible", False: "no visible"}
_CHAR_FIELD = {
    "restorationVisible": "restoration_visible",
    "crownVisible": "crown_visible",
    "endodonticTreatmentVisible": "endodontic_treatment_visible",
}


def deterministic_comparison_id(
    case_id: str,
    am_record_id: str,
    pm_record_id: str,
    am_analysis_id: str,
    pm_analysis_id: str,
) -> str:
    material = "|".join(
        [case_id, am_record_id, pm_record_id, am_analysis_id, pm_analysis_id, ENGINE_VERSION]
    )
    return "cmp-" + hashlib.sha256(material.encode()).hexdigest()[:32]


def _by_fdi(findings: list[Finding], side: str) -> dict[str, Finding]:
    result: dict[str, Finding] = {}
    for finding in findings:
        if finding.fdi_code in result:
            raise ValueError(f"duplicate fdiCode in {side} findings: {finding.fdi_code}")
        result[finding.fdi_code] = finding
    return result


def _presence_result(am: Finding | None, pm: Finding | None) -> CharacteristicComparisonResult:
    if am is None or pm is None:
        reported = am if pm is None else pm
        side_missing = "PM" if pm is None else "AM"
        if reported is not None and reported.presence is Presence.UNKNOWN:
            return CharacteristicComparisonResult(
                characteristic="presence",
                status=CharacteristicComparisonStatus.NOT_COMPARABLE,
                amValue=am.presence.value if am else None,
                pmValue=pm.presence.value if pm else None,
                justification=(
                    f"Presencia no evaluable en un análisis y omitida en el otro ({side_missing}): "
                    "no comparable; la omisión no equivale a ausencia dental."
                ),
            )
        return CharacteristicComparisonResult(
            characteristic="presence",
            status=CharacteristicComparisonStatus.INDETERMINATE,
            amValue=am.presence.value if am else None,
            pmValue=pm.presence.value if pm else None,
            justification=(
                f"La pieza fue omitida en el análisis {side_missing}: información faltante, "
                "no ausencia dental, por lo que no puede compararse."
            ),
        )

    if am.presence is Presence.UNKNOWN or pm.presence is Presence.UNKNOWN:
        return CharacteristicComparisonResult(
            characteristic="presence",
            status=CharacteristicComparisonStatus.NOT_COMPARABLE,
            amValue=am.presence.value,
            pmValue=pm.presence.value,
            justification=(
                "La presencia consta como desconocida/no evaluable en al menos un análisis: "
                "no comparable y nunca una discrepancia."
            ),
        )
    if am.presence is pm.presence:
        word = "presente" if am.presence is Presence.PRESENT else "ausente"
        return CharacteristicComparisonResult(
            characteristic="presence",
            status=CharacteristicComparisonStatus.CONCORDANT,
            amValue=am.presence.value,
            pmValue=pm.presence.value,
            justification=f"Ambos análisis registran explícitamente la pieza como {word}.",
        )
    return CharacteristicComparisonResult(
        characteristic="presence",
        status=CharacteristicComparisonStatus.DISCORDANT,
        amValue=am.presence.value,
        pmValue=pm.presence.value,
        justification=(
            "Un análisis registra la pieza como presente y el otro como ausente "
            "(ambos valores explícitos)."
        ),
    )


def _bool_result(
    characteristic: str,
    am: Finding | None,
    pm: Finding | None,
) -> CharacteristicComparisonResult:
    field = _CHAR_FIELD[characteristic]
    if am is None or pm is None:
        side_missing = "PM" if pm is None else "AM"
        return CharacteristicComparisonResult(
            characteristic=characteristic,
            status=CharacteristicComparisonStatus.INDETERMINATE,
            amValue=getattr(am, field) if am else None,
            pmValue=getattr(pm, field) if pm else None,
            justification=(
                f"La pieza fue omitida en el análisis {side_missing}: la característica "
                "queda indeterminada por información faltante, no por discrepancia."
            ),
        )

    am_value = getattr(am, field)
    pm_value = getattr(pm, field)
    if am_value is None or pm_value is None:
        return CharacteristicComparisonResult(
            characteristic=characteristic,
            status=CharacteristicComparisonStatus.NOT_COMPARABLE,
            amValue=am_value,
            pmValue=pm_value,
            justification=(
                "La característica no es evaluable en al menos un análisis (valor nulo): "
                "no comparable."
            ),
        )
    if am_value == pm_value:
        return CharacteristicComparisonResult(
            characteristic=characteristic,
            status=CharacteristicComparisonStatus.CONCORDANT,
            amValue=am_value,
            pmValue=pm_value,
            justification=(
                f"Ambos análisis coinciden: característica {_BOOL_LABELS[am_value]}."
            ),
        )
    return CharacteristicComparisonResult(
        characteristic=characteristic,
        status=CharacteristicComparisonStatus.DISCORDANT,
        amValue=am_value,
        pmValue=pm_value,
        justification=(
            f"Difieren los valores explícitos: AM={_BOOL_LABELS[am_value]}, "
            f"PM={_BOOL_LABELS[pm_value]}. Requiere revisión del especialista; "
            "no implica exclusión de identidad."
        ),
    )


def _rollup(results: list[CharacteristicComparisonResult]) -> ComparisonStatus:
    statuses = [r.status for r in results]
    if CharacteristicComparisonStatus.DISCORDANT in statuses:
        return ComparisonStatus.DISCREPANT
    if CharacteristicComparisonStatus.CONCORDANT in statuses:
        return ComparisonStatus.CONCORDANT
    if all(s is CharacteristicComparisonStatus.NOT_COMPARABLE for s in statuses):
        return ComparisonStatus.NOT_ASSESSABLE
    return ComparisonStatus.INDETERMINATE


def compare_findings(
    *,
    case_id: str,
    ante_mortem_record_id: str,
    post_mortem_record_id: str,
    am_analysis_id: str,
    pm_analysis_id: str,
    am_findings: list[Finding],
    pm_findings: list[Finding],
    created_at: datetime | None = None,
) -> ComparisonRecord:
    """Pure deterministic comparison of two validated finding sets."""
    am_by_fdi = _by_fdi(am_findings, "AM")
    pm_by_fdi = _by_fdi(pm_findings, "PM")

    tooth_results: list[ToothComparisonResult] = []
    char_counts = CharacteristicCounts()
    for fdi in sorted(set(am_by_fdi) | set(pm_by_fdi)):
        am = am_by_fdi.get(fdi)
        pm = pm_by_fdi.get(fdi)
        characteristics = [
            _presence_result(am, pm),
            _bool_result("restorationVisible", am, pm),
            _bool_result("crownVisible", am, pm),
            _bool_result("endodonticTreatmentVisible", am, pm),
        ]
        for item in characteristics:
            if item.status is CharacteristicComparisonStatus.CONCORDANT:
                char_counts.concordant += 1
            elif item.status is CharacteristicComparisonStatus.DISCORDANT:
                char_counts.discordant += 1
            elif item.status is CharacteristicComparisonStatus.INDETERMINATE:
                char_counts.indeterminate += 1
            else:
                char_counts.not_comparable += 1

        tooth_results.append(
            ToothComparisonResult(
                fdiCode=fdi,
                anatomicalName=anatomical_name(fdi) or "",
                status=_rollup(characteristics),
                amPresence=am.presence if am else None,
                pmPresence=pm.presence if pm else None,
                discrepantCharacteristics=[
                    item.characteristic
                    for item in characteristics
                    if item.status is CharacteristicComparisonStatus.DISCORDANT
                ],
                characteristics=characteristics,
            )
        )

    counts = ComparisonCounts()
    for tooth in tooth_results:
        if tooth.status is ComparisonStatus.CONCORDANT:
            counts.concordant += 1
        elif tooth.status is ComparisonStatus.DISCREPANT:
            counts.discrepant += 1
        elif tooth.status is ComparisonStatus.INDETERMINATE:
            counts.indeterminate += 1
        else:
            counts.not_assessable += 1

    summary = (
        f"Se observaron {counts.concordant} piezas concordantes, {counts.discrepant} "
        f"discrepantes, {counts.indeterminate} indeterminadas y {counts.not_assessable} "
        f"no evaluables. Por característica: {char_counts.concordant} concordantes, "
        f"{char_counts.discordant} discordantes, {char_counts.indeterminate} indeterminadas "
        f"y {char_counts.not_comparable} no comparables. "
        "Este resultado no constituye una identificación."
    )

    return ComparisonRecord(
        comparisonId=deterministic_comparison_id(
            case_id,
            ante_mortem_record_id,
            post_mortem_record_id,
            am_analysis_id,
            pm_analysis_id,
        ),
        caseId=case_id,
        anteMortemRecordId=ante_mortem_record_id,
        postMortemRecordId=post_mortem_record_id,
        amAnalysisId=am_analysis_id,
        pmAnalysisId=pm_analysis_id,
        engineVersion=ENGINE_VERSION,
        counts=counts,
        characteristicCounts=char_counts,
        toothResults=tooth_results,
        summary=summary,
        limitations=list(COMPARISON_LIMITATIONS),
        warning=COMPARISON_WARNING,
        createdAt=created_at or utcnow(),
    )
