# Requirements: Book Availability & Status (Provider side of RFC-2026-021)

## Introduction

This is the **provider** half of cross-repo RFC `RFC-2026-021` (Book Availability &
Reservation Locking). The Books API gains a per-book availability state and two new
endpoints so the Loans API can atomically reserve a book. The change is **additive and
backward compatible**: existing `POST /books` and `GET /books` behavior is preserved, and
books created before this change remain readable.

Baseline: books are stored in `BooksTable` keyed on `isbn` (String PK). For this feature
the book identifier `{id}` **is the `isbn`**; the API surfaces it as `id`.

## Requirements

### Requirement 1 — Availability attributes on the schema

**User story:** As the reservations system, I need each book to carry an availability
status and a version, so that checkout can be made atomic.

#### Acceptance Criteria

1. The system SHALL support a `status` attribute on a book with values `AVAILABLE` or
   `CHECKED_OUT`, and a numeric `version` attribute.
2. WHEN a new book is created via `POST /books` THEN the system SHALL set `status=AVAILABLE`
   and `version=0`.
3. WHEN a book stored before this change (no `status`/`version`) is read THEN the system
   SHALL treat its `status` as `AVAILABLE` and its `version` as `0` (read-time default),
   without requiring a data backfill.
4. The existing `POST /books` and `GET /books` contracts SHALL otherwise be unchanged.

### Requirement 2 — GET /books/{id}

**User story:** As the Loans API, I need to read a single book's availability, so that I
can fast-fail a reservation before attempting the lock.

#### Acceptance Criteria

1. WHEN `GET /books/{id}` is called for an existing book THEN the system SHALL respond
   `200` with JSON `{ id, title, author, status, version }`.
2. WHEN the book does not exist THEN the system SHALL respond `404` with a JSON `message`.
3. The `status`/`version` in the response SHALL reflect the read-time defaults from
   Requirement 1.3 when absent in storage.
4. This endpoint MAY be public (consistent with the public `GET /books`); it SHALL NOT
   require a change to the public read model.

### Requirement 3 — PATCH /books/{id}/status (atomic conditional change)

**User story:** As the Loans API, I need to flip a book's status atomically with an
expected-value guard, so that concurrent checkouts cannot double-book.

#### Acceptance Criteria

1. The endpoint SHALL require authentication via the existing Cognito authorizer (same
   user pool), consistent with `POST /books`.
2. The request body SHALL be `{ status, expectedStatus }` where both are `AVAILABLE` or
   `CHECKED_OUT`. An invalid/missing body SHALL return `400` with a JSON `message`.
3. WHEN the target book exists AND its current status equals `expectedStatus` THEN the
   system SHALL set the new `status`, increment `version`, and respond `200` with
   `{ id, title, author, status, version }`.
4. The status change SHALL be performed as a **single DynamoDB conditional update**
   (`attribute_exists(isbn) AND #status = :expectedStatus`, treating a missing stored
   status as `AVAILABLE`). It SHALL NOT be a read-then-write.
5. WHEN the book exists but its current status does NOT equal `expectedStatus` THEN the
   system SHALL respond `409` with a JSON `message` (no change applied).
6. WHEN the book does not exist THEN the system SHALL respond `404` with a JSON `message`.
7. WHEN two concurrent requests both attempt `AVAILABLE → CHECKED_OUT` THEN at most ONE
   SHALL receive `200`; the other SHALL receive `409`.

### Requirement 4 — Preserve conventions & scope

**User story:** As a maintainer, I want this consistent with the repo and scoped.

#### Acceptance Criteria

1. The change SHALL stay within the books-api repo, adding new handler package(s) under
   `src/books/` and wiring in `template.yml`. Existing functions SHALL be modified only as
   needed to set defaults on create (Requirement 1.2).
2. The system SHALL use AWS SDK v3 explicit clients/commands, honor `AWS_SAM_LOCAL`, and
   target Node.js 24, per `AGENTS.md`.
3. New IAM permissions SHALL be the minimum necessary: the status function needs
   `UpdateItem` (DynamoDBCrudPolicy or an equivalent scoped policy) on `BooksTable`; the
   single-get function needs read access.
4. Unit tests SHALL use `aws-sdk-client-mock` with mocha/chai, matching the existing style.

### Requirement 5 — Backward compatibility (ties to RFC §5)

#### Acceptance Criteria

1. Books created before this change SHALL remain fully functional for read and status
   operations via the read-time defaults; NO backfill SHALL be required to deploy.
2. An optional backfill, if provided, SHALL be idempotent (only set `status`/`version`
   where absent).
