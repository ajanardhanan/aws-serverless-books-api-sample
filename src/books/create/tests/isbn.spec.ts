// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import * as chai from 'chai';
import { normalizeIsbn } from '../isbn';

const expect = chai.expect;

describe('normalizeIsbn', () => {
  describe('valid inputs', () => {
    it('accepts a valid ISBN-13', () => {
      expect(normalizeIsbn('9780262033848')).to.equal('9780262033848');
    });

    it('accepts a valid ISBN-10 with a digit check char', () => {
      expect(normalizeIsbn('0306406152')).to.equal('0306406152');
    });

    it('accepts a valid ISBN-10 with an X check char', () => {
      expect(normalizeIsbn('097522980X')).to.equal('097522980X');
    });

    it('normalizes a lowercase x check char to uppercase', () => {
      expect(normalizeIsbn('097522980x')).to.equal('097522980X');
    });

    it('strips hyphens and returns the canonical form (ISBN-13)', () => {
      expect(normalizeIsbn('978-0-262-03384-8')).to.equal('9780262033848');
    });

    it('strips spaces and returns the canonical form (ISBN-13)', () => {
      expect(normalizeIsbn('978 0 262 03384 8')).to.equal('9780262033848');
    });

    it('strips hyphens from an ISBN-10', () => {
      expect(normalizeIsbn('0-306-40615-2')).to.equal('0306406152');
    });
  });

  describe('invalid inputs', () => {
    it('rejects a non-string (number)', () => {
      expect(normalizeIsbn(9780262033848 as unknown)).to.equal(null);
    });

    it('rejects null', () => {
      expect(normalizeIsbn(null)).to.equal(null);
    });

    it('rejects undefined', () => {
      expect(normalizeIsbn(undefined)).to.equal(null);
    });

    it('rejects an object', () => {
      expect(normalizeIsbn({ isbn: '9780262033848' } as unknown)).to.equal(null);
    });

    it('rejects an empty string', () => {
      expect(normalizeIsbn('')).to.equal(null);
    });

    it('rejects a whitespace-only string', () => {
      expect(normalizeIsbn('   ')).to.equal(null);
    });

    it('rejects a hyphens-only string', () => {
      expect(normalizeIsbn('---')).to.equal(null);
    });

    it('rejects a short numeric string like "1"', () => {
      expect(normalizeIsbn('1')).to.equal(null);
    });

    it('rejects an ISBN-13 with a bad check digit', () => {
      expect(normalizeIsbn('9780262033849')).to.equal(null);
    });

    it('rejects an ISBN-10 with a bad check digit', () => {
      expect(normalizeIsbn('0306406153')).to.equal(null);
    });

    it('rejects a 10-char string with illegal characters', () => {
      expect(normalizeIsbn('03064061AB')).to.equal(null);
    });

    it('rejects an X in a non-final ISBN-10 position', () => {
      expect(normalizeIsbn('030X406152')).to.equal(null);
    });

    it('rejects a 12-digit string (wrong length)', () => {
      expect(normalizeIsbn('978026203384')).to.equal(null);
    });

    it('rejects a 14-digit string (wrong length)', () => {
      expect(normalizeIsbn('97802620338480')).to.equal(null);
    });
  });
});
