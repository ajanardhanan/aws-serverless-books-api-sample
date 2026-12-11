// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import { APIGatewayProxyResult } from 'aws-lambda';
import { DynamoDBClient, DynamoDBClientConfig, GetItemCommand } from '@aws-sdk/client-dynamodb';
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
 * Maps a stored book item to the availability DTO, applying read-time defaults
 * for books created before the availability feature (no status/version stored):
 *   status -> AVAILABLE, version -> 0.
 * The contract 'id' is the book's isbn (table PK).
 */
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
 * GET /books/{id}  ->  200 { id, title, author, status, version } | 404
 */
async function handler(event: any): Promise<APIGatewayProxyResult> {
  const id: string | undefined = event?.pathParameters?.id;
  if (!id) {
    return json(400, { message: 'id path parameter is required' });
  }

  try {
    const { Item } = await client.send(new GetItemCommand({
      TableName: process.env.TABLE || 'books',
      Key: { isbn: { S: id } }
    }));

    if (!Item) {
      return json(404, { message: 'Book not found' });
    }

    return json(200, toDto(Item));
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
