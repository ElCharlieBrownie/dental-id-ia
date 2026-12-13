"""Definitive Pydantic domain schemas (T-03, design.md sections 5 and 7).

Identity separation: a CaseFile (expediente) groups one or more identified
AM persons and any number of PM candidate records. A Person is the AM
identity behind AM records; PM records have no person (unidentified
remains/candidates). No model here identifies a human being, and no
finding is ever converted into an identity probability.
"""

from datetime import datetime, timezone
from enum import Enum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator, model_validator

MAX_IMAGE_BYTES = 10 * 1024 * 1024
REFERENCE_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9\-_]*$"
FDI_PATTERN = r"^[1-4][1-8]$"
SHA256_PATTERN = r"^[a-f0-9]{64}$"


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)


# --------------------------------------------------------------------- enums
class CaseStatus(str, Enum):
    OPEN = "OPEN"
    CLOSED = "CLOSED"


class PersonStatus(str, Enum):
    ACTIVE = "ACTIVE"
    INACTIVE = "INACTIVE"


class RecordType(str, Enum):
    ANTE_MORTEM = "ANTE_MORTEM"
    POST_MORTEM = "POST_MORTEM"


class RecordStatus(str, Enum):
    PENDING_UPLOAD = "PENDING_UPLOAD"
    UPLOADED = "UPLOADED"
    PROCESSING = "PROCESSING"
    ANALYZED = "ANALYZED"
    NOT_ASSESSABLE = "NOT_ASSESSABLE"
    FAILED = "FAILED"


class AnalysisStatus(str, Enum):
    PENDING = "PENDING"
    PROCESSING = "PROCESSING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"


class Presence(str, Enum):
    PRESENT = "PRESENT"
    ABSENT = "ABSENT"
    UNKNOWN = "UNKNOWN"


class Confidence(str, Enum):
    HIGH = "HIGH"
    MEDIUM = "MEDIUM"
    LOW = "LOW"


class QualityLevel(str, Enum):
    GOOD = "GOOD"
    LIMITED = "LIMITED"
    POOR = "POOR"
    NOT_ASSESSABLE = "NOT_ASSESSABLE"


class ComparisonStatus(str, Enum):
    CONCORDANT = "CONCORDANT"
    DISCREPANT = "DISCREPANT"
    INDETERMINATE = "INDETERMINATE"
    NOT_ASSESSABLE = "NOT_ASSESSABLE"


ImageContentType = Literal["image/jpeg", "image/png"]


# --------------------------------------------------------------------- cases
class CaseFile(_StrictModel):
    """Expediente forense (case file). No personal-data fields by design."""

    case_id: str = Field(alias="caseId", min_length=1, max_length=128)
    case_reference: str = Field(
        alias="caseReference", min_length=1, max_length=64, pattern=REFERENCE_PATTERN
    )
    description: str | None = Field(default=None, alias="description", max_length=500)
    status: CaseStatus = CaseStatus.OPEN
    created_at: datetime = Field(default_factory=utcnow, alias="createdAt")
    updated_at: datetime = Field(default_factory=utcnow, alias="updatedAt")


class CreateCaseRequest(_StrictModel):
    case_reference: str = Field(
        alias="caseReference", min_length=1, max_length=64, pattern=REFERENCE_PATTERN
    )
    description: str | None = Field(default=None, alias="description", max_length=500)


class UpdateCaseRequest(_StrictModel):
    """Only description/status may change; identity fields are immutable."""

    description: str | None = Field(default=None, alias="description", max_length=500)
    status: CaseStatus | None = None

    @model_validator(mode="after")
    def _at_least_one_field(self):
        if not self.model_fields_set:
            raise ValueError("at least one updatable field is required")
        return self


# -------------------------------------------------------------------- person
class Person(_StrictModel):
    """AM-identified person behind AM records of one case.

    displayReference is an opaque synthetic reference (e.g. AM-DEMO-001),
    never a real name or document number (RF-03/RNF-07).
    """

    person_id: str = Field(alias="personId", min_length=1, max_length=128)
    case_id: str = Field(alias="caseId", min_length=1, max_length=128)
    display_reference: str = Field(
        alias="displayReference", min_length=1, max_length=64, pattern=REFERENCE_PATTERN
    )
    status: PersonStatus = PersonStatus.ACTIVE
    created_at: datetime = Field(default_factory=utcnow, alias="createdAt")
    updated_at: datetime = Field(default_factory=utcnow, alias="updatedAt")


class CreatePersonRequest(_StrictModel):
    display_reference: str = Field(
        alias="displayReference", min_length=1, max_length=64, pattern=REFERENCE_PATTERN
    )


# -------------------------------------------------------------------- record
class DentalRecord(_StrictModel):
    """Evidence (evidencia) with image metadata flattened (design 5.1)."""

    record_id: str = Field(alias="recordId", min_length=1, max_length=128)
    case_id: str = Field(alias="caseId", min_length=1, max_length=128)
    person_id: str | None = Field(default=None, alias="personId", max_length=128)
    record_type: RecordType = Field(alias="recordType")
    status: RecordStatus = RecordStatus.PENDING_UPLOAD
    original_file_name: str = Field(
        alias="originalFileName", min_length=1, max_length=255
    )
    content_type: ImageContentType = Field(alias="contentType")
    size_bytes: int = Field(alias="sizeBytes", ge=1, le=MAX_IMAGE_BYTES)
    sha256: str | None = Field(default=None, alias="sha256", pattern=SHA256_PATTERN)
    s3_key: str | None = Field(default=None, alias="s3Key", max_length=512)
    created_at: datetime = Field(default_factory=utcnow, alias="createdAt")
    updated_at: datetime = Field(default_factory=utcnow, alias="updatedAt")

    @field_validator("original_file_name")
    @classmethod
    def _file_name_without_paths(cls, value: str) -> str:
        if "/" in value or "\\" in value or "\x00" in value:
            raise ValueError("originalFileName must not contain path separators")
        return value

    @model_validator(mode="after")
    def _person_only_for_am(self):
        if self.record_type is RecordType.POST_MORTEM and self.person_id is not None:
            raise ValueError("POST_MORTEM records are unidentified candidates: personId must be null")
        if self.record_type is RecordType.ANTE_MORTEM and not self.person_id:
            raise ValueError("ANTE_MORTEM records require a personId")
        return self


class CreateRecordRequest(_StrictModel):
    """Metadata-only association (no image bytes; upload itself is T-05)."""

    record_type: RecordType = Field(alias="recordType")
    person_id: str | None = Field(default=None, alias="personId", max_length=128)
    original_file_name: str = Field(
        alias="originalFileName", min_length=1, max_length=255
    )
    content_type: ImageContentType = Field(alias="contentType")
    size_bytes: int = Field(alias="sizeBytes", ge=1, le=MAX_IMAGE_BYTES)

    @field_validator("original_file_name")
    @classmethod
    def _file_name_without_paths(cls, value: str) -> str:
        if "/" in value or "\\" in value or "\x00" in value:
            raise ValueError("originalFileName must not contain path separators")
        return value

    @model_validator(mode="after")
    def _extension_matches_content_type(self):
        name = self.original_file_name.lower()
        if name.endswith(".png"):
            expected = "image/png"
        elif name.endswith((".jpg", ".jpeg")):
            expected = "image/jpeg"
        else:
            raise ValueError("originalFileName extension must be .png, .jpg or .jpeg")
        if self.content_type != expected:
            raise ValueError("contentType does not match the file extension")
        return self


class ConfirmUploadRequest(_StrictModel):
    """Optional client-declared SHA-256, verified against the stored object."""

    sha256: str | None = Field(default=None, alias="sha256", pattern=SHA256_PATTERN)


class PresignUploadResult(_StrictModel):
    record_id: str = Field(alias="recordId")
    upload_url: str = Field(alias="uploadUrl")
    s3_key: str = Field(alias="s3Key")
    expires_in_seconds: int = Field(alias="expiresInSeconds")
    expires_at: datetime = Field(alias="expiresAt")


class DownloadUrlResult(_StrictModel):
    download_url: str = Field(alias="downloadUrl")
    expires_in_seconds: int = Field(alias="expiresInSeconds")
    expires_at: datetime = Field(alias="expiresAt")


# ------------------------------------------------------------------ findings
class Finding(_StrictModel):
    fdi_code: str = Field(alias="fdiCode", pattern=FDI_PATTERN)
    presence: Presence
    restoration_visible: StrictBool | None = Field(alias="restorationVisible")
    crown_visible: StrictBool | None = Field(alias="crownVisible")
    endodontic_treatment_visible: StrictBool | None = Field(
        alias="endodonticTreatmentVisible"
    )
    confidence: Confidence
    note: str = Field(max_length=200)


class ImageQuality(_StrictModel):
    level: QualityLevel
    limitations: list[str] = Field(default_factory=list, max_length=10)


class AnalysisOutput(_StrictModel):
    """Validated Bedrock output (design 7.1). Absence from findings means
    "not reported", never dental absence."""

    image_quality: ImageQuality = Field(alias="imageQuality")
    findings: list[Finding] = Field(default_factory=list)

    @model_validator(mode="after")
    def _no_duplicate_fdi(self):
        codes = [f.fdi_code for f in self.findings]
        if len(codes) != len(set(codes)):
            raise ValueError("duplicate fdiCode values")
        return self


# ------------------------------------------------------------------- analysis
class AnalysisRecord(_StrictModel):
    """Persisted analysis attempt with full traceability (RF-14)."""

    analysis_id: str = Field(alias="analysisId", min_length=1, max_length=128)
    record_id: str = Field(alias="recordId", min_length=1, max_length=128)
    case_id: str = Field(alias="caseId", min_length=1, max_length=128)
    status: AnalysisStatus = AnalysisStatus.PENDING
    idempotency_key: str | None = Field(default=None, alias="idempotencyKey", max_length=256)
    source_etag: str | None = Field(default=None, alias="sourceETag", max_length=256)
    model_id: str | None = Field(default=None, alias="modelId", max_length=256)
    prompt_version: str | None = Field(default=None, alias="promptVersion", max_length=64)
    simulated: bool = False
    error_code: str | None = Field(default=None, alias="errorCode", max_length=128)
    image_quality: ImageQuality | None = Field(default=None, alias="imageQuality")
    findings: list[Finding] = Field(default_factory=list)
    raw_response_s3_key: str | None = Field(
        default=None, alias="rawResponseS3Key", max_length=512
    )
    created_at: datetime = Field(default_factory=utcnow, alias="createdAt")
    claimed_at: datetime | None = Field(default=None, alias="claimedAt")
    completed_at: datetime | None = Field(default=None, alias="completedAt")

    @model_validator(mode="after")
    def _no_duplicate_fdi(self):
        codes = [f.fdi_code for f in self.findings]
        if len(codes) != len(set(codes)):
            raise ValueError("duplicate fdiCode values")
        return self


# ---------------------------------------------------------------- comparison
COMPARISON_WARNING = (
    "Advertencia: esta comparación no constituye una identificación. "
    "Las concordancias y discrepancias registradas requieren revisión y "
    "decisión exclusiva de un especialista forense."
)

COMPARISON_LIMITATIONS = [
    "Solo se comparan las características registradas en los análisis validados; "
    "no se infiere ninguna característica ausente en ellos.",
    "Una discrepancia no implica exclusión de identidad y una concordancia no "
    "implica identificación: ambas requieren revisión del especialista.",
    "Una pieza omitida en un análisis es información faltante, nunca ausencia dental.",
    "Sin pesos clínicos ni puntuaciones: cada característica discordante cuenta igual "
    "en el resumen por pieza, sin valoración de probabilidad de identidad.",
]


class CharacteristicComparisonStatus(str, Enum):
    """Per-characteristic outcome (T-07). Tooth roll-up uses ComparisonStatus."""

    CONCORDANT = "CONCORDANT"
    DISCORDANT = "DISCORDANT"
    INDETERMINATE = "INDETERMINATE"
    NOT_COMPARABLE = "NOT_COMPARABLE"


class CharacteristicComparisonResult(_StrictModel):
    characteristic: Literal[
        "presence", "restorationVisible", "crownVisible", "endodonticTreatmentVisible"
    ]
    status: CharacteristicComparisonStatus
    am_value: bool | str | None = Field(default=None, alias="amValue")
    pm_value: bool | str | None = Field(default=None, alias="pmValue")
    justification: str = Field(max_length=500)


class CharacteristicCounts(_StrictModel):
    concordant: int = Field(default=0, ge=0)
    discordant: int = Field(default=0, ge=0)
    indeterminate: int = Field(default=0, ge=0)
    not_comparable: int = Field(default=0, ge=0, alias="notComparable")


class CreateComparisonRequest(_StrictModel):
    ante_mortem_record_id: str = Field(alias="anteMortemRecordId", min_length=1, max_length=128)
    post_mortem_record_id: str = Field(alias="postMortemRecordId", min_length=1, max_length=128)


class ToothComparisonResult(_StrictModel):
    fdi_code: str = Field(alias="fdiCode", pattern=FDI_PATTERN)
    anatomical_name: str = Field(default="", alias="anatomicalName")
    status: ComparisonStatus
    am_presence: Presence | None = Field(default=None, alias="amPresence")
    pm_presence: Presence | None = Field(default=None, alias="pmPresence")
    discrepant_characteristics: list[str] = Field(
        default_factory=list, alias="discrepantCharacteristics"
    )
    characteristics: list[CharacteristicComparisonResult] = Field(default_factory=list)


class ComparisonCounts(_StrictModel):
    concordant: int = Field(default=0, ge=0)
    discrepant: int = Field(default=0, ge=0)
    indeterminate: int = Field(default=0, ge=0)
    not_assessable: int = Field(default=0, ge=0, alias="notAssessable")


class ComparisonRecord(_StrictModel):
    """Persisted comparison between one AM and one PM analysis (engine: T-07)."""

    comparison_id: str = Field(alias="comparisonId", min_length=1, max_length=128)
    case_id: str = Field(alias="caseId", min_length=1, max_length=128)
    ante_mortem_record_id: str = Field(alias="anteMortemRecordId", min_length=1, max_length=128)
    post_mortem_record_id: str = Field(alias="postMortemRecordId", min_length=1, max_length=128)
    am_analysis_id: str = Field(alias="amAnalysisId", min_length=1, max_length=128)
    pm_analysis_id: str = Field(alias="pmAnalysisId", min_length=1, max_length=128)
    engine_version: str = Field(alias="engineVersion", min_length=1, max_length=64)
    counts: ComparisonCounts
    characteristic_counts: CharacteristicCounts = Field(
        default_factory=CharacteristicCounts, alias="characteristicCounts"
    )
    tooth_results: list[ToothComparisonResult] = Field(
        default_factory=list, alias="toothResults"
    )
    summary: str = Field(default="", max_length=1000)
    limitations: list[str] = Field(default_factory=list, max_length=20)
    warning: str = Field(default=COMPARISON_WARNING, max_length=1000)
    created_at: datetime = Field(default_factory=utcnow, alias="createdAt")
