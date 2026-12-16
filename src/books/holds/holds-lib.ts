// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import {
  DeleteItemCommand,
  DynamoDBClient,
  QueryCommand,
  UpdateItemCommand
} from '@aws-sdk/client-dynamodb';

/**
 * Shared waitlist/hold logic for books-api. The waitlist lives in HoldsTable
 * (PK bookId, SK createdAt) ordered FIFO by sort key. The book item carries the
 * active pickup reservation (status=HOLD_PENDING_PICKUP, heldFor, holdExpiresAt).
 *
 * `assignOrRelease` is the single "advance the hold state" step used both on a
 * return (release) and when an expired hold is observed (lazy expiry): pop the
 * head of the queue and either reserve that user for 24h or make the book
 * AVAILABLE if the queue is empty.
 */

export interface Hold {
  userId: string;
  createdAt: string;
}

export function holdTtlHours(): number {
  return parseInt(process.env.HOLD_TTL_HOURS || '24', 10);
}

/** FIFO list of waiting users for a book. */
export async function listHolds(
  ddb: DynamoDBClient,
  holdsTable: string,
  bookId: string
): Promise<Hold[]> {
  const { Items } = await ddb.send(new QueryCommand({
    TableName: holdsTable,
    KeyConditionExpression: 'bookId = :b',
    ExpressionAttributeValues: { ':b': { S: bookId } },
    ScanIndexForward: true // ascending createdAt → FIFO
  }));
  return (Items ?? []).map(i => ({ userId: i['userId'].S as string, createdAt: i['createdAt'].S as string }));
}

/** 1-based position of userId in the FIFO queue, or 0 if absent. */
export function positionOf(holds: Hold[], userId: string): number {
  const idx = holds.findIndex(h => h.userId === userId);
  return idx < 0 ? 0 : idx + 1;
}

/** Remove the head hold (if any) and return its userId. */
export async function popHeadHold(
  ddb: DynamoDBClient,
  holdsTable: string,
  bookId: string
): Promise<string | null> {
  const holds = await listHolds(ddb, holdsTable, bookId);
  if (holds.length === 0) return null;
  const head = holds[0];
  await ddb.send(new DeleteItemCommand({
    TableName: holdsTable,
    Key: { bookId: { S: bookId }, createdAt: { S: head.createdAt } },
    // Conditional: only delete if still present (loser of a race no-ops).
    ConditionExpression: 'attribute_exists(bookId)'
  }));
  return head.userId;
}

export interface AssignResult {
  status: 'HOLD_PENDING_PICKUP' | 'AVAILABLE';
  heldFor?: string;
  holdExpiresAt?: string;
}

/**
 * Advance a book to its next correct state: reserve the next waitlisted user
 * (HOLD_PENDING_PICKUP for ttl hours) or make it AVAILABLE if the queue is empty.
 * Used by release (on return) and by lazy expiry.
 */
export async function assignOrRelease(
  ddb: DynamoDBClient,
  booksTable: string,
  holdsTable: string,
  bookId: string,
  now: Date = new Date()
): Promise<AssignResult> {
  const nextUser = await popHeadHold(ddb, holdsTable, bookId);

  if (nextUser) {
    const holdExpiresAt = new Date(now.getTime() + holdTtlHours() * 3600 * 1000).toISOString();
    await ddb.send(new UpdateItemCommand({
      TableName: booksTable,
      Key: { isbn: { S: bookId } },
      UpdateExpression: 'SET #s = :hold, heldFor = :u, holdExpiresAt = :exp ADD #v :one',
      ConditionExpression: 'attribute_exists(isbn)',
      ExpressionAttributeNames: { '#s': 'status', '#v': 'version' },
      ExpressionAttributeValues: {
        ':hold': { S: 'HOLD_PENDING_PICKUP' },
        ':u': { S: nextUser },
        ':exp': { S: holdExpiresAt },
        ':one': { N: '1' }
      }
    }));
    return { status: 'HOLD_PENDING_PICKUP', heldFor: nextUser, holdExpiresAt };
  }

  await ddb.send(new UpdateItemCommand({
    TableName: booksTable,
    Key: { isbn: { S: bookId } },
    UpdateExpression: 'SET #s = :avail REMOVE heldFor, holdExpiresAt ADD #v :one',
    ConditionExpression: 'attribute_exists(isbn)',
    ExpressionAttributeNames: { '#s': 'status', '#v': 'version' },
    ExpressionAttributeValues: {
      ':avail': { S: 'AVAILABLE' },
      ':one': { N: '1' }
    }
  }));
  return { status: 'AVAILABLE' };
}

/** True when the book is a HOLD_PENDING_PICKUP whose pickup window has lapsed. */
export function isExpired(item: Record<string, any>, now: Date = new Date()): boolean {
  if (item?.['status']?.S !== 'HOLD_PENDING_PICKUP') return false;
  const exp = item?.['holdExpiresAt']?.S;
  if (!exp) return false;
  return new Date(exp).getTime() < now.getTime();
}

/**
 * If the item is an expired hold, advance it (assignOrRelease) and return the
 * refreshed book item; otherwise return the item unchanged. Makes any read/claim
 * path self-correcting without a background sweep.
 */
export async function maybeLazyExpire(
  ddb: DynamoDBClient,
  booksTable: string,
  holdsTable: string,
  bookId: string,
  item: Record<string, any>,
  now: Date = new Date(),
  reread?: () => Promise<Record<string, any> | undefined>
): Promise<Record<string, any>> {
  if (!isExpired(item, now)) return item;
  await assignOrRelease(ddb, booksTable, holdsTable, bookId, now);
  if (reread) {
    const fresh = await reread();
    if (fresh) return fresh;
  }
  return item;
}
