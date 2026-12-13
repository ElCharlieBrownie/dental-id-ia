"""Domain error types mapped to the API error envelope (design.md section 8)."""


class DomainError(Exception):
    """Base domain error with a stable machine-readable code."""

    status_code = 400
    code = "DOMAIN_ERROR"

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class ValidationError(DomainError):
    status_code = 400
    code = "VALIDATION_ERROR"


class NotFoundError(DomainError):
    status_code = 404
    code = "NOT_FOUND"


class ConflictError(DomainError):
    status_code = 409
    code = "CONFLICT"


class UnprocessableError(DomainError):
    status_code = 422
    code = "UNPROCESSABLE"
