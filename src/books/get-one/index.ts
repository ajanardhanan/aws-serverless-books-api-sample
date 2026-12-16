// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import { APIGatewayProxyResult } from 'aws-lambda';
import {
  DeleteItemCommand,
  DynamoDBClient,
  DynamoDBClientConfig,
  GetItemCommand,
  QueryCommand,
  UpdateItemCommand
} from '@aws-sdk/client-dynamodb';
import * as AWSXRay from 'aws-xray-sdk-core';

const ddbOptions: DynamoDBClientConfig = {};

// https://github.com/awslabs/aws-sam-cli/issues/217
if (process.env.AWS_SAM_LOCAL) {
  ddbOptions.endpoint = 'http://dynamodb:8000';
}

const client = process.env.AWS_SAM_LOCAL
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
 * Maps a stored book item to the availability DTO. Read-time defaults for legacy
 * rows: status -> AVAILABLE, version -> 0. For a HOLD_PENDING_PICKUP book the
 * pickup reservation fields (heldFor, holdExpiresAt) are included. The contract
 * 'id' is the book's isbn (table PK).
 */
function toDto(item: Record<string, any>, holdsCount: number) {
  const status = item['status']?.S ?? 'AVAILABLE';
  const dto: Record<string, unknown> = {
    id: item['isbn'].S,
    title: item['title']?.S,
    author: item['author']?.S,
    status,
    version: item['version']?.N ? parseInt(item['version'].N, 10) : 0,
    holdsCount
  };
  if (status === 'HOLD_PENDING_PICKUP') {
    dto.heldFor = item['heldFor']?.S;
    dto.holdExpiresAt = item['holdExpiresAt']?.S;
  }
  return dto;
}

const holdTtlHours = () => parseInt(process.env.HOLD_TTL_HOURS || '24', 10);

/** FIFO userIds waiting for the book. */
async function listHoldUsers(holdsTable: string, bookId: string): Promise<{ userId: string; createdAt: string }[]> {
  const { Items } = await client.send(new QueryCommand({
    TableName: holdsTable,
    KeyConditionExpression: 'bookId = :b',
    ExpressionAttributeValues: { ':b': { S: bookId } },
    ScanIndexForward: true
  }));
  return (Items ?? []).map(i => ({ userId: i['userId'].S as string, createdAt: i['createdAt'].S as string }));
}

/** Advance an expired HOLD_PENDING_PICKUP: reserve next waiter or make AVAILABLE. */
async function advanceHold(booksTable: string, holdsTable: string, bookId: string): Promise<void> {
  const holds = await listHoldUsers(holdsTable, bookId);
  if (holds.length > 0) {
    const head = holds[0];
    await client.send(new DeleteItemCommand({
      TableName: holdsTable,
      Key: { bookId: { S: bookId }, createdAt: { S: head.createdAt } },
      ConditionExpression: 'attribute_exists(bookId)'
    }));
    const holdExpiresAt = new Date(Date.now() + holdTtlHours() * 3600 * 1000).toISOString();
    await client.send(new UpdateItemCommand({
      TableName: booksTable,
      Key: { isbn: { S: bookId } },
      UpdateExpression: 'SET #s = :hold, heldFor = :u, holdExpiresAt = :exp ADD #v :one',
      ConditionExpression: 'attribute_exists(isbn)',
      ExpressionAttributeNames: { '#s': 'status', '#v': 'version' },
      ExpressionAttributeValues: {
        ':hold': { S: 'HOLD_PENDING_PICKUP' }, ':u': { S: head.userId },
        ':exp': { S: holdExpiresAt }, ':one': { N: '1' }
      }
    }));
  } else {
    await client.send(new UpdateItemCommand({
      TableName: booksTable,
      Key: { isbn: { S: bookId } },
      UpdateExpression: 'SET #s = :avail REMOVE heldFor, holdExpiresAt ADD #v :one',
      ConditionExpression: 'attribute_exists(isbn)',
      ExpressionAttributeNames: { '#s': 'status', '#v': 'version' },
      ExpressionAttributeValues: { ':avail': { S: 'AVAILABLE' }, ':one': { N: '1' } }
    }));
  }
}

function isExpired(item: Record<string, any>): boolean {
  if (item?.['status']?.S !== 'HOLD_PENDING_PICKUP') return false;
  const exp = item?.['holdExpiresAt']?.S;
  return !!exp && new Date(exp).getTime() < Date.now();
}

/**
 * GET /books/{id}  ->  200 { id, title, author, status, version, holdsCount
 *                             [, heldFor, holdExpiresAt] } | 404
 *
 * Applies lazy expiry: if the book is a HOLD_PENDING_PICKUP whose window has
 * lapsed, the hold is advanced (next in line / AVAILABLE) before responding.
 */
async function handler(event: any): Promise<APIGatewayProxyResult> {
  const id: string | undefined = event?.pathParameters?.id;
  if (!id) {
    return json(400, { message: 'id path parameter is required' });
  }

  const booksTable = process.env.TABLE || 'books';
  const holdsTable = process.env.HOLDS_TABLE || 'holds';

  try {
    const read = async () => (await client.send(new GetItemCommand({
      TableName: booksTable, Key: { isbn: { S: id } }
    }))).Item;

    let item = await read();
    if (!item) {
      return json(404, { message: 'Book not found' });
    }

    if (isExpired(item)) {
      await advanceHold(booksTable, holdsTable, id);
      item = (await read()) ?? item;
    }

    const holds = await listHoldUsers(holdsTable, id);
    return json(200, toDto(item, holds.length));
  } catch (e) {
    console.error('Failed to get book', e);
    return {
      statusCode: 500,
      headers: {},
      body: ''
    };
  }
}

export { handler };
