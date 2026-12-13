"""Persistence ports and adapters (T-03/T-04).

CaseService depends on the CaseRepository protocol, so handlers and tests
can run against InMemoryCaseRepository today and DynamoDBCaseRepository
after an authorized deploy, without component changes. DynamoDB access
follows design.md section 5.1 (single table, query patterns, no Scan).
"""

from typing import Protocol

from domain.schemas import (
    AnalysisRecord,
    AnalysisStatus,
    CaseFile,
    ComparisonRecord,
    DentalRecord,
    Person,
    RecordType,
)


def case_pk(case_id: str) -> str:
    return f"CASE#{case_id}"


def case_sk(case_id: str) -> str:
    return f"CASE#{case_id}"


def person_sk(person_id: str) -> str:
    return f"PERSON#{person_id}"


def record_sk(record_id: str) -> str:
    return f"RECORD#{record_id}"


def case_ref_pk(case_reference: str) -> str:
    return f"CASEREF#{case_reference}"


class CaseRepository(Protocol):
    def reserve_case_reference(self, case_reference: str, case_id: str) -> bool: ...
    def release_case_reference(self, case_reference: str, case_id: str) -> None: ...
    def put_case(self, case: CaseFile) -> None: ...
    def get_case(self, case_id: str) -> CaseFile | None: ...
    def list_cases(self, limit: int) -> list[CaseFile]: ...
    def put_person(self, person: Person) -> None: ...
    def get_person(self, case_id: str, person_id: str) -> Person | None: ...
    def list_persons(self, case_id: str) -> list[Person]: ...
    def put_record(self, record: DentalRecord) -> None: ...
    def get_record(self, case_id: str, record_id: str) -> DentalRecord | None: ...
    def list_records(
        self, case_id: str, record_type: RecordType | None = None
    ) -> list[DentalRecord]: ...
    def create_analysis_if_absent(self, analysis: AnalysisRecord) -> bool: ...
    def try_claim_analysis(
        self, case_id: str, record_id: str, analysis_id: str, claimed_at
    ) -> bool: ...
    def get_analysis(
        self, case_id: str, record_id: str, analysis_id: str
    ) -> AnalysisRecord | None: ...
    def put_analysis(self, analysis: AnalysisRecord) -> None: ...
    def list_analyses(self, case_id: str, record_id: str) -> list[AnalysisRecord]: ...
    def put_comparison_if_absent(self, comparison: ComparisonRecord) -> bool: ...
    def get_comparison(self, case_id: str, comparison_id: str) -> ComparisonRecord | None: ...
    def list_comparisons(self, case_id: str) -> list[ComparisonRecord]: ...


class InMemoryCaseRepository:
    """Local/test adapter. Case reference uniqueness enforced in-memory."""

    def __init__(self) -> None:
        self._cases: dict[str, CaseFile] = {}
        self._persons: dict[tuple[str, str], Person] = {}
        self._records: dict[tuple[str, str], DentalRecord] = {}
        self._analyses: dict[tuple[str, str, str], AnalysisRecord] = {}
        self._comparisons: dict[tuple[str, str], ComparisonRecord] = {}
        self._case_refs: dict[str, str] = {}

    def reserve_case_reference(self, case_reference: str, case_id: str) -> bool:
        owner = self._case_refs.get(case_reference)
        if owner is not None and owner != case_id:
            return False
        self._case_refs[case_reference] = case_id
        return True

    def release_case_reference(self, case_reference: str, case_id: str) -> None:
        if self._case_refs.get(case_reference) == case_id:
            del self._case_refs[case_reference]

    def put_case(self, case: CaseFile) -> None:
        self._cases[case.case_id] = case

    def get_case(self, case_id: str) -> CaseFile | None:
        return self._cases.get(case_id)

    def list_cases(self, limit: int) -> list[CaseFile]:
        ordered = sorted(
            self._cases.values(), key=lambda c: c.created_at, reverse=True
        )
        return ordered[:limit]

    def put_person(self, person: Person) -> None:
        self._persons[(person.case_id, person.person_id)] = person

    def get_person(self, case_id: str, person_id: str) -> Person | None:
        return self._persons.get((case_id, person_id))

    def list_persons(self, case_id: str) -> list[Person]:
        return [p for (cid, _), p in self._persons.items() if cid == case_id]

    def put_record(self, record: DentalRecord) -> None:
        self._records[(record.case_id, record.record_id)] = record

    def get_record(self, case_id: str, record_id: str) -> DentalRecord | None:
        return self._records.get((case_id, record_id))

    def list_records(
        self, case_id: str, record_type: RecordType | None = None
    ) -> list[DentalRecord]:
        records = [r for (cid, _), r in self._records.items() if cid == case_id]
        if record_type is not None:
            records = [r for r in records if r.record_type is record_type]
        return sorted(records, key=lambda r: r.created_at)

    def create_analysis_if_absent(self, analysis: AnalysisRecord) -> bool:
        key = (analysis.case_id, analysis.record_id, analysis.analysis_id)
        if key in self._analyses:
            return False
        self._analyses[key] = analysis
        return True

    def try_claim_analysis(self, case_id, record_id, analysis_id, claimed_at) -> bool:
        current = self._analyses.get((case_id, record_id, analysis_id))
        if current is None or current.status.value != "PENDING":
            return False
        current.status = AnalysisStatus.PROCESSING
        current.claimed_at = claimed_at
        return True

    def get_analysis(self, case_id, record_id, analysis_id) -> AnalysisRecord | None:
        return self._analyses.get((case_id, record_id, analysis_id))

    def put_analysis(self, analysis: AnalysisRecord) -> None:
        key = (analysis.case_id, analysis.record_id, analysis.analysis_id)
        self._analyses[key] = analysis

    def list_analyses(self, case_id, record_id) -> list[AnalysisRecord]:
        items = [
            a
            for (cid, rid, _), a in self._analyses.items()
            if cid == case_id and rid == record_id
        ]
        return sorted(items, key=lambda a: a.created_at, reverse=True)

    def put_comparison_if_absent(self, comparison: ComparisonRecord) -> bool:
        key = (comparison.case_id, comparison.comparison_id)
        if key in self._comparisons:
            return False
        self._comparisons[key] = comparison
        return True

    def get_comparison(self, case_id, comparison_id) -> ComparisonRecord | None:
        return self._comparisons.get((case_id, comparison_id))

    def list_comparisons(self, case_id) -> list[ComparisonRecord]:
        items = [c for (cid, _), c in self._comparisons.items() if cid == case_id]
        return sorted(items, key=lambda c: c.created_at, reverse=True)


def _strip_keys(item: dict) -> dict:
    return {
        k: v
        for k, v in item.items()
        if k not in {"PK", "SK", "GSI1PK", "GSI1SK"}
    }


class DynamoDBCaseRepository:
    """Boto3 adapter over the single table (design 5.1). Not exercised in
    unit tests (would need a deployed table); compile-checked only."""

    def __init__(self, table_name: str, resource=None) -> None:
        if resource is None:
            import boto3

            resource = boto3.resource("dynamodb")
        self._table = resource.Table(table_name)

    # -- case reference uniqueness via a pointer item (no extra GSI needed)
    def reserve_case_reference(self, case_reference: str, case_id: str) -> bool:
        from botocore.exceptions import ClientError

        try:
            self._table.put_item(
                Item={
                    "PK": case_ref_pk(case_reference),
                    "SK": case_ref_pk(case_reference),
                    "caseId": case_id,
                },
                ConditionExpression="attribute_not_exists(PK)",
            )
            return True
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return False
            raise

    def release_case_reference(self, case_reference: str, case_id: str) -> None:
        self._table.delete_item(
            Key={"PK": case_ref_pk(case_reference), "SK": case_ref_pk(case_reference)}
        )

    def put_case(self, case: CaseFile) -> None:
        item = case.model_dump(mode="json", by_alias=True)
        item.update(
            {
                "PK": case_pk(case.case_id),
                "SK": case_sk(case.case_id),
                "GSI1PK": "CASES",
                "GSI1SK": f"{case.created_at.isoformat()}#{case.case_id}",
            }
        )
        self._table.put_item(Item=item)

    def get_case(self, case_id: str) -> CaseFile | None:
        resp = self._table.get_item(
            Key={"PK": case_pk(case_id), "SK": case_sk(case_id)}
        )
        item = resp.get("Item")
        return CaseFile.model_validate(_strip_keys(item)) if item else None

    def list_cases(self, limit: int) -> list[CaseFile]:
        resp = self._table.query(
            IndexName="GSI1",
            KeyConditionExpression="GSI1PK = :pk",
            ExpressionAttributeValues={":pk": "CASES"},
            ScanIndexForward=False,
            Limit=limit,
        )
        return [CaseFile.model_validate(_strip_keys(i)) for i in resp.get("Items", [])]

    def put_person(self, person: Person) -> None:
        item = person.model_dump(mode="json", by_alias=True)
        item.update({"PK": case_pk(person.case_id), "SK": person_sk(person.person_id)})
        self._table.put_item(Item=item)

    def get_person(self, case_id: str, person_id: str) -> Person | None:
        resp = self._table.get_item(
            Key={"PK": case_pk(case_id), "SK": person_sk(person_id)}
        )
        item = resp.get("Item")
        return Person.model_validate(_strip_keys(item)) if item else None

    def list_persons(self, case_id: str) -> list[Person]:
        resp = self._table.query(
            KeyConditionExpression="PK = :pk AND begins_with(SK, :sk)",
            ExpressionAttributeValues={":pk": case_pk(case_id), ":sk": "PERSON#"},
        )
        return [Person.model_validate(_strip_keys(i)) for i in resp.get("Items", [])]

    def put_record(self, record: DentalRecord) -> None:
        item = record.model_dump(mode="json", by_alias=True)
        item.update(
            {"PK": case_pk(record.case_id), "SK": record_sk(record.record_id)}
        )
        self._table.put_item(Item=item)

    def get_record(self, case_id: str, record_id: str) -> DentalRecord | None:
        resp = self._table.get_item(
            Key={"PK": case_pk(case_id), "SK": record_sk(record_id)}
        )
        item = resp.get("Item")
        return DentalRecord.model_validate(_strip_keys(item)) if item else None

    def list_records(
        self, case_id: str, record_type: RecordType | None = None
    ) -> list[DentalRecord]:
        resp = self._table.query(
            KeyConditionExpression="PK = :pk AND begins_with(SK, :sk)",
            ExpressionAttributeValues={":pk": case_pk(case_id), ":sk": "RECORD#"},
        )
        records = [
            DentalRecord.model_validate(_strip_keys(i)) for i in resp.get("Items", [])
        ]
        if record_type is not None:
            records = [r for r in records if r.record_type is record_type]
        return records

    # ------------------------------------------------------------- analyses
    @staticmethod
    def _analysis_sk(record_id: str, analysis_id: str) -> str:
        return f"ANALYSIS#{record_id}#{analysis_id}"

    def create_analysis_if_absent(self, analysis: AnalysisRecord) -> bool:
        from botocore.exceptions import ClientError

        item = analysis.model_dump(mode="json", by_alias=True)
        item.update(
            {
                "PK": case_pk(analysis.case_id),
                "SK": self._analysis_sk(analysis.record_id, analysis.analysis_id),
            }
        )
        try:
            self._table.put_item(
                Item=item, ConditionExpression="attribute_not_exists(PK)"
            )
            return True
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return False
            raise

    def try_claim_analysis(self, case_id, record_id, analysis_id, claimed_at) -> bool:
        from botocore.exceptions import ClientError

        try:
            self._table.update_item(
                Key={
                    "PK": case_pk(case_id),
                    "SK": self._analysis_sk(record_id, analysis_id),
                },
                UpdateExpression="SET #st = :processing, claimedAt = :claimed",
                ConditionExpression="#st = :pending",
                ExpressionAttributeNames={"#st": "status"},
                ExpressionAttributeValues={
                    ":processing": AnalysisStatus.PROCESSING.value,
                    ":pending": AnalysisStatus.PENDING.value,
                    ":claimed": claimed_at.isoformat(),
                },
            )
            return True
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return False
            raise

    def get_analysis(self, case_id, record_id, analysis_id) -> AnalysisRecord | None:
        resp = self._table.get_item(
            Key={
                "PK": case_pk(case_id),
                "SK": self._analysis_sk(record_id, analysis_id),
            }
        )
        item = resp.get("Item")
        return AnalysisRecord.model_validate(_strip_keys(item)) if item else None

    def put_analysis(self, analysis: AnalysisRecord) -> None:
        item = analysis.model_dump(mode="json", by_alias=True)
        item.update(
            {
                "PK": case_pk(analysis.case_id),
                "SK": self._analysis_sk(analysis.record_id, analysis.analysis_id),
            }
        )
        self._table.put_item(Item=item)

    def list_analyses(self, case_id, record_id) -> list[AnalysisRecord]:
        resp = self._table.query(
            KeyConditionExpression="PK = :pk AND begins_with(SK, :sk)",
            ExpressionAttributeValues={
                ":pk": case_pk(case_id),
                ":sk": f"ANALYSIS#{record_id}#",
            },
            ScanIndexForward=False,
        )
        return [
            AnalysisRecord.model_validate(_strip_keys(i)) for i in resp.get("Items", [])
        ]

    # ---------------------------------------------------------- comparisons
    @staticmethod
    def _comparison_sk(comparison_id: str) -> str:
        return f"COMPARISON#{comparison_id}"

    def put_comparison_if_absent(self, comparison: ComparisonRecord) -> bool:
        from botocore.exceptions import ClientError

        item = comparison.model_dump(mode="json", by_alias=True)
        item.update(
            {
                "PK": case_pk(comparison.case_id),
                "SK": self._comparison_sk(comparison.comparison_id),
            }
        )
        try:
            self._table.put_item(
                Item=item, ConditionExpression="attribute_not_exists(PK)"
            )
            return True
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return False
            raise

    def get_comparison(self, case_id, comparison_id) -> ComparisonRecord | None:
        resp = self._table.get_item(
            Key={
                "PK": case_pk(case_id),
                "SK": self._comparison_sk(comparison_id),
            }
        )
        item = resp.get("Item")
        return ComparisonRecord.model_validate(_strip_keys(item)) if item else None

    def list_comparisons(self, case_id) -> list[ComparisonRecord]:
        resp = self._table.query(
            KeyConditionExpression="PK = :pk AND begins_with(SK, :sk)",
            ExpressionAttributeValues={
                ":pk": case_pk(case_id),
                ":sk": "COMPARISON#",
            },
            ScanIndexForward=False,
        )
        return [
            ComparisonRecord.model_validate(_strip_keys(i)) for i in resp.get("Items", [])
        ]
