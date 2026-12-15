// API contract types, mirrored from docs/spec/design.md section 8.
// Keep in sync with the backend (Pydantic schemas arrive in T-03).

export type RecordType = "ANTE_MORTEM" | "POST_MORTEM";

export type RecordStatus =
  | "PENDING_UPLOAD"
  | "UPLOADED"
  | "PROCESSING"
  | "ANALYZED"
  | "NOT_ASSESSABLE"
  | "FAILED";

export type AnalysisStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";

export type ComparisonStatus =
  | "CONCORDANT"
  | "DISCREPANT"
  | "INDETERMINATE"
  | "NOT_ASSESSABLE";

export interface CaseSummary {
  caseId: string;
  caseReference: string;
  description?: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface DentalRecord {
  recordId: string;
  caseId: string;
  /** AM-identified person; absent/null for PM unidentified candidates. */
  personId?: string;
  recordType: RecordType;
  status: RecordStatus;
  originalFileName: string;
  contentType: string;
  sizeBytes: number;
  sha256?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DentalFinding {
  fdiCode: string;
  presence: "PRESENT" | "ABSENT" | "UNKNOWN";
  restorationVisible: boolean | null;
  crownVisible: boolean | null;
  endodonticTreatmentVisible: boolean | null;
  confidence: "HIGH" | "MEDIUM" | "LOW";
  note: string;
}

export interface Analysis {
  analysisId: string;
  recordId: string;
  /** Owning case (mirrors the Pydantic AnalysisRecord contract). */
  caseId: string;
  status: AnalysisStatus;
  /** True for mock-only analysis; false means BEDROCK model output. */
  simulated: boolean;
  modelId?: string;
  promptVersion?: string;
  errorCode?: string;
  imageQuality: { level: string; limitations: string[] };
  findings: DentalFinding[];
  createdAt: string;
  completedAt?: string;
  /** Last known result retained after its latest detail request failed. */
  possiblyStale?: boolean;
}

export type CharacteristicComparisonStatus =
  | "CONCORDANT"
  | "DISCORDANT"
  | "INDETERMINATE"
  | "NOT_COMPARABLE";

export interface CharacteristicComparisonResult {
  characteristic:
    | "presence"
    | "restorationVisible"
    | "crownVisible"
    | "endodonticTreatmentVisible";
  status: CharacteristicComparisonStatus;
  amValue: boolean | string | null;
  pmValue: boolean | string | null;
  justification: string;
}

export interface ToothComparisonResult {
  fdiCode: string;
  /** Anatomical display name from the FDI catalog (presentation only). */
  anatomicalName?: string;
  status: ComparisonStatus;
  amPresence?: "PRESENT" | "ABSENT" | "UNKNOWN" | null;
  pmPresence?: "PRESENT" | "ABSENT" | "UNKNOWN" | null;
  discrepantCharacteristics: string[];
  characteristics: CharacteristicComparisonResult[];
}

export interface Comparison {
  comparisonId: string;
  caseId?: string;
  anteMortemRecordId: string;
  postMortemRecordId: string;
  amAnalysisId?: string;
  pmAnalysisId?: string;
  engineVersion: string;
  counts: {
    concordant: number;
    discrepant: number;
    indeterminate: number;
    notAssessable: number;
  };
  characteristicCounts?: {
    concordant: number;
    discordant: number;
    indeterminate: number;
    notComparable: number;
  };
  toothResults: ToothComparisonResult[];
  summary?: string;
  limitations?: string[];
  warning?: string;
  simulated?: boolean;
  /** Set locally when the DEMO PDF report has been downloaded. */
  reportGeneratedAt?: string;
  /** PDF generator version that produced the download (obsolete if stale). */
  reportGeneratorVersion?: string;
  createdAt: string;
}

/**
 * Specialist annotation kept strictly separate from the automatic
 * comparison result: annotations never alter engine output (T-08).
 */
export interface SpecialistAnnotation {
  annotationId: string;
  comparisonId: string;
  caseId: string;
  /** FDI tooth code, or null for a general comparison note. */
  fdiCode: string | null;
  text: string;
  authorRef: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    requestId?: string;
  };
}
