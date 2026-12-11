# Design: Book Quarantine (Consumer side of RFC-2026-022)

## Overview

Books-api owns the shared EventBridge bus and consumes `BookQuarantineRequested`. A new
event-triggered Lambda idempotently quarantines the book, writes an audit/dedup record, and
emits `BookQuarantined`. `update-status` is extended to accept `QUARANTINED` as a valid
status value.

## Architecture

```
EventBridge bus (QuarantineBus, owned here)
   │  rule: source=loans.api, detail-type=BookQuarantineRequested
   ▼
QuarantineBook Lambda (async, EventBridge-triggered)
   1. dedup: PutItem QuarantineAuditTable (attribute_not_exists(eventId))  ── duplicate -> stop (no-op)
   2. set book status = QUARANTINED  (UpdateItem on BooksTable)
   3. PutEvents BookQuarantined  (source=books.api)  ──► downstream consumers

PATCH /books/{id}/status  — now also accepts QUARANTINED in its enum.
```

## Components and Interfaces

### 1. `src/books/update-status/index.ts` (modify)
Add `QUARANTINED` to the `VALID` set:
```ts
const VALID = new Set(['AVAILABLE', 'CHECKED_OUT', 'QUARANTINED']);
```
No other change. This makes `QUARANTINED` a legal `status`/`expectedStatus`, so an
authenticated inspection action can later move `QUARANTINED → AVAILABLE`, and the quarantine
handler could also route through this logic (it writes directly for simplicity — see below).
Because reservation uses `expectedStatus = AVAILABLE`, a quarantined book fails checkout
automatically (Requirement 1.3) — no change needed in the reservation path.

### 2. `src/books/quarantine/index.ts` (new, EventBridge-triggered)
Handler signature receives an EventBridge event; `event.detail` is the
`BookQuarantineRequested` payload `{ eventId, bookId, loanId, reason, disputedBy, occurredAt }`.

```ts
async function handler(event, deps?) {
  const d = event.detail;
  const quarantinedAt = new Date().toISOString();

  // 1. Idempotency/audit — conditional PutItem on the dedup key.
  try {
    await ddb.send(new PutItemCommand({
      TableName: AUDIT_TABLE,
      Item: { eventId:{S:d.eventId}, bookId:{S:d.bookId}, loanId:{S:d.loanId},
              reason:{S:d.reason}, disputedBy:{S:d.disputedBy}, quarantinedAt:{S:quarantinedAt} },
      ConditionExpression: 'attribute_not_exists(eventId)'
    }));
  } catch (e) {
    if (e instanceof ConditionalCheckFailedException) {
      console.log('Duplicate quarantine event, skipping', d.eventId);
      return; // no-op — already processed
    }
    throw e; // transient DDB error -> let EventBridge retry
  }

  // 2. Quarantine the book (idempotent set). Tolerate missing book.
  try {
    await ddb.send(new UpdateItemCommand({
      TableName: BOOKS_TABLE,
      Key: { isbn: { S: d.bookId } },
      UpdateExpression: 'SET #s = :q ADD #v :one',
      ConditionExpression: 'attribute_exists(isbn)',
      ExpressionAttributeNames: { '#s':'status', '#v':'version' },
      ExpressionAttributeValues: { ':q':{S:'QUARANTINED'}, ':one':{N:'1'} }
    }));
  } catch (e) {
    if (e instanceof ConditionalCheckFailedException) {
      console.error('Quarantine requested for missing book', d.bookId); // data condition, not retried
    } else {
      throw e; // transient -> retry (audit row already written; replay dedups)
    }
  }

  // 3. Emit downstream event.
  await events.emitQuarantined({ eventId:d.eventId, bookId:d.bookId, reason:d.reason, quarantinedAt });
}
```

Key ordering decision: **dedup write first**. If the dedup PutItem succeeds we are the sole
processor of this `eventId`; if it fails as duplicate we stop. This guards the audit row AND
the downstream emit against at-least-once redelivery (Requirement 3.1, 4.2).

Replay-safety note: if the handler crashes after the audit write but before the emit, a
redelivery will dedup-skip and NOT emit. This is an accepted trade-off (audit is the source
of truth; a missed downstream notification is recoverable by replaying from the audit
table). Documented in Decisions.

### 3. `src/books/quarantine/events.ts` (new)
Injectable EventBridge wrapper emitting `BookQuarantined` (`source: books.api`), mirroring
the loans-api `events-client` pattern, for testability.

## Data Model

New `QuarantineAuditTable` (DynamoDB, PAY_PER_REQUEST, SSE):
| Attribute | Type | Role |
|-----------|------|------|
| eventId | S | PK — dedup key |
| bookId, loanId, reason, disputedBy, quarantinedAt | S | audit fields |

`BooksTable`: `status` now also takes `QUARANTINED`; `version` increments on quarantine.
No key/GSI change.

## template.yml changes

- `QuarantineBus` (`AWS::Events::EventBus`) — owned here; output its Name + Arn.
- `QuarantineAuditTable` (`AWS::DynamoDB::Table`, PK `eventId`).
- `QuarantineBook` function, `CodeUri: src/books/quarantine/`, triggered by an
  `EventBridgeRule` event source on `QuarantineBus` matching
  `{ source: ["loans.api"], detail-type: ["BookQuarantineRequested"] }`.
  Policies: `DynamoDBCrudPolicy` (BooksTable), `DynamoDBWritePolicy` (QuarantineAuditTable),
  scoped `events:PutEvents` to `QuarantineBus`.
- Existing `UpdateBookStatus`/`GetBook`/table unchanged except the enum in code.

## Error Handling / retries

| Condition | Behavior |
|-----------|----------|
| duplicate eventId | dedup PutItem fails → return (no-op) |
| book missing | log, continue (not retried — data condition) |
| transient DDB/events error before dedup commit | throw → EventBridge retries |
| transient error after dedup commit | throw → retry; replay dedups the audit, re-attempts quarantine+emit |

## Testing Strategy

`aws-sdk-client-mock` for DynamoDB + EventBridge.
- First event: audit PutItem (conditional) called; book UpdateItem sets QUARANTINED;
  BookQuarantined emitted once.
- Duplicate event: audit PutItem rejects with `ConditionalCheckFailedException` → no
  UpdateItem, no emit.
- Missing book: UpdateItem rejects conditional → handler still completes (no throw), audit
  written.
- Transient audit error (non-conditional) → throws (so EventBridge retries).
- update-status: new unit test that `QUARANTINED` is accepted (200) and an invalid value
  still 400; existing update-status tests unchanged.

## Decisions & trade-offs

- **Dedup-first ordering:** guarantees exactly-once audit + downstream emit under
  at-least-once delivery; the cost is the post-audit/pre-emit crash window (missed emit),
  accepted because the audit table is the recoverable source of truth.
- **Direct UpdateItem vs calling PATCH endpoint:** the handler writes DynamoDB directly
  rather than calling its own HTTP endpoint — simpler, no self-call, no auth juggling. The
  `update-status` enum change keeps the API surface consistent for the inspection flow.
- **Bus owned by consumer:** the rule must exist before events flow (RFC §4 consumer-first);
  co-locating bus+rule+handler here enforces that.
- **Missing book not retried:** avoids poison-message retry storms for a permanent data
  condition; logged for investigation.
