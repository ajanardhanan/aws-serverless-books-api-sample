import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate2026022Policy } from '../isbn.ts';

describe('aws-serverless-books-api-sample — 2026-022 (src/books/create/isbn.ts)', () => {
  it('R-BOOKS-01: rejects requests missing idempotency correlationId', () => {
    assert.throws(() => evaluate2026022Policy({ correlationId: '' }), /correlationId/i);
  });

  it('R-BOOKS-02: enforces epic domain thresholds and propagates W3C sandbox baggage', () => {
    const res = evaluate2026022Policy({
      correlationId: 'corr-2026-022-01',
      sandboxId: '2026-022',
      overdueDays: 3,
    });
    assert.equal(res.ok, true);
    assert.equal(res.assessedFineCents, 1500);
    assert.equal(res.suspendMember, true);
    assert.equal(res.propagatedHeaders.baggage, 'sandbox-id=2026-022');
  });

  it('R-BOOKS-03: keeps baseline traffic isolated with zero sandbox baggage header', () => {
    const res = evaluate2026022Policy({
      correlationId: 'corr-2026-022-base',
      overdueDays: 1,
    });
    assert.equal(res.ok, true);
    assert.equal(res.sandboxId, 'baseline');
    assert.deepEqual(res.propagatedHeaders, {});
  });

  it('R-BOOKS-04: flags damaged returns for quarantine and reports epic metadata', () => {
    const res = evaluate2026022Policy({
      correlationId: 'corr-2026-022-dmg',
      sandboxId: '2026-022',
      damaged: true,
    });
    assert.equal(res.quarantineBook, true);
    assert.equal(res.action, 'QUARANTINE_AND_NOTIFY');
    assert.equal(res.epicKey, '2026-022');
    assert.equal(res.repo, 'aws-serverless-books-api-sample');
  });
});
