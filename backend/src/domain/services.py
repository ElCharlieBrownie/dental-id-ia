"""Case/person/record domain service (T-04).

Rules enforced here (single source of truth, reused by handlers and tests):
- a case groups AM persons and PM candidates; AM records belong to a
  person of the same case, PM records are unidentified (no person);
- multiple AM records per person and multiple PM candidates per case
  are allowed (candidate *search* is later work, not implemented here);
- closed cases accept no new persons or records;
- no deletion operations exist in this service (evidence preservation).
"""

import uuid

from domain.errors import ConflictError, NotFoundError, UnprocessableError, ValidationError
from domain.repository import CaseRepository
from domain.schemas import (
    CaseFile,
    CaseStatus,
    CreateCaseRequest,
    CreatePersonRequest,
    CreateRecordRequest,
    DentalRecord,
    Person,
    RecordStatus,
    RecordType,
    UpdateCaseRequest,
    utcnow,
)


class CaseService:
    def __init__(self, repository: CaseRepository) -> None:
        self._repo = repository

    # --------------------------------------------------------------- cases
    def create_case(self, request: CreateCaseRequest) -> CaseFile:
        case = CaseFile(
            case_id=str(uuid.uuid4()),
            case_reference=request.case_reference,
            description=request.description,
            status=CaseStatus.OPEN,
        )
        if not self._repo.reserve_case_reference(case.case_reference, case.case_id):
            raise ConflictError(
                "Ya existe un expediente con esa referencia interna."
            )
        try:
            self._repo.put_case(case)
        except Exception:
            self._repo.release_case_reference(case.case_reference, case.case_id)
            raise
        return case

    def get_case(self, case_id: str) -> CaseFile:
        case = self._repo.get_case(case_id)
        if case is None:
            raise NotFoundError("Expediente no encontrado.")
        return case

    def list_cases(self, limit: int = 50) -> list[CaseFile]:
        if limit < 1 or limit > 200:
            raise ValidationError("El parámetro limit debe estar entre 1 y 200.")
        return self._repo.list_cases(limit)

    def update_case(self, case_id: str, request: UpdateCaseRequest) -> CaseFile:
        case = self.get_case(case_id)
        fields = request.model_fields_set
        updated = case.model_copy(update={}, deep=True)
        if "description" in fields:
            updated.description = request.description
        if "status" in fields and request.status is not None:
            updated.status = request.status
        updated.updated_at = utcnow()
        self._repo.put_case(updated)
        return updated

    def get_case_detail(self, case_id: str) -> dict:
        case = self.get_case(case_id)
        return {
            "case": case,
            "persons": self._repo.list_persons(case_id),
            "records": self._repo.list_records(case_id),
        }

    # -------------------------------------------------------------- persons
    def create_person(self, case_id: str, request: CreatePersonRequest) -> Person:
        case = self.get_case(case_id)
        self.ensure_case_open(case)
        existing = self._repo.list_persons(case_id)
        if any(p.display_reference == request.display_reference for p in existing):
            raise ConflictError(
                "Ya existe una persona AM con esa referencia en este expediente."
            )
        person = Person(
            person_id=str(uuid.uuid4()),
            case_id=case_id,
            display_reference=request.display_reference,
        )
        self._repo.put_person(person)
        return person

    def get_person(self, case_id: str, person_id: str) -> Person:
        self.get_case(case_id)
        person = self._repo.get_person(case_id, person_id)
        if person is None:
            raise NotFoundError("Persona AM no encontrada en este expediente.")
        return person

    def list_persons(self, case_id: str) -> list[Person]:
        self.get_case(case_id)
        return self._repo.list_persons(case_id)

    # ------------------------------------------------------------- records
    def register_record(self, case_id: str, request: CreateRecordRequest) -> DentalRecord:
        """Associate record metadata (no image bytes) with a case.

        The designed upload path (presigned S3) reuses this operation in
        T-05; direct registration here is the domain association step.
        """
        case = self.get_case(case_id)
        self.ensure_case_open(case)
        self.validate_association(case, request.record_type, request.person_id)

        record = DentalRecord(
            record_id=str(uuid.uuid4()),
            case_id=case_id,
            person_id=request.person_id,
            record_type=request.record_type,
            status=RecordStatus.PENDING_UPLOAD,
            original_file_name=request.original_file_name,
            content_type=request.content_type,
            size_bytes=request.size_bytes,
        )
        self._repo.put_record(record)
        return record

    def get_record(self, case_id: str, record_id: str) -> DentalRecord:
        self.get_case(case_id)
        record = self._repo.get_record(case_id, record_id)
        if record is None:
            raise NotFoundError("Registro no encontrado en este expediente.")
        return record

    def list_records(
        self, case_id: str, record_type: RecordType | None = None
    ) -> list[DentalRecord]:
        self.get_case(case_id)
        return self._repo.list_records(case_id, record_type)

    # -------------------------------------------------------------- helpers
    def validate_association(
        self, case: CaseFile, record_type: RecordType, person_id: str | None
    ) -> Person | None:
        """AM requires a person of this case; PM must have none (RF-26)."""
        if record_type is RecordType.ANTE_MORTEM:
            if not person_id:
                raise UnprocessableError(
                    "Un registro ante mortem debe asociarse a una persona del expediente."
                )
            return self.get_person(case.case_id, person_id)
        if person_id is not None:
            raise UnprocessableError(
                "Un registro post mortem es un candidato no identificado: "
                "no debe asociarse a una persona ante mortem."
            )
        return None

    @staticmethod
    def ensure_case_open(case: CaseFile) -> None:
        if case.status is CaseStatus.CLOSED:
            raise ConflictError(
                "El expediente está cerrado y no admite nuevas asociaciones."
            )
