// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import { APIGatewayProxyResult } from 'aws-lambda';
import {
  ConditionalCheckFailedException,
  DynamoDBClient,
  DynamoDBClientConfig,
  GetItemCommand,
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

const VALID = new Set(['AVAILABLE', 'CHECKED_OUT', 'QUARANTINED']);

function json(statusCode: number, body: unknown): APIGatewayProxyResult {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  };
}

function toDto(item: Record<string, any>) {
  return {
    id: item['isbn'].S,
    title: item['title']?.S,
    author: item['author']?.S,
    status: item['status']?.S ?? 'AVAILABLE',
    version: item['version']?.N ? parseInt(item['version'].N, 10) : 0
  };
}

/**
 * PATCH /books/{id}/status   body { status, expectedStatus }
 *
 * Atomically changes a book's availability using a single DynamoDB conditional
 * UpdateItem. The condition guarantees that concurrent checkouts cannot both
 * succeed: only the request whose expectedStatus matches the current status wins;
 * the others get 409. This is the sole lock against double-booking.
 *
 * A pre-existing book with no stored status is treated as AVAILABLE, so a first
 * checkout (expectedStatus = AVAILABLE) succeeds against legacy rows.
 */
async function handler(event: any): Promise<APIGatewayProxyResult> {
  const id: string | undefined = event?.pathParameters?.id;
  if (!id) {
    return json(400, { message: 'id path parameter is required' });
  }

  let body: any;
  try {
    body = JSON.parse(event.body);
  } catch {
    return json(400, { message: 'Request body is not valid JSON' });
  }

  const { status, expectedStatus } = body ?? {};
  if (!VALID.has(status) || !VALID.has(expectedStatus)) {
    return json(400, {
      message: '"status" and "expectedStatus" must each be AVAILABLE, CHECKED_OUT or QUARANTINED'
    });
  }

  try {
    const { Attributes } = await client.send(new UpdateItemCommand({
      TableName: process.env.TABLE || 'books',
      Key: { isbn: { S: id } },
      UpdateExpression: 'SET #s = :newStatus ADD #v :one',
      ConditionExpression:
        'attribute_exists(isbn) AND (#s = :expected OR (attribute_not_exists(#s) AND :expected = :available))',
      ExpressionAttributeNames: { '#s': 'status', '#v': 'version' },
      ExpressionAttributeValues: {
        ':newStatus': { S: status },
        ':expected': { S: expectedStatus },
        ':available': { S: 'AVAILABLE' },
        ':one': { N: '1' }
      },
      ReturnValues: 'ALL_NEW'
    }));

    return json(200, toDto(Attributes as Record<string, any>));
  } catch (e) {
    if (e instanceof ConditionalCheckFailedException) {
      // The condition can fail because the item is missing OR the status didn't
      // match. One extra read (only on the failure branch) disambiguates 404 vs 409.
      const { Item } = await client.send(new GetItemCommand({
        TableName: process.env.TABLE || 'books',
        Key: { isbn: { S: id } }
      }));
      return Item
        ? json(409, { message: 'Book status does not match expected status' })
        : json(404, { message: 'Book not found' });
    }
    console.error('Failed to update book status', e);
    return {
      statusCode: 500,
      headers: {},
      body: ''
    };
  }
}

export { handler };
