import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkForDuplicateIsbn } from '../isbn.ts';

describe('R-BOOKS-01: ISBN Validation and Duplicate Prevention', () => {
  it('R-BOOKS-01: Should return isDuplicate as true for a known duplicate ISBN', async () => {
    const result = await checkForDuplicateIsbn('9780747532743');
    assert.strictEqual(result.isDuplicate, true);
  });

  it('R-BOOKS-02: Should return isDuplicate as false for an unknown ISBN', async () => {
    const result = await checkForDuplicateIsbn('9781234567890');
    assert.strictEqual(result.isDuplicate, false);
  });

  it('R-BOOKS-03: Should handle non-string input gracefully', async () => {
    const result = await checkForDuplicateIsbn(12345 as unknown as string);
    assert.strictEqual(result.isDuplicate, false);
  });

  it('R-BOOKS-04: Should handle empty string input gracefully', async () => {
    const result = await checkForDuplicateIsbn('');
    assert.strictEqual(result.isDuplicate, false);
  });
});
