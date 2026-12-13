// DEMO mirror of the backend deterministic comparison engine
// (backend/src/domain/comparison.py, ENGINE_VERSION "1").
// Same rules and justifications; the backend remains authoritative
// once deployed. No AI/LLM is involved in either implementation.

import type {
  CharacteristicComparisonResult,
  Comparison,
  ComparisonStatus,
  DentalFinding,
} from "../types";

export const COMPARISON_ENGINE_VERSION = "1";

const LIMITATIONS = [
  "Solo se comparan las características registradas en los análisis validados; no se infiere ninguna característica ausente en ellos.",
  "Una discrepancia no implica exclusión de identidad y una concordancia no implica identificación: ambas requieren revisión del especialista.",
  "Una pieza omitida en un análisis es información faltante, nunca ausencia dental.",
  "Sin pesos clínicos ni puntuaciones: cada característica discordante cuenta igual en el resumen por pieza, sin valoración de probabilidad de identidad.",
];

const WARNING =
  "Advertencia: esta comparación no constituye una identificación. Las concordancias y discrepancias registradas requieren revisión y decisión exclusiva de un especialista forense.";

type BoolCharacteristic =
  | "restorationVisible"
  | "crownVisible"
  | "endodonticTreatmentVisible";

function boolLabel(value: boolean): string {
  return value ? "visible" : "no visible";
}

function presenceResult(
  am: DentalFinding | undefined,
  pm: DentalFinding | undefined,
): CharacteristicComparisonResult {
  const base = {
    characteristic: "presence" as const,
    amValue: am ? am.presence : null,
    pmValue: pm ? pm.presence : null,
  };
  if (!am || !pm) {
    const sideMissing = !pm ? "PM" : "AM";
    const reported = am ?? pm;
    if (reported?.presence === "UNKNOWN") {
      return {
        ...base,
        status: "NOT_COMPARABLE",
        justification: `Presencia no evaluable en un análisis y omitida en el otro (${sideMissing}): no comparable; la omisión no equivale a ausencia dental.`,
      };
    }
    return {
      ...base,
      status: "INDETERMINATE",
      justification: `La pieza fue omitida en el análisis ${sideMissing}: información faltante, no ausencia dental, por lo que no puede compararse.`,
    };
  }
  if (am.presence === "UNKNOWN" || pm.presence === "UNKNOWN") {
    return {
      ...base,
      status: "NOT_COMPARABLE",
      justification:
        "La presencia consta como desconocida/no evaluable en al menos un análisis: no comparable y nunca una discrepancia.",
    };
  }
  if (am.presence === pm.presence) {
    const word = am.presence === "PRESENT" ? "presente" : "ausente";
    return {
      ...base,
      status: "CONCORDANT",
      justification: `Ambos análisis registran explícitamente la pieza como ${word}.`,
    };
  }
  return {
    ...base,
    status: "DISCORDANT",
    justification:
      "Un análisis registra la pieza como presente y el otro como ausente (ambos valores explícitos).",
  };
}

function boolResult(
  characteristic: BoolCharacteristic,
  am: DentalFinding | undefined,
  pm: DentalFinding | undefined,
): CharacteristicComparisonResult {
  const base = {
    characteristic,
    amValue: am ? am[characteristic] : null,
    pmValue: pm ? pm[characteristic] : null,
  };
  if (!am || !pm) {
    const sideMissing = !pm ? "PM" : "AM";
    return {
      ...base,
      status: "INDETERMINATE",
      justification: `La pieza fue omitida en el análisis ${sideMissing}: la característica queda indeterminada por información faltante, no por discrepancia.`,
    };
  }
  const amValue = am[characteristic];
  const pmValue = pm[characteristic];
  if (amValue === null || pmValue === null) {
    return {
      ...base,
      status: "NOT_COMPARABLE",
      justification:
        "La característica no es evaluable en al menos un análisis (valor nulo): no comparable.",
    };
  }
  if (amValue === pmValue) {
    return {
      ...base,
      status: "CONCORDANT",
      justification: `Ambos análisis coinciden: característica ${boolLabel(amValue)}.`,
    };
  }
  return {
    ...base,
    status: "DISCORDANT",
    justification: `Difieren los valores explícitos: AM=${boolLabel(amValue)}, PM=${boolLabel(pmValue)}. Requiere revisión del especialista; no implica exclusión de identidad.`,
  };
}

function rollup(results: CharacteristicComparisonResult[]): ComparisonStatus {
  if (results.some((r) => r.status === "DISCORDANT")) return "DISCREPANT";
  if (results.some((r) => r.status === "CONCORDANT")) return "CONCORDANT";
  if (results.every((r) => r.status === "NOT_COMPARABLE")) return "NOT_ASSESSABLE";
  return "INDETERMINATE";
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export interface CompareDemoInput {
  caseId: string;
  anteMortemRecordId: string;
  postMortemRecordId: string;
  amAnalysisId: string;
  pmAnalysisId: string;
  amFindings: DentalFinding[];
  pmFindings: DentalFinding[];
}

export function compareDemoFindings(input: CompareDemoInput): Comparison {
  const amByFdi = new Map(input.amFindings.map((f) => [f.fdiCode, f]));
  const pmByFdi = new Map(input.pmFindings.map((f) => [f.fdiCode, f]));
  const fdiCodes = [...new Set([...amByFdi.keys(), ...pmByFdi.keys()])].sort();

  const characteristicCounts = {
    concordant: 0,
    discordant: 0,
    indeterminate: 0,
    notComparable: 0,
  };
  const toothResults = fdiCodes.map((fdiCode) => {
    const am = amByFdi.get(fdiCode);
    const pm = pmByFdi.get(fdiCode);
    const characteristics = [
      presenceResult(am, pm),
      boolResult("restorationVisible", am, pm),
      boolResult("crownVisible", am, pm),
      boolResult("endodonticTreatmentVisible", am, pm),
    ];
    for (const item of characteristics) {
      if (item.status === "CONCORDANT") characteristicCounts.concordant += 1;
      else if (item.status === "DISCORDANT") characteristicCounts.discordant += 1;
      else if (item.status === "INDETERMINATE") characteristicCounts.indeterminate += 1;
      else characteristicCounts.notComparable += 1;
    }
    return {
      fdiCode,
      status: rollup(characteristics),
      amPresence: am ? am.presence : null,
      pmPresence: pm ? pm.presence : null,
      discrepantCharacteristics: characteristics
        .filter((c) => c.status === "DISCORDANT")
        .map((c) => c.characteristic),
      characteristics,
    };
  });

  const counts = { concordant: 0, discrepant: 0, indeterminate: 0, notAssessable: 0 };
  for (const tooth of toothResults) {
    if (tooth.status === "CONCORDANT") counts.concordant += 1;
    else if (tooth.status === "DISCREPANT") counts.discrepant += 1;
    else if (tooth.status === "INDETERMINATE") counts.indeterminate += 1;
    else counts.notAssessable += 1;
  }

  const summary =
    `Se observaron ${counts.concordant} piezas concordantes, ${counts.discrepant} discrepantes, ` +
    `${counts.indeterminate} indeterminadas y ${counts.notAssessable} no evaluables. ` +
    `Por característica: ${characteristicCounts.concordant} concordantes, ` +
    `${characteristicCounts.discordant} discordantes, ${characteristicCounts.indeterminate} indeterminadas ` +
    `y ${characteristicCounts.notComparable} no comparables. ` +
    "Este resultado no constituye una identificación.";

  const idMaterial = [
    input.caseId,
    input.anteMortemRecordId,
    input.postMortemRecordId,
    input.amAnalysisId,
    input.pmAnalysisId,
    COMPARISON_ENGINE_VERSION,
  ].join("|");

  return {
    comparisonId: `cmp-demo-${fnv1aHex(idMaterial)}`,
    caseId: input.caseId,
    anteMortemRecordId: input.anteMortemRecordId,
    postMortemRecordId: input.postMortemRecordId,
    amAnalysisId: input.amAnalysisId,
    pmAnalysisId: input.pmAnalysisId,
    engineVersion: COMPARISON_ENGINE_VERSION,
    counts,
    characteristicCounts,
    toothResults,
    summary,
    limitations: [...LIMITATIONS],
    warning: WARNING,
    simulated: true,
    createdAt: new Date().toISOString(),
  };
}
