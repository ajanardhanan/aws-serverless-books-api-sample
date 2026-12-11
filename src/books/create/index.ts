// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import { APIGatewayProxyResult } from 'aws-lambda';
import {
  ConditionalCheckFailedException,
  DynamoDBClient,
  DynamoDBClientConfig,
  PutItemCommand
} from '@aws-sdk/client-dynamodb';
import * as AWSXRay from 'aws-xray-sdk-core';
import { normalizeIsbn } from './isbn';

const ddbOptions: DynamoDBClientConfig = {};

// https://github.com/awslabs/aws-sam-cli/issues/217
if (process.env.AWS_SAM_LOCAL) {
  ddbOptions.endpoint = 'http://dynamodb:8000';
}

const client = process.env.AWS_SAM_LOCAL
  ? new DynamoDBClient(ddbOptions)
  : AWSXRay.captureAWSv3Client(new DynamoDBClient(ddbOptions));

function jsonError(statusCode: number, message: string): APIGatewayProxyResult {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message })
  };
}

const badRequest = (message: string): APIGatewayProxyResult => jsonError(400, message);
const conflict = (message: string): APIGatewayProxyResult => jsonError(409, message);

async function handler(event: any): Promise<APIGatewayProxyResult> {
  let book: any;
  try {
    book = JSON.parse(event.body);
  } catch {
    return badRequest('Request body is not valid JSON');
  }

  const isbn = normalizeIsbn(book?.isbn);
  if (isbn === null) {
    return badRequest('A valid ISBN-10 or ISBN-13 "isbn" field is required');
  }

  const { title, year, author, publisher, rating, pages } = book;

  try {
    const params = {
      TableName: process.env.TABLE || 'books',
      Item: {
        isbn: { S: isbn },
        title: { S: title },
        year: { N: year.toString() },
        author: { S: author },
        publisher: { S: publisher },
        rating: { N: rating.toString() },
        pages: { N: pages.toString() },
        status: { S: 'AVAILABLE' },
        version: { N: '0' }
      },
      ConditionExpression: 'attribute_not_exists(isbn)'
    };
    await client.send(new PutItemCommand(params));

    return {
      statusCode: 201,
      headers: { 'Content-Type': 'application/json' },
      body: ''
    };
  } catch (e) {
    if (e instanceof ConditionalCheckFailedException) {
      return conflict('A book with this ISBN already exists');
    }
    return {
      statusCode: 500,
      headers: {},
      body: ''
    };
  }
}

export { handler };
