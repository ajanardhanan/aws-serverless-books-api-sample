// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import { APIGatewayProxyResult } from 'aws-lambda';
import { DynamoDBClient, DynamoDBClientConfig, GetItemCommand } from '@aws-sdk/client-dynamodb';
import * as AWSXRay from 'aws-xray-sdk-core';
import { assignOrRelease } from './holds-lib';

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
 * POST /books/{id}/release
 *
 * The return hook (called by loans-api after an OK return). Atomically reconciles
 * the book to its next state: reserve the next waitlisted user
 * (HOLD_PENDING_PICKUP for HOLD_TTL_HOURS) or make it AVAILABLE if no one is waiting.
 */
async function handler(event: any): Promise<APIGatewayProxyResult> {
  const callerSub: string | undefined = event?.requestContext?.authorizer?.claims?.sub;
  if (!callerSub) {
    return json(401, { message: 'Unauthorized: missing caller identity' });
  }
  const bookId: string | undefined = event?.pathParameters?.id;
  if (!bookId) {
    return json(400, { message: 'id path parameter is required' });
  }

  const booksTable = process.env.TABLE || 'books';
  const holdsTable = process.env.HOLDS_TABLE || 'holds';

  try {
    const { Item } = await ddb.send(new GetItemCommand({
      TableName: booksTable, Key: { isbn: { S: bookId } }
    }));
    if (!Item) {
      return json(404, { message: 'Book not found' });
    }

    const result = await assignOrRelease(ddb, booksTable, holdsTable, bookId);
    return json(200, { id: bookId, ...result });
  } catch (e) {
    console.error('Failed to release book', e);
    return { statusCode: 500, headers: {}, body: '' };
  }
}

export { handler };
