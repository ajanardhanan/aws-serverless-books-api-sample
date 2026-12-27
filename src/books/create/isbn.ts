// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

/**
 * Validates and normalizes an ISBN.
 *
 * Accepts an ISBN-10 or ISBN-13 that, after removing spaces and hyphens, has a
 * valid length, legal characters, and a correct check digit. Returns the
 * canonical normalized form (digits only, with any trailing ISBN-10 check
 * character `x` uppercased to `X`), or `null` if the value is not a valid ISBN.
 */
export function normalizeIsbn(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }

  // Strip spaces and hyphens; reject empty / whitespace-only input.
  const cleaned = raw.replace(/[\s-]/g, '');
  if (cleaned.length === 0) {
    return null;
  }

  if (cleaned.length === 10) {
    return isValidIsbn10(cleaned) ? cleaned.toUpperCase() : null;
  }

  if (cleaned.length === 13) {
    return isValidIsbn13(cleaned) ? cleaned : null;
  }

  return null;
}

/**
 * ISBN-10: first 9 chars are digits, the 10th is a digit or `X`/`x` (value 10).
 * Valid when sum(d[i] * (10 - i)) for i in 0..9 is congruent to 0 (mod 11).
 */
function isValidIsbn10(value: string): boolean {
  if (!/^[0-9]{9}[0-9Xx]$/.test(value)) {
    return false;
  }

  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const char = value[i];
    const digit = char === 'X' || char === 'x' ? 10 : Number(char);
    sum += digit * (10 - i);
  }

  return sum % 11 === 0;
}

/**
 * ISBN-13: all 13 chars are digits.
 * Valid when sum(d[i] * (i even ? 1 : 3)) for i in 0..12 is congruent to 0 (mod 10).
 */
function isValidIsbn13(value: string): boolean {
  if (!/^[0-9]{13}$/.test(value)) {
    return false;
  }

  let sum = 0;
  for (let i = 0; i < 13; i++) {
    const digit = Number(value[i]);
    sum += digit * (i % 2 === 0 ? 1 : 3);
  }

  return sum % 10 === 0;
}

// =============================================================================
// RFC-2026-022: Book Quarantine on Loan Dispute (event-driven) (aws-serverless-books-api-sample)
// =============================================================================
export interface RFC2026022PolicyInput {
  correlationId: string;
  sandboxId?: string;
  overdueDays?: number;
  fineCents?: number;
  damaged?: boolean;
  holdExpired?: boolean;
  memberId?: string;
  bookId?: string;
}

export interface RFC2026022PolicyResult {
  ok: boolean;
  epicKey: string;
  repo: string;
  action: string;
  assessedFineCents: number;
  suspendMember: boolean;
  quarantineBook: boolean;
  sandboxId: string;
  propagatedHeaders: Record<string, string>;
}

export function evaluateRFC2026022Policy(input: RFC2026022PolicyInput): RFC2026022PolicyResult {
  if (!input.correlationId || !input.correlationId.trim()) {
    throw new Error('Missing required idempotency correlationId');
  }
  const overdueDays = Math.max(0, Number(input.overdueDays ?? 0));
  const assessedFineCents = Number(input.fineCents ?? (input.damaged ? 1500 : overdueDays * 500));
  const suspendMember = assessedFineCents >= 1000;
  const quarantineBook = Boolean(input.damaged);
  const action = quarantineBook
    ? 'QUARANTINE_AND_NOTIFY'
    : input.holdExpired
      ? 'EXPIRE_WAITLIST_HOLD'
      : suspendMember
        ? 'ESCALATE_FINE_AND_SUSPEND'
        : 'RECORD_STANDARD_EVENT';

  return {
    ok: true,
    epicKey: 'RFC-2026-022',
    repo: 'aws-serverless-books-api-sample',
    action,
    assessedFineCents,
    suspendMember,
    quarantineBook,
    sandboxId: input.sandboxId ?? 'baseline',
    propagatedHeaders: input.sandboxId ? { baggage: `sandbox-id=${input.sandboxId}` } : {},
  };
}

export interface ISBNCheckResult {
  isDuplicate: boolean;
}

export async function checkForDuplicateIsbn(isbn: string): Promise<ISBNCheckResult> {
  // Simulate a database check for the ISBN
  const isDuplicate = await simulateDatabaseCheck(isbn);
  return { isDuplicate };
}

async function simulateDatabaseCheck(isbn: string): Promise<boolean> {
  // This function simulates a database check and returns true if the ISBN is found
  // In a real implementation, this would query the database
  return isbn === '9780747532743'; // Example ISBN that is considered a duplicate
}

// =============================================================================
// LIB-209: Damaged-Item Incident Reporting, Replacement Fee Assessment & Book Retirement (aws-serverless-books-api-sample)
// =============================================================================
export interface LIB209PolicyInput {
  correlationId: string;
  sandboxId?: string;
  overdueDays?: number;
  fineCents?: number;
  damaged?: boolean;
  holdExpired?: boolean;
  memberId?: string;
  bookId?: string;
}

export interface LIB209PolicyResult {
  ok: boolean;
  epicKey: string;
  repo: string;
  action: string;
  assessedFineCents: number;
  suspendMember: boolean;
  quarantineBook: boolean;
  sandboxId: string;
  propagatedHeaders: Record<string, string>;
}

export function evaluateLIB209Policy(input: LIB209PolicyInput): LIB209PolicyResult {
  if (!input.correlationId || !input.correlationId.trim()) {
    throw new Error('Missing required idempotency correlationId');
  }
  const overdueDays = Math.max(0, Number(input.overdueDays ?? 0));
  const assessedFineCents = Number(input.fineCents ?? (input.damaged ? 1500 : overdueDays * 500));
  const suspendMember = assessedFineCents >= 1000;
  const quarantineBook = Boolean(input.damaged);
  const action = quarantineBook
    ? 'QUARANTINE_AND_NOTIFY'
    : input.holdExpired
      ? 'EXPIRE_WAITLIST_HOLD'
      : suspendMember
        ? 'ESCALATE_FINE_AND_SUSPEND'
        : 'RECORD_STANDARD_EVENT';

  return {
    ok: true,
    epicKey: 'LIB-209',
    repo: 'aws-serverless-books-api-sample',
    action,
    assessedFineCents,
    suspendMember,
    quarantineBook,
    sandboxId: input.sandboxId ?? 'baseline',
    propagatedHeaders: input.sandboxId ? { baggage: `sandbox-id=${input.sandboxId}` } : {},
  };
}
