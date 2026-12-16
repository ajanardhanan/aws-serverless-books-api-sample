// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import * as chai from 'chai';
import { mockClient } from 'aws-sdk-client-mock';
import {
  DeleteItemCommand,
  DynamoDBClient,
  GetItemCommand,
  QueryCommand,
  UpdateItemCommand
} from '@aws-sdk/client-dynamodb';

const expect = chai.expect;

import { handler } from '../release';

function event(id: string | undefined, sub: string | null = 'user-123') {
  return {
    pathParameters: id === undefined ? {} : { id },
    requestContext: sub ? { authorizer: { claims: { sub } } } : {}
  };
}

describe('release handler', () => {
  const ddb = mockClient(DynamoDBClient);
  beforeEach(() => ddb.reset());

  it('reserves the next in line as HOLD_PENDING_PICKUP when holds exist', async () => {
    ddb.on(GetItemCommand).resolves({ Item: { isbn: { S: 'b1' }, status: { S: 'CHECKED_OUT' } } });
    ddb.on(QueryCommand).resolves({ Items: [
      { bookId: { S: 'b1' }, createdAt: { S: 't0#x' }, userId: { S: 'next-user' } }
    ] });
    ddb.on(DeleteItemCommand).resolves({});
    ddb.on(UpdateItemCommand).resolves({});

    const response = await handler(event('b1'));

    expect(response.statusCode).to.equal(200);
    const body = JSON.parse(response.body);
    expect(body.status).to.equal('HOLD_PENDING_PICKUP');
    expect(body.heldFor).to.equal('next-user');
    expect(body.holdExpiresAt).to.be.a('string');
  });

  it('makes the book AVAILABLE when no one is waiting', async () => {
    ddb.on(GetItemCommand).resolves({ Item: { isbn: { S: 'b1' }, status: { S: 'CHECKED_OUT' } } });
    ddb.on(QueryCommand).resolves({ Items: [] });
    ddb.on(UpdateItemCommand).resolves({});

    const response = await handler(event('b1'));

    expect(response.statusCode).to.equal(200);
    expect(JSON.parse(response.body).status).to.equal('AVAILABLE');
  });

  it('returns 404 when the book does not exist', async () => {
    ddb.on(GetItemCommand).resolves({});
    const response = await handler(event('missing'));
    expect(response.statusCode).to.equal(404);
  });

  it('returns 401 when the caller identity is missing', async () => {
    const response = await handler(event('b1', null));
    expect(response.statusCode).to.equal(401);
  });
});
