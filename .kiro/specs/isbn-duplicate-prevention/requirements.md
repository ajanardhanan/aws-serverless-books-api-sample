# Requirements: ISBN Validation & Duplicate Prevention (POST /books)

## Introduction

The Books API currently accepts `POST /books` requests and writes the book to DynamoDB
with an unconditional `PutItemCommand`. Two gaps exist in the baseline:

1. **No ISBN validation.** The `isbn` field is taken as-is from the request body. A
   missing, empty, non-string, or malformed ISBN either causes an incidental `500`
   (when a later `.toString()` throws) or is stored verbatim.
2. **No duplicate prevention.** Because `PutItemCommand` has no condition expression, a
   `POST` with an `isbn` that already exists in the table **silently overwrites** the
   existing record and still returns `201`. The caller cannot tell they clobbered data.

This feature adds a validated, required `isbn` on book creation and prevents an existing
book from being overwritten, returning a clear conflict response instead.

Baseline (unchanged by this spec unless stated): `src/books/create/index.ts`,
single-table design keyed on `isbn` (String hash key, see `template.yml`
`BooksTable`), AWS SDK v3, `AWS_SAM_LOCAL` DynamoDB endpoint switch, Node.js 24.

## Requirements

### Requirement 1 — ISBN is required and validated

**User story:** As an API consumer, I want the API to reject a book with a missing or
malformed ISBN, so that I get a clear client error instead of a corrupt record or an
opaque 500.

#### Acceptance Criteria

1. WHEN a `POST /books` request body has no `isbn` field THEN the system SHALL reject the
   request with HTTP `400` and SHALL NOT call `PutItemCommand`.
2. WHEN the `isbn` field is present but is not a string (e.g. number, null, object) THEN
   the system SHALL reject the request with HTTP `400` and SHALL NOT call `PutItemCommand`.
3. WHEN the `isbn` field is a string that is empty or whitespace-only THEN the system
   SHALL reject the request with HTTP `400` and SHALL NOT call `PutItemCommand`.
4. WHEN the `isbn` field is a non-empty string THEN the system SHALL treat it as valid for
   the purposes of this requirement (format normalization rules are defined in Requirement 2).
5. WHEN the request body is not valid JSON THEN the system SHALL respond with HTTP `400`
   and SHALL NOT call `PutItemCommand`.
6. WHEN the system rejects a request for a validation reason THEN the response body SHALL
   be JSON containing a human-readable `message` describing the failure, and the
   `Content-Type` header SHALL be `application/json`.

### Requirement 2 — ISBN format validation

**User story:** As a data owner, I want stored ISBNs to conform to a recognizable ISBN
shape, so that the data store stays consistent and lookups are predictable.

#### Acceptance Criteria

1. WHEN validating `isbn` THEN the system SHALL accept a value that, after removing spaces
   and hyphens, is exactly 10 or 13 digits (ISBN-10 permits a trailing `X`/`x` as the
   check character; ISBN-13 is all digits).
2. WHEN the normalized `isbn` is not a valid ISBN-10 or ISBN-13 (wrong length, illegal
   characters, or failing check-digit) THEN the system SHALL reject the request with
   HTTP `400` per Requirement 1's error-shape rules.
3. WHEN the `isbn` passes validation THEN the system SHALL persist the ISBN in a single
   canonical normalized form (spaces and hyphens removed, any `X` check char uppercased)
   so that duplicate detection in Requirement 3 is not defeated by formatting differences.
4. The validation SHALL be implemented without adding AWS SDK v2 or external ISBN
   libraries unless the design explicitly justifies a dependency; prefer a small local
   validator.

### Requirement 3 — Duplicate prevention

**User story:** As a data owner, I want creating a book with an ISBN that already exists
to be rejected, so that an existing record is never silently overwritten.

#### Acceptance Criteria

1. WHEN a `POST /books` request has a valid `isbn` that does NOT already exist in the
   table THEN the system SHALL create the record and respond with HTTP `201` (preserving
   the existing success contract: empty body, `Content-Type: application/json`).
2. WHEN a `POST /books` request has a valid `isbn` that ALREADY exists in the table THEN
   the system SHALL NOT overwrite the existing record and SHALL respond with HTTP `409`
   (Conflict) with a JSON `message`.
3. The duplicate check SHALL be enforced atomically at the database level (a conditional
   write), not by a separate read-then-write, to avoid a race between concurrent requests.
4. WHEN the conditional write fails specifically because the item already exists THEN the
   system SHALL map that to the `409` response; any other DynamoDB error SHALL continue to
   map to the existing `500` behavior.

### Requirement 4 — Preserve existing contracts & conventions

**User story:** As a maintainer, I want this change scoped and consistent with the repo,
so that existing tests, deployment behavior, and other endpoints are unaffected.

#### Acceptance Criteria

1. The change SHALL be limited to the `src/books/create` package (plus its tests). The
   `get-all`, `create-pre-traffic`, and `pipeline` packages SHALL NOT be modified.
2. The system SHALL continue to honor `AWS_SAM_LOCAL` for the DynamoDB endpoint and
   continue to use AWS SDK v3 explicit clients and commands (no `aws-sdk` v2, no
   `.promise()`), per `AGENTS.md`.
3. The successful-creation response SHALL remain byte-for-byte compatible with the current
   `201` contract (`{ statusCode: 201, headers: { 'Content-Type': 'application/json' }, body: '' }`).
4. The IAM policy for the `CreateBook` function SHALL remain sufficient; if a conditional
   `PutItem` requires no new permissions beyond the existing `DynamoDBWritePolicy`, no
   template change SHALL be made. If additional permission is required, it SHALL be the
   minimum necessary and documented in the design.
5. Unit tests SHALL use `aws-sdk-client-mock` with mocha/chai, matching the existing test
   style in `src/books/create/tests/index.spec.ts`.

### Requirement 5 — Non-ISBN field handling (scope boundary)

**User story:** As a maintainer, I want the scope of validation clearly bounded, so that
this change does not silently expand into full-schema validation.

#### Acceptance Criteria

1. This spec SHALL focus on `isbn` validation and duplicate prevention. Validation of the
   other fields (`title`, `year`, `author`, `publisher`, `rating`, `pages`) is OUT OF
   SCOPE and their current handling SHALL be preserved.
2. The existing end-to-end test that expects HTTP `500` for a payload missing `publisher`
   SHALL be reviewed during design: the design SHALL state whether that test remains valid
   or must be updated, so the change to `isbn` validation does not unexpectedly break it.
```