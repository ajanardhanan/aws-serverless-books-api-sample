// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import {
  ConditionalCheckFailedException,
  DynamoDBClient,
  DynamoDBClientConfig,
  PutItemCommand,
  UpdateItemCommand
} from '@aws-sdk/client-dynamodb';
import * as AWSXRay from 'aws-xray-sdk-core';
import { QuarantineEvents } from './events';

const ddbOptions: DynamoDBClientConfig = {};

// https://github.com/awslabs/aws-sam-cli/issues/217
if (process.env.AWS_SAM_LOCAL) {
  ddbOptions.endpoint = 'http://dynamodb:8000';
}

const ddb = process.env.AWS_SAM_LOCAL
  ? new DynamoDBClient(ddbOptions)
  : AWSXRay.captureAWSv3Client(new DynamoDBClient(ddbOptions));

interface QuarantineRequestDetail {
  eventId: string;
  bookId: string;
  loanId: string;
  reason: string;
  disputedBy: string;
  occurredAt: string;
}

/**
 * EventBridge-triggered consumer of BookQuarantineRequested (source loans.api).
 *
 * Idempotent under at-least-once delivery:
 *   1. Dedup FIRST — conditional PutItem on eventId into the audit table. A duplicate
 *      eventId short-circuits to a no-op (no status change, no downstream emit), which
 *      also serves as the durable audit trail.
 *   2. Set the book to QUARANTINED (tolerating a missing book — a data condition, not a
 *      transient error, so it is logged rather than retried).
 *   3. Emit BookQuarantined for downstream fan-out.
 *
 * Transient errors (non-conditional) are rethrown so EventBridge retries; on replay the
 * dedup write skips, keeping the audit and downstream emit exactly-once in effect.
 */
async function handler(
  event: { detail: QuarantineRequestDetail },
  deps?: { events?: QuarantineEvents }
): Promise<void> {
  const d = event.detail;
  const booksTable = process.env.BOOKS_TABLE || 'books';
  const auditTable = process.env.AUDIT_TABLE || 'quarantine-audit';
  const quarantinedAt = new Date().toISOString();

  // 1. Dedup + audit.
  try {
    await ddb.send(new PutItemCommand({
      TableName: auditTable,
      Item: {
        eventId: { S: d.eventId },
        bookId: { S: d.bookId },
        loanId: { S: d.loanId },
        reason: { S: d.reason },
        disputedBy: { S: d.disputedBy },
        quarantinedAt: { S: quarantinedAt }
      },
      ConditionExpression: 'attribute_not_exists(eventId)'
    }));
  } catch (e) {
    if (e instanceof ConditionalCheckFailedException) {
      console.log('Duplicate quarantine event, skipping:', d.eventId);
      return; // already processed — no-op
    }
    throw e; // transient — let EventBridge retry
  }

  // 2. Quarantine the book (idempotent set). Tolerate a missing book.
  try {
    await ddb.send(new UpdateItemCommand({
      TableName: booksTable,
      Key: { isbn: { S: d.bookId } },
      UpdateExpression: 'SET #s = :q ADD #v :one',
      ConditionExpression: 'attribute_exists(isbn)',
      ExpressionAttributeNames: { '#s': 'status', '#v': 'version' },
      ExpressionAttributeValues: { ':q': { S: 'QUARANTINED' }, ':one': { N: '1' } }
    }));
  } catch (e) {
    if (e instanceof ConditionalCheckFailedException) {
      // Quarantine requested for a book that doesn't exist. Data condition, not retried.
      console.error('Quarantine requested for missing book:', d.bookId);
    } else {
      throw e; // transient — retry (audit row dedups the replay)
    }
  }

  // 3. Downstream fan-out.
  const events = deps?.events ?? new QuarantineEvents(process.env.EVENT_BUS_NAME || 'default');
  await events.emitQuarantined({
    eventId: d.eventId,
    bookId: d.bookId,
    reason: d.reason,
    quarantinedAt
  });
}

export { handler };
