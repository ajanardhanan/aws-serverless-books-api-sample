// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import * as chai from 'chai';
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBClient, GetItemCommand } from '@aws-sdk/client-dynamodb';

const expect = chai.expect;

import { handler } from '../index';

function event(id: string | undefined) {
  return { pathParameters: id === undefined ? {} : { id } };
}

describe('get-one book handler', () => {
  const ddbMock = mockClient(DynamoDBClient);

  beforeEach(() => ddbMock.reset());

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
      version: 3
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
      version: 0
    });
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
