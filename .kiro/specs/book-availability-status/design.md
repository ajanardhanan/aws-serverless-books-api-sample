# Design: Book Availability & Status (Provider side of RFC-2026-021)

## Overview

Add two Lambda-backed endpoints to books-api and extend the book schema with `status` and
`version`, all additive and backward compatible. The atomic guarantee for reservations
lives here, in a single DynamoDB **conditional `UpdateItem`**.

- `GET /books/{id}` → new function `src/books/get-one/`
- `PATCH /books/{id}/status` → new function `src/books/update-status/`
- `POST /books` (existing `create`) → set `status=AVAILABLE`, `version=0` on new items

## Architecture

```
GET   /books/{id}         → get-one        → GetItem        → 200 {id,title,author,status,version} | 404
PATCH /books/{id}/status  → update-status  → UpdateItem     → 200 | 404 | 409 | 400
       (Cognito-authorized)                  (conditional)
POST  /books              → create         → PutItem        (now writes status/version defaults)
```

All three share `BooksTable` (PK `isbn`). `{id}` path param == `isbn`.

## Components and Interfaces

### 1. `src/books/get-one/index.ts`

```ts
// GET /books/{id}
const id = event.pathParameters.id;
const { Item } = await client.send(new GetItemCommand({ TableName, Key: { isbn: { S: id } } }));
if (!Item) return json(404, { message: 'Book not found' });
return json(200, toDto(Item));
```

`toDto` maps a stored item to `{ id, title, author, status, version }`, applying read-time
defaults:
- `status = Item.status?.S ?? 'AVAILABLE'`
- `version = Item.version?.N ? parseInt(...) : 0`

Public (no authorizer), consistent with `GET /books`.

### 2. `src/books/update-status/index.ts`

```ts
// PATCH /books/{id}/status  body { status, expectedStatus }
const id = event.pathParameters.id;
const { status, expectedStatus } = JSON.parse(event.body);   // validate both ∈ {AVAILABLE,CHECKED_OUT}
try {
  const { Attributes } = await client.send(new UpdateItemCommand({
    TableName,
    Key: { isbn: { S: id } },
    UpdateExpression: 'SET #s = :newStatus ADD #v :one',
    ConditionExpression:
      'attribute_exists(isbn) AND (#s = :expected OR (attribute_not_exists(#s) AND :expected = :available))',
    ExpressionAttributeNames: { '#s': 'status', '#v': 'version' },
    ExpressionAttributeValues: {
      ':newStatus': { S: status },
      ':expected':  { S: expectedStatus },
      ':available': { S: 'AVAILABLE' },
      ':one':       { N: '1' }
    },
    ReturnValues: 'ALL_NEW'
  }));
  return json(200, toDto(Attributes));
} catch (e) {
  if (e instanceof ConditionalCheckFailedException) {
    // Ambiguous: either the item doesn't exist, or status != expected.
    // Disambiguate with a GetItem to return 404 vs 409.
    const { Item } = await client.send(new GetItemCommand({ TableName, Key: { isbn: { S: id } } }));
    return Item ? json(409, { message: 'Book status does not match expected status' })
                : json(404, { message: 'Book not found' });
  }
  return { statusCode: 500, headers: {}, body: '' };
}
```

**Why the `attribute_not_exists(#s) AND :expected = :available` clause:** pre-existing books
have no stored `status`; they must be treated as `AVAILABLE` so a first checkout
(`expectedStatus=AVAILABLE`) succeeds against them (Requirement 1.3 / 5.1).

**Why a follow-up `GetItem` on condition failure:** DynamoDB's
`ConditionalCheckFailedException` does not by itself distinguish "missing item" from
"status mismatch". One extra read on the (rare) failure path lets us return the correct
`404` vs `409`. This read is only on the failure branch, so the hot path stays single-write.

### 3. `src/books/create/index.ts` (modify)

Add two attributes to the `PutItem` `Item`:

```ts
status:  { S: 'AVAILABLE' },
version: { N: '0' },
```

No other change; the existing ISBN validation, conditional `attribute_not_exists(isbn)`,
201 contract, and error handling are untouched.

### Shared validation

Both new handlers validate inputs:
- `get-one`: `id` path param present (API Gateway guarantees it for the route).
- `update-status`: body parses as JSON; `status` and `expectedStatus` each ∈
  `{AVAILABLE, CHECKED_OUT}` → else `400`.

## Data Models

| Attribute | Type | Notes |
|-----------|------|-------|
| isbn | S | PK (also the `id` in the contract) — unchanged |
| title, author, year, publisher, rating, pages | — | unchanged |
| **status** | S | `AVAILABLE` \| `CHECKED_OUT`; absent on old rows → default `AVAILABLE` |
| **version** | N | optimistic counter; absent on old rows → default `0`; `ADD #v :one` on each status change |

`SimpleTable` in SAM only declares the key schema, so **no template change to the table
itself is required** to add non-key attributes (DynamoDB is schemaless beyond keys).

## template.yml changes

- Add `GetBook` function (public) → `GET /books/{id}`.
- Add `UpdateBookStatus` function (Cognito-authorized) → `PATCH /books/{id}/status`, with
  `DynamoDBCrudPolicy` (needs `UpdateItem` + `GetItem`) on `BooksTable`.
- Reuse the existing `BooksApi` (same authorizer) and `BooksTable`.
- `GetBook` uses `DynamoDBReadPolicy`.

No change to the table resource, Cognito resources, or existing functions' events.

## Error Handling

| Endpoint / condition | HTTP |
|----------------------|------|
| GET existing | 200 |
| GET missing | 404 |
| PATCH ok | 200 |
| PATCH bad body / invalid enum | 400 |
| PATCH status mismatch | 409 |
| PATCH missing book | 404 |
| any other DynamoDB/runtime error | 500 |

## Testing Strategy

`aws-sdk-client-mock` + mocha/chai, matching repo style.

- **get-one:** existing → 200 + DTO (incl. defaults for a row missing status/version);
  missing → 404.
- **update-status:** happy path AVAILABLE→CHECKED_OUT → 200, asserts `UpdateItemCommand`
  with the conditional expression and `ADD #v :one`; mismatch (mock reject with
  `ConditionalCheckFailedException`, follow-up GetItem returns Item) → 409; missing (reject
  + follow-up GetItem empty) → 404; bad body → 400; other error → 500.
- **create:** updated assertion that the stored `Item` now includes
  `status={S:'AVAILABLE'}` and `version={N:'0'}`; all existing create tests still pass.

Repo-level: `sam build`. (Plain `sam validate` has the pre-existing `AutoPublishAlias`
false positive noted in the prior spec; `sam build` is the authoritative check.)

## Decisions & trade-offs

- **Conditional `UpdateItem` vs read-modify-write:** conditional update is atomic and is
  the whole point (Requirement 3.7); read-modify-write has a race.
- **One extra GetItem on failure:** accepted to return correct 404 vs 409; only on the
  (uncommon) failure branch.
- **Read-time defaults vs mandatory backfill:** defaults chosen so the provider deploys
  with zero data migration (RFC §5). Backfill is optional/idempotent.
- **`version` increment via `ADD`:** atomic increment in the same conditional write.
