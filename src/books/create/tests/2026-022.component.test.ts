import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateCanonicalIsbn } from '../isbn.ts';

describe('generateCanonicalIsbn', () => {
  it('R-BOOKS-01: should return null for invalid ISBN', () => {
    assert.strictEqual(generateCanonicalIsbn('invalid-isbn'), null);
  });

  it('R-BOOKS-02: should normalize ISBN-10 correctly', () => {
    assert.strictEqual(generateCanonicalIsbn('0-306-40615-2'), '0306406152');
  });

  it('R-BOOKS-03: should normalize ISBN-13 correctly', () => {
    assert.strictEqual(generateCanonicalIsbn('978-3-16-148410-0'), '9783161484100');
  });

  it('R-BOOKS-04: should handle ISBN with spaces and hyphens', () => {
    assert.strictEqual(generateCanonicalIsbn('978 - 3 - 16 - 148410 - 0'), '9783161484100');
  });
});
