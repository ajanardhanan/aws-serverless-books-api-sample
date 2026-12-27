import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateBookStatus } from '../isbn.ts';

describe('R-BOOKS-01: validateBookStatus function', () => {
  it('R-BOOKS-01: should return null for invalid status', () => {
    const result = validateBookStatus('INVALID', 1);
    assert.strictEqual(result, null);
  });

  it('R-BOOKS-02: should return null for negative version', () => {
    const result = validateBookStatus('AVAILABLE', -1);
    assert.strictEqual(result, null);
  });

  it('R-BOOKS-03: should return valid BookStatus for AVAILABLE status', () => {
    const result = validateBookStatus('AVAILABLE', 1);
    assert.deepStrictEqual(result, { status: 'AVAILABLE', version: 1 });
  });

  it('R-BOOKS-04: should return valid BookStatus for CHECKED_OUT status', () => {
    const result = validateBookStatus('CHECKED_OUT', 2);
    assert.deepStrictEqual(result, { status: 'CHECKED_OUT', version: 2 });
  });
});
