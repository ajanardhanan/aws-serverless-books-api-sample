# Specs

Feature specifications for this service. Each spec lives under
[`.kiro/specs/`](.kiro/specs/) and contains `requirements.md`, `design.md`, and
`tasks.md`.

> Note: `.kiro/` is a dot-folder, so it sorts near the top of the GitHub file list
> and does not appear in the rendered README. This page links to each spec directly.

| Spec | Summary |
|------|---------|
| [isbn-duplicate-prevention](.kiro/specs/isbn-duplicate-prevention/) | Require a validated ISBN on `POST /books` and prevent duplicate books via a conditional write. |
| [book-availability-status](.kiro/specs/book-availability-status/) | Add `status`/`version` to books; `GET /books/{id}` and atomic `PATCH /books/{id}/status`. Provider side of RFC-2026-021. |
| [book-quarantine](.kiro/specs/book-quarantine/) | EventBridge consumer that idempotently quarantines a book on a dispute event and re-emits `BookQuarantined`. Consumer side of RFC-2026-022. |

Cross-repo RFCs that coordinate these with the Loans API live in
[`spec-repo/governance/rfcs/`](https://github.com/ajanardhanan/spec-repo/tree/main/governance/rfcs).
