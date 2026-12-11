# Requirements: Book Quarantine (Consumer side of RFC-2026-022)

## Introduction

Consumer half of cross-repo RFC `RFC-2026-022` (Book Quarantine on Loan Dispute). The Books
API owns the shared EventBridge bus and a rule that routes `BookQuarantineRequested` events
(emitted by loans-api) to a handler. The handler **idempotently** moves the book to
`QUARANTINED`, writes an audit record, and re-emits a `BookQuarantined` event for downstream
consumers. `QUARANTINED` blocks new checkouts until the book is inspected.

Baseline: books keyed on `isbn`; `status` ∈ `AVAILABLE | CHECKED_OUT` with read-time
default `AVAILABLE`; `update-status` performs the atomic conditional transition.

## Requirements

### Requirement 1 — QUARANTINED as a known status

**User story:** As the catalog, I need a quarantined state that blocks checkout, so damaged
books aren't lent out.

#### Acceptance Criteria

1. The system SHALL recognize `QUARANTINED` as a valid book `status`.
2. `update-status` (`PATCH /books/{id}/status`) SHALL accept `QUARANTINED` as a valid
   `status` and `expectedStatus` value (in addition to `AVAILABLE`/`CHECKED_OUT`).
3. A book in `QUARANTINED` SHALL NOT be checkout-able: because reservation requires
   `expectedStatus = AVAILABLE`, a quarantined book SHALL fail the reservation conditional
   (409). No additional change is required to enforce this beyond Requirement 1.1–1.2.
4. `GET /books/{id}` SHALL return `status = QUARANTINED` for a quarantined book.

### Requirement 2 — Event bus, rule, and routing

**User story:** As the consumer service, I need to receive quarantine-request events
reliably, so books are quarantined when loans report damage.

#### Acceptance Criteria

1. The system SHALL own a dedicated EventBridge event bus for `book.quarantine.v1` and
   export its name and ARN (so loans-api can be configured to emit to it).
2. The system SHALL define a rule matching `source = "loans.api"` and
   `detail-type = "BookQuarantineRequested"` targeting the quarantine handler Lambda.
3. The handler SHALL be invoked asynchronously by EventBridge (not via API Gateway).

### Requirement 3 — Idempotent quarantine + audit trail

**User story:** As a data owner, I need quarantine to be exactly-once in effect even though
event delivery is at-least-once, with a durable audit trail.

#### Acceptance Criteria

1. The handler SHALL dedup on `detail.eventId` by a conditional write
   (`attribute_not_exists(eventId)`) to a `QuarantineAuditTable` BEFORE applying the
   quarantine. A duplicate `eventId` SHALL be a no-op: no second status change and no second
   downstream event.
2. The audit record SHALL capture at least `{ eventId, bookId, loanId, reason, disputedBy,
   quarantinedAt }`.
3. WHEN a first-time event is processed THEN the handler SHALL set the book `status =
   QUARANTINED` (recording prior status for audit if available) and SHALL emit a
   `BookQuarantined` event (Requirement 4).
4. WHEN the referenced book does not exist THEN the handler SHALL record the audit/dedup
   entry and SHALL NOT fail fatally (log and complete); it SHALL NOT throw in a way that
   causes infinite EventBridge retries. (A missing book is a data condition, not a transient
   error.)
5. The quarantine status change SHALL itself be safe to re-apply (setting QUARANTINED when
   already QUARANTINED is acceptable), but the dedup in 3.1 is the primary guard against
   duplicate audit rows and duplicate downstream events.

### Requirement 4 — Downstream fan-out event

**User story:** As future downstream consumers (notifications, reporting), I want a
`BookQuarantined` event, so I can react without coupling to books-api internals.

#### Acceptance Criteria

1. On a first-time quarantine, the system SHALL emit `BookQuarantined` to the shared bus
   with `source = "books.api"`, `detail-type = "BookQuarantined"`, and
   `detail = { eventId, bookId, reason, quarantinedAt }` (echoing the triggering `eventId`).
2. A duplicate input event SHALL NOT produce a second `BookQuarantined` (guaranteed by the
   dedup in Requirement 3.1).

### Requirement 5 — Conventions, infra, scope

#### Acceptance Criteria

1. AWS SDK v3, honor `AWS_SAM_LOCAL`, Node.js 24, per `AGENTS.md`.
2. The handler SHALL have least-privilege IAM: `UpdateItem`/`GetItem` on `BooksTable`,
   `PutItem` on `QuarantineAuditTable`, and `events:PutEvents` to the shared bus only.
3. Unit tests SHALL use `aws-sdk-client-mock` (DynamoDB + EventBridge), matching repo style.
4. The inspection flow that clears `QUARANTINED` back to `AVAILABLE` is OUT OF SCOPE (a
   future operator action; `update-status` already permits the transition once an
   authenticated caller supplies `expectedStatus = QUARANTINED`).
