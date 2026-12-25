# Design — LIB-209: Damaged-Item Incident Reporting, Replacement Fee Assessment & Book Retirement
> Repository: `ajanardhanan/aws-serverless-books-api-sample` | SME: Book Catalog SME (@books-codeowners) | Domain: book-catalog (http-api)

## Interfaces & Events
- GET /books/{bookId} — returns availability status (`AVAILABLE | RESERVED | QUARANTINED | ON_HOLD`) + active hold metadata
- PUT /books/{bookId}/status — atomic DynamoDB conditional update enforcing ISBN uniqueness & quarantine transitions
- POST /books/{bookId}/holds — FIFO waitlist hold reservation with 48h TTL expiry timestamp

## Technical & DryDock Isolation Contract
- Uses AWS SDK v3 DynamoDBDocumentClient with conditional expressions (`attribute_not_exists(isbn)` / version check).
- Propagates W3C `baggage: sandbox-id=<id>` and honors `AWS_SAM_LOCAL` / sandbox table prefixing.
- Emits `BookQuarantineRequested` and `WaitlistHoldExpired` events to SNS with `MessageAttributes.sandbox_id`.

## Target Files
- `src/books/create/index.ts (ISBN duplicate guard & validation)`
- `src/books/get-all/index.ts (filter quarantined copies from available catalog)`
- `template.yml (DynamoDB GSI & Lambda env vars preserving Stage parameter)`
- `.kiro/specs/<epic>/requirements.md, design.md, tasks.md`