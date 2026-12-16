// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import * as chai from 'chai';
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBClient, GetItemCommand, PutItemCommand, QueryCommand } from '@aws-sdk/client-dynamodb';

const expect = chai.expect;

import { handler } from '../join';

function event(id: string | undefined, sub: string | null = 'user-123') {
  return {
    pathParameters: id === undefined ? {} : { id },
    requestContext: sub ? { authorizer: { claims: { sub } } } : {}
  };
}

const book = (status: string) => ({ isbn: { S: 'b1' }, status: { S: status } });

describe('join-hold handler', () => {
  const ddb = mockClient(DynamoDBClient);
  beforeEach(() => ddb.reset());

  it('joins the waitlist when the book is CHECKED_OUT (201 with position)', async () => {
    ddb.on(GetItemCommand).resolves({ Item: book('CHECKED_OUT') });
    ddb.on(QueryCommand).resolves({ Items: [
      { bookId: { S: 'b1' }, createdAt: { S: 't0#x' }, userId: { S: 'other' } }
    ] });
    ddb.on(PutItemCommand).resolves({});

    const response = await handler(event('b1', 'user-123'));

    expect(response.statusCode).to.equal(201);
    const body = JSON.parse(response.body);
    expect(body).to.include({ bookId: 'b1', userId: 'user-123' });
    expect(body.position).to.equal(2); // one ahead already
    expect(ddb.commandCalls(PutItemCommand)).to.have.length(1);
  });

  it('is idempotent when the user is already waiting', async () => {
    ddb.on(GetItemCommand).resolves({ Item: book('CHECKED_OUT') });
    ddb.on(QueryCommand).resolves({ Items: [
      { bookId: { S: 'b1' }, createdAt: { S: 't0#x' }, userId: { S: 'user-123' } }
    ] });

    const response = await handler(event('b1', 'user-123'));

    expect(response.statusCode).to.equal(201);
    expect(JSON.parse(response.body).position).to.equal(1);
    expect(ddb.commandCalls(PutItemCommand)).to.have.length(0); // no duplicate
  });

  it('returns 409 when the book is AVAILABLE (just borrow it)', async () => {
    ddb.on(GetItemCommand).resolves({ Item: book('AVAILABLE') });
    const response = await handler(event('b1'));
    expect(response.statusCode).to.equal(409);
    expect(ddb.commandCalls(PutItemCommand)).to.have.length(0);
  });

  it('returns 409 when the book is QUARANTINED', async () => {
    ddb.on(GetItemCommand).resolves({ Item: book('QUARANTINED') });
    const response = await handler(event('b1'));
    expect(response.statusCode).to.equal(409);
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
