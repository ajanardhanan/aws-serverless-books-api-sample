# Tasks — LIB-209: Damaged-Item Incident Reporting, Replacement Fee Assessment & Book Retirement
> Repository: `ajanardhanan/aws-serverless-books-api-sample` | Linked RFC: `RFC-LIB-209-v1`

## Implementation & Verification Checklist
- [ ] Implement business rules & contract updates for R-BOOKS-01, R-BOOKS-02, R-BOOKS-03, R-BOOKS-04
- [ ] Add unit + consumer-driven contract tests covering happy path, error codes, and idempotency
- [ ] Verify DryDock sandbox isolation (W3C baggage / SNS filter policy / data prefixing)
- [ ] Run verification suite: `npm test (with aws-sdk-client-mock)` · `npm run build` · `sam validate && sam build` · `cd pipeline && cdk synth`