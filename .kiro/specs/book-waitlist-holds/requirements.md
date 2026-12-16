# Requirements: Book Waitlist & Pickup Reservation (Provider side of RFC-2026-023)

## Introduction

Provider half of RFC-2026-023. Books-api owns a per-book **waitlist** and a new
`HOLD_PENDING_PICKUP` state. Users join the waitlist on a checked-out book; when it is
returned (via a new release endpoint called by loans-api), the book is reserved exclusively
for the next user in line for 24 hours instead of becoming publicly available. Expiry is
lazy/on-read: any read or claim that observes an expired hold advances the queue.

Baseline: books keyed on `isbn`; `status ∈ AVAILABLE | CHECKED_OUT | QUARANTINED` (default
AVAILABLE on read); `version` optimistic counter; `update-status` does atomic conditional
transitions; `get-one` returns `{ id, title, author, status, version }`. `{id}` == `isbn`.

## Requirements

### Requirement 1 — Join the waitlist

**User story:** As a user, when a book is checked out, I want to join its waitlist so I'm
reserved a turn.

#### Acceptance Criteria

1. The system SHALL expose `POST /books/{id}/holds` (Cognito-authorized); the caller is the
   JWT `sub`.
2. WHEN the book's status is `CHECKED_OUT` THEN the system SHALL add the caller to the
   waitlist (ordered by join time) and respond `201` with `{ bookId, userId, position }`.
3. WHEN the caller is already on the waitlist THEN the join SHALL be idempotent: respond
   `201` (or `200`) with their existing position; no duplicate entry.
4. WHEN the book's status is NOT `CHECKED_OUT` (AVAILABLE, HOLD_PENDING_PICKUP, QUARANTINED)
   THEN the system SHALL respond `409` with a message (AVAILABLE → just borrow; others →
   not joinable).
5. WHEN the book does not exist THEN the system SHALL respond `404`.
6. Position SHALL be 1-based reflecting queue order among waiting users.

### Requirement 2 — HOLD_PENDING_PICKUP state & release on return

**User story:** As the library, when a borrower returns a book with people waiting, I want
it reserved for the next in line, not made public.

#### Acceptance Criteria

1. The system SHALL recognize `HOLD_PENDING_PICKUP` as a valid book status, carrying
   `heldFor` (the reserved user's sub) and `holdExpiresAt` (ISO-8601, 24h from reservation).
2. The system SHALL expose `POST /books/{id}/release` (Cognito-authorized) that atomically:
   - IF the waitlist is non-empty: remove the head user, set `status = HOLD_PENDING_PICKUP`,
     `heldFor = that user`, `holdExpiresAt = now + 24h`; respond `200` with the resulting
     status + heldFor + holdExpiresAt.
   - ELSE: set `status = AVAILABLE` (clearing any hold fields); respond `200`.
3. The release transition SHALL increment `version` and SHALL be a conditional update so
   concurrent releases cannot double-assign.
4. `release` SHALL be callable regardless of current status being CHECKED_OUT (it is the
   return hook); a release on a book with no holds is equivalent to today's "make AVAILABLE".
5. The 24-hour window SHALL be configurable via env `HOLD_TTL_HOURS` (default `24`).

### Requirement 3 — Lazy on-read expiry

**User story:** As a user next in line, I want an abandoned hold to roll to me without
waiting on a background job.

#### Acceptance Criteria

1. WHEN any read (`GET /books/{id}`) or claim path observes `status = HOLD_PENDING_PICKUP`
   with `holdExpiresAt < now` THEN the system SHALL, before responding, advance the hold:
   remove the expired holder and either reserve the next waitlisted user
   (`HOLD_PENDING_PICKUP`, new 24h window) or set `AVAILABLE` if the queue is empty.
2. The advance SHALL be atomic (conditional update) so concurrent observers don't
   double-advance.
3. Lazy expiry SHALL make the claim path correct without any scheduler; a periodic sweep is
   explicitly OUT OF SCOPE (RFC phase 3).

### Requirement 4 — GET /books/{id} DTO extension

#### Acceptance Criteria

1. `GET /books/{id}` SHALL return `{ id, title, author, status, version, holdsCount }` and,
   when `status = HOLD_PENDING_PICKUP`, additionally `heldFor` and `holdExpiresAt`.
2. The GET SHALL apply lazy expiry (Requirement 3.1) before composing the response.
3. Existing consumers reading only `status/version` SHALL be unaffected (additive fields).

### Requirement 5 — Claim transition (checkout from HOLD_PENDING_PICKUP)

**User story:** As the reserved user, I want to check the book out during my window.

#### Acceptance Criteria

1. `PATCH /books/{id}/status` SHALL support a checkout transition from
   `HOLD_PENDING_PICKUP` to `CHECKED_OUT` that is conditional on BOTH
   `status = HOLD_PENDING_PICKUP` AND `heldFor = :claimant`, where the claimant is supplied
   by the caller (loans-api passes the borrower's sub).
2. WHEN the claimant does not match `heldFor` THEN the transition SHALL fail (409), so only
   the reserved user can claim.
3. On a successful claim the hold fields (`heldFor`, `holdExpiresAt`) SHALL be cleared and
   `version` incremented.
4. The existing `AVAILABLE → CHECKED_OUT` checkout SHALL remain unchanged.

### Requirement 6 — Conventions, scope, guards

#### Acceptance Criteria

1. AWS SDK v3, honor `AWS_SAM_LOCAL`, Node.js 24; unit tests via `aws-sdk-client-mock` +
   mocha/chai.
2. A user SHALL NOT be able to join the waitlist for a book they are not permitted to (only
   the status guard in Req 1 is required; "can't hold your own active loan" is a loans-api
   concern and is best-effort here).
3. New endpoints SHALL use their own path collections where needed to avoid API Gateway
   sibling path-variable collisions (lesson from prior deploys).
4. New IAM SHALL be least-privilege: holds table CRUD + books table CRUD for the hold
   functions.
