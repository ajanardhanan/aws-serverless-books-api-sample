# Design: Book Waitlist & Pickup Reservation (Provider side of RFC-2026-023)

## Overview

Add a per-book waitlist and the `HOLD_PENDING_PICKUP` state. Three handler changes/additions
in books-api, plus a `HoldsTable`. Hold assignment and expiry are done with atomic
conditional writes; expiry is evaluated lazily whenever the book is read or claimed.

## Architecture

```
POST /books/{id}/holds   -> join-hold     -> (book CHECKED_OUT?) put Hold(bookId,userId,createdAt)
POST /books/{id}/release -> release-book  -> pop head hold -> HOLD_PENDING_PICKUP(heldFor,+TTL) | AVAILABLE
GET  /books/{id}         -> get-one       -> lazy-expire -> DTO incl heldFor/holdExpiresAt/holdsCount
PATCH /books/{id}/status -> update-status -> claim: HOLD_PENDING_PICKUP(+heldFor==claimant) -> CHECKED_OUT
```

## Data model

### HoldsTable (new)
| Attr | Type | Role |
|------|------|------|
| bookId | S | PK (partition) |
| createdAt | S | SK (ISO-8601 + uuid suffix for uniqueness/order) |
| userId | S | waiting user |

Query by `bookId` ordered by `createdAt` gives the FIFO queue. A GSI `bookId-userId` (or a
scan+filter for the sample) supports idempotent join (does this user already hold?). For the
sample, idempotency is enforced by a deterministic SK is avoided; instead join does a
Query(bookId) and checks membership before putting (acceptable; documented).

### BooksTable (existing) — hold fields on the item
| Attr | Type | Notes |
|------|------|-------|
| status | S | now also `HOLD_PENDING_PICKUP` |
| heldFor | S | reserved user's sub (present only in HOLD_PENDING_PICKUP) |
| holdExpiresAt | S | ISO-8601 pickup deadline |
| version | N | incremented on every transition |

## Components

### Shared helper `src/books/holds/holds-lib.ts`
Pure/semi-pure helpers reused by release, get-one, update-status:
- `listHolds(ddb, table, bookId): Promise<{userId, createdAt}[]>` — Query ordered.
- `popHeadHold(ddb, holdsTable, bookId): Promise<string | null>` — returns next userId and
  deletes that hold row (conditional delete); null if empty.
- `assignOrRelease(ddb, booksTable, holdsTable, bookId, ttlHours)` — the core atomic step:
  pop head; if a user, set book HOLD_PENDING_PICKUP(heldFor,holdExpiresAt=now+ttl); else set
  AVAILABLE and clear hold fields. Used by release AND by lazy expiry.
- `isExpired(item, now): boolean` — status==HOLD_PENDING_PICKUP && holdExpiresAt < now.
- `maybeLazyExpire(ddb, ..., item)` — if expired, call assignOrRelease and return the fresh
  item; else return item unchanged.

### `src/books/holds/join.ts` — POST /books/{id}/holds
1. authz (sub), id (400).
2. GetItem book; 404 if missing.
3. lazy-expire (an expired HOLD_PENDING_PICKUP may actually be re-evaluated first).
4. If status != CHECKED_OUT → 409 (`AVAILABLE`/`HOLD_PENDING_PICKUP`/`QUARANTINED` not
   joinable).
5. Query holds for bookId; if caller already present → return existing 1-based position
   (idempotent). Else PutItem Hold{bookId, createdAt=now#uuid, userId}.
6. 201 `{ bookId, userId, position }`.

### `src/books/holds/release.ts` — POST /books/{id}/release
1. authz, id.
2. GetItem book; 404 if missing.
3. `assignOrRelease(...)` — atomic: pop head hold →
   - user present: `UpdateItem SET status=HOLD_PENDING_PICKUP, heldFor=:u, holdExpiresAt=:exp ADD version :1`
     with `ConditionExpression attribute_exists(isbn)`.
   - none: `UpdateItem SET status=AVAILABLE REMOVE heldFor, holdExpiresAt ADD version :1`.
4. 200 with `{ id, status, heldFor?, holdExpiresAt?, version }`.

Note: release is the return hook; it does not require the book to currently be CHECKED_OUT
(loans-api calls it after it has already recorded the loan return). It simply reconciles the
book to its next correct state.

### `src/books/get-one/index.ts` (modify)
Before composing the DTO, run `maybeLazyExpire`. Extend `toDto` to include `holdsCount`
(Query count) and, when HOLD_PENDING_PICKUP, `heldFor` + `holdExpiresAt`.

### `src/books/update-status/index.ts` (modify) — add claim transition
Accept an optional `claimant` in the body for the HOLD_PENDING_PICKUP→CHECKED_OUT case.
Condition for a claim:
`status = :hold AND heldFor = :claimant` → `SET status=CHECKED_OUT REMOVE heldFor,
holdExpiresAt ADD version :1`. The existing `AVAILABLE→CHECKED_OUT` path
(`expectedStatus=AVAILABLE`) stays. Body shape:
`{ status:'CHECKED_OUT', expectedStatus:'HOLD_PENDING_PICKUP', claimant:'<sub>' }`.
`QUARANTINED` and `AVAILABLE` enum handling unchanged; add `HOLD_PENDING_PICKUP` to VALID.

## Concurrency / atomicity

- **Release / expiry advance:** the head-hold delete is a conditional delete on its SK, and
  the book UpdateItem is conditional on `isbn`. If two releases race, one pops the head and
  the other finds a different/empty head — no double-assign of the same user to two books'
  worth of state. (For the sample, the pop+assign is a short sequence; a production upgrade
  would wrap both in a `TransactWriteItems`; noted as a trade-off.)
- **Claim:** conditional `heldFor = :claimant` guarantees only the reserved user claims, and
  only once (version bump + clearing heldFor makes a second claim fail).
- **Lazy expiry races:** two readers both seeing expired → both call assignOrRelease; the
  conditional pop means only one succeeds in moving a given hold; the other no-ops. Final
  state is consistent.

## template.yml changes

- `HoldsTable` (PK bookId, SK createdAt), PAY_PER_REQUEST, SSE.
- `JoinHold` → `POST /books/{id}/holds` (Cognito), CRUD on BooksTable + HoldsTable.
- `ReleaseBook` → `POST /books/{id}/release` (Cognito), CRUD on both tables, env
  `HOLD_TTL_HOURS=24`.
- `GetBook`, `UpdateBookStatus`: add HoldsTable read (and CRUD for lazy expiry on GetBook),
  env `HOLD_TTL_HOURS`, `HOLDS_TABLE`.
- Paths `/books/{id}/holds` and `/books/{id}/release` are new sub-resources under the
  existing `/books/{id}` — same variable name `{id}`, so no sibling-variable collision.

## Error handling

| Case | HTTP |
|------|------|
| join when CHECKED_OUT | 201 |
| join idempotent (already waiting) | 201 (existing position) |
| join when not CHECKED_OUT | 409 |
| join/release/get missing book | 404 |
| release (holds) | 200 HOLD_PENDING_PICKUP | 
| release (no holds) | 200 AVAILABLE |
| claim by heldFor | 200 |
| claim by non-held user | 409 |
| bad body / missing id | 400 |
| other DDB error | 500 |

## Testing Strategy

`aws-sdk-client-mock` for DynamoDB (Query/Get/Put/Update/Delete).
- holds-lib: assignOrRelease with head present → HOLD_PENDING_PICKUP(+ttl); empty → AVAILABLE;
  isExpired boundary; position computation.
- join: 201 when CHECKED_OUT; idempotent re-join; 409 when AVAILABLE/HOLD/QUARANTINED; 404.
- release: holds present → HOLD_PENDING_PICKUP with heldFor+expiry+version bump; none →
  AVAILABLE; 404.
- get-one: DTO includes holdsCount; HOLD_PENDING_PICKUP exposes heldFor/holdExpiresAt; an
  expired hold on read triggers advance (assert the advancing UpdateItem).
- update-status: claim with matching claimant → CHECKED_OUT; non-matching → 409; existing
  AVAILABLE→CHECKED_OUT and QUARANTINED tests still pass.
- `sam build`.

## Decisions & trade-offs

- **Holds in a separate table** (not a list on the book item): avoids unbounded item growth
  and item-size limits; FIFO via sort key; clean idempotency via membership query.
- **assignOrRelease shared by release + lazy expiry:** one code path for "advance the hold
  state," used both on return and on observing an expired hold → consistent behavior.
- **Lazy expiry over scheduler:** claim-path correctness with zero background infra; sweep
  deferred (RFC phase 3).
- **pop+assign sequence vs TransactWriteItems:** sample uses a short conditional sequence;
  documented upgrade to a transaction for strict atomicity under heavy concurrency.
- **New sub-resource paths under `/books/{id}`:** reuse the `{id}` variable, avoiding the
  sibling path-variable collision that broke an earlier deploy.
