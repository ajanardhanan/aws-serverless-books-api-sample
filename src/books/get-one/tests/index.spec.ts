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

import { handler } from '../index';

function event(id: string | undefined) {
  return { pathParameters: id === undefined ? {} : { id } };
}

describe('get-one book handler', () => {
  const ddbMock = mockClient(DynamoDBClient);

  beforeEach(() => {
    ddbMock.reset();
    // Default: no holds (holdsCount 0). Individual tests override.
    ddbMock.on(QueryCommand).resolves({ Items: [] });
  });

  it('returns 200 with the availability DTO for an existing book', async () => {
    ddbMock.on(GetItemCommand).resolves({
      Item: {
        isbn: { S: '9780262033848' },
        title: { S: 'Intro to Algorithms' },
        author: { S: 'CLRS' },
        status: { S: 'CHECKED_OUT' },
        version: { N: '3' }
      }
    });

    const response = await handler(event('9780262033848'));

    expect(response.statusCode).to.equal(200);
    expect(JSON.parse(response.body)).to.deep.equal({
      id: '9780262033848',
      title: 'Intro to Algorithms',
      author: 'CLRS',
      status: 'CHECKED_OUT',
      version: 3,
      holdsCount: 0
    });
    const call = ddbMock.commandCalls(GetItemCommand)[0];
    expect(call.args[0].input.Key).to.deep.equal({ isbn: { S: '9780262033848' } });
  });

  it('applies read-time defaults for a legacy book missing status/version', async () => {
    ddbMock.on(GetItemCommand).resolves({
      Item: {
        isbn: { S: '9780131103627' },
        title: { S: 'The C Programming Language' },
        author: { S: 'K&R' }
      }
    });

    const response = await handler(event('9780131103627'));

    expect(response.statusCode).to.equal(200);
    expect(JSON.parse(response.body)).to.deep.equal({
      id: '9780131103627',
      title: 'The C Programming Language',
      author: 'K&R',
      status: 'AVAILABLE',
      version: 0,
      holdsCount: 0
    });
  });

  it('exposes heldFor/holdExpiresAt and holdsCount for a HOLD_PENDING_PICKUP book', async () => {
    const future = new Date(Date.now() + 3600 * 1000).toISOString();
    ddbMock.on(GetItemCommand).resolves({
      Item: {
        isbn: { S: 'b1' }, title: { S: 't' }, author: { S: 'a' },
        status: { S: 'HOLD_PENDING_PICKUP' }, version: { N: '2' },
        heldFor: { S: 'user-next' }, holdExpiresAt: { S: future }
      }
    });
    ddbMock.on(QueryCommand).resolves({ Items: [
      { bookId: { S: 'b1' }, createdAt: { S: 't0' }, userId: { S: 'user-after' } }
    ] });

    const response = await handler(event('b1'));

    expect(response.statusCode).to.equal(200);
    const body = JSON.parse(response.body);
    expect(body.status).to.equal('HOLD_PENDING_PICKUP');
    expect(body.heldFor).to.equal('user-next');
    expect(body.holdExpiresAt).to.equal(future);
    expect(body.holdsCount).to.equal(1);
    // not expired → no advance
    expect(ddbMock.commandCalls(UpdateItemCommand)).to.have.length(0);
  });

  it('lazily advances an expired hold on read', async () => {
    const past = new Date(Date.now() - 3600 * 1000).toISOString();
    // First GET returns the expired hold; re-read after advance returns AVAILABLE.
    ddbMock.on(GetItemCommand)
      .resolvesOnce({
        Item: {
          isbn: { S: 'b1' }, title: { S: 't' }, author: { S: 'a' },
          status: { S: 'HOLD_PENDING_PICKUP' }, version: { N: '2' },
          heldFor: { S: 'expired-user' }, holdExpiresAt: { S: past }
        }
      })
      .resolves({
        Item: { isbn: { S: 'b1' }, title: { S: 't' }, author: { S: 'a' }, status: { S: 'AVAILABLE' }, version: { N: '3' } }
      });
    ddbMock.on(QueryCommand).resolves({ Items: [] }); // queue empty → advance to AVAILABLE
    ddbMock.on(DeleteItemCommand).resolves({});
    ddbMock.on(UpdateItemCommand).resolves({});

    const response = await handler(event('b1'));

    expect(response.statusCode).to.equal(200);
    const body = JSON.parse(response.body);
    expect(body.status).to.equal('AVAILABLE'); // advanced
    // the advance issued an UpdateItem
    expect(ddbMock.commandCalls(UpdateItemCommand).length).to.be.greaterThan(0);
  });

  it('returns 404 when the book does not exist', async () => {
    ddbMock.on(GetItemCommand).resolves({});
    const response = await handler(event('missing'));
    expect(response.statusCode).to.equal(404);
  });

  it('returns 400 when id path parameter is missing', async () => {
    const response = await handler(event(undefined));
    expect(response.statusCode).to.equal(400);
    expect(ddbMock.commandCalls(GetItemCommand)).to.have.length(0);
  });

  it('returns 500 when the read fails', async () => {
    ddbMock.on(GetItemCommand).rejects(new Error('ddb down'));
    const response = await handler(event('9780262033848'));
    expect(response.statusCode).to.equal(500);
  });
});
