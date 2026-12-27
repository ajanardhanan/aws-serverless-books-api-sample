# Requirements — RFC-2026-022: Book Quarantine on Loan Dispute (event-driven)
> Repository: `ajanardhanan/aws-serverless-books-api-sample` | RFC: `RFC-2026-022-v1` | Revision: v1
## EARS Acceptance Criteria
- **R-BOOKS-01**: WHEN `aws-serverless-books-api-sample` handles a request/event for "Book Quarantine on Loan Dispute (event-driven)", it SHALL enforce: | Tier | Significant (new cross-service async contract + new IaC) |.
- **R-BOOKS-02**: IF inbound traffic or SNS events carry `sandbox-id`, THEN `aws-serverless-books-api-sample` SHALL isolate state across DynamoDB, SNS->SQS and propagate `baggage: sandbox-id` downstream.
- **R-BOOKS-03**: WHEN duplicate requests or SQS redeliveries arrive, `aws-serverless-books-api-sample` SHALL remain strictly idempotent without side-effect duplication.
- **R-BOOKS-04**: WHILE operating under sandbox load, `aws-serverless-books-api-sample` SHALL keep p99 latency <= 120ms and zero baseline data/queue pollution.