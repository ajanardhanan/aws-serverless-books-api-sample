// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import { APIGatewayProxyResult } from 'aws-lambda';
import {
  DynamoDBClient,
  DynamoDBClientConfig,
  GetItemCommand,
  PutItemCommand
} from '@aws-sdk/client-dynamodb';
import * as AWSXRay from 'aws-xray-sdk-core';
import { v4 as uuidv4 } from 'uuid';
import { listHolds, maybeLazyExpire, positionOf } from './holds-lib';

const ddbOptions: DynamoDBClientConfig = {};

// https://github.com/awslabs/aws-sam-cli/issues/217
if (process.env.AWS_SAM_LOCAL) {
  ddbOptions.endpoint = 'http://dynamodb:8000';
}

const ddb = process.env.AWS_SAM_LOCAL
  ? new DynamoDBClient(ddbOptions)
  : AWSXRay.captureAWSv3Client(new DynamoDBClient(ddbOptions));

function json(statusCode: number, body: unknown): APIGatewayProxyResult {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  };
}

/**
 * POST /books/{id}/holds
 *
 * Join the waitlist for a CHECKED_OUT book. Idempotent: a user already on the
 * list gets their existing position back. Only CHECKED_OUT books are joinable
 * (AVAILABLE → just borrow; HOLD_PENDING_PICKUP / QUARANTINED → not joinable).
 */
async function handler(event: any): Promise<APIGatewayProxyResult> {
  const userId: string | undefined = event?.requestContext?.authorizer?.claims?.sub;
  if (!userId) {
    return json(401, { message: 'Unauthorized: missing caller identity' });
  }
  const bookId: string | undefined = event?.pathParameters?.id;
  if (!bookId) {
    return json(400, { message: 'id path parameter is required' });
  }

  const booksTable = process.env.TABLE || 'books';
  const holdsTable = process.env.HOLDS_TABLE || 'holds';

  const read = async () => (await ddb.send(new GetItemCommand({
    TableName: booksTable, Key: { isbn: { S: bookId } }
  }))).Item;

  let item = await read();
  if (!item) {
    return json(404, { message: 'Book not found' });
  }

  // An expired pending-pickup may advance before we evaluate joinability.
  item = await maybeLazyExpire(ddb, booksTable, holdsTable, bookId, item, new Date(), read);

  const status = item['status']?.S ?? 'AVAILABLE';
  if (status !== 'CHECKED_OUT') {
    return json(409, {
      message: `Book is ${status}; the waitlist is only open while a book is CHECKED_OUT`
    });
  }

  try {
    const holds = await listHolds(ddb, holdsTable, bookId);
    const existing = positionOf(holds, userId);
    if (existing > 0) {
      // Idempotent: already waiting.
      return json(201, { bookId, userId, position: existing });
    }

    const createdAt = `${new Date().toISOString()}#${uuidv4()}`;
    await ddb.send(new PutItemCommand({
      TableName: holdsTable,
      Item: { bookId: { S: bookId }, createdAt: { S: createdAt }, userId: { S: userId } }
    }));

    return json(201, { bookId, userId, position: holds.length + 1 });
  } catch (e) {
    console.error('Failed to join waitlist', e);
    return { statusCode: 500, headers: {}, body: '' };
  }
}

export { handler };
