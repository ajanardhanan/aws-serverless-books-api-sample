// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import * as chai from 'chai';
import { mockClient } from 'aws-sdk-client-mock';
import {
  ConditionalCheckFailedException,
  DynamoDBClient,
  GetItemCommand,
  UpdateItemCommand
} from '@aws-sdk/client-dynamodb';

const expect = chai.expect;

import { handler } from '../index';

function event(id: string | undefined, body: unknown) {
  return {
    pathParameters: id === undefined ? {} : { id },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  };
}

function ccfe() {
  return new ConditionalCheckFailedException({ message: 'conditional failed', $metadata: {} });
}

describe('update-status handler', () => {
  const ddbMock = mockClient(DynamoDBClient);

  beforeEach(() => ddbMock.reset());

  it('changes status AVAILABLE -> CHECKED_OUT and returns 200 with new DTO', async () => {
    ddbMock.on(UpdateItemCommand).resolves({
      Attributes: {
        isbn: { S: 'book-1' },
        title: { S: 't' },
        author: { S: 'a' },
        status: { S: 'CHECKED_OUT' },
        version: { N: '1' }
      }
    });

    const response = await handler(event('book-1', { status: 'CHECKED_OUT', expectedStatus: 'AVAILABLE' }));

    expect(response.statusCode).to.equal(200);
    expect(JSON.parse(response.body)).to.deep.equal({
      id: 'book-1', title: 't', author: 'a', status: 'CHECKED_OUT', version: 1
    });

    const call = ddbMock.commandCalls(UpdateItemCommand)[0];
    const input = call.args[0].input;
    expect(input.UpdateExpression).to.contain('ADD #v :one');
    expect(input.ConditionExpression).to.contain('#s = :expected');
    expect(input.ExpressionAttributeValues![':expected']).to.deep.equal({ S: 'AVAILABLE' });
    expect(input.ExpressionAttributeValues![':newStatus']).to.deep.equal({ S: 'CHECKED_OUT' });
  });

  it('returns 409 when the current status does not match expected (book exists)', async () => {
    ddbMock.on(UpdateItemCommand).rejects(ccfe());
    ddbMock.on(GetItemCommand).resolves({ Item: { isbn: { S: 'book-1' }, status: { S: 'CHECKED_OUT' } } });

    const response = await handler(event('book-1', { status: 'CHECKED_OUT', expectedStatus: 'AVAILABLE' }));

    expect(response.statusCode).to.equal(409);
    expect(ddbMock.commandCalls(GetItemCommand)).to.have.length(1);
  });

  it('returns 404 when the book does not exist', async () => {
    ddbMock.on(UpdateItemCommand).rejects(ccfe());
    ddbMock.on(GetItemCommand).resolves({}); // no Item

    const response = await handler(event('missing', { status: 'CHECKED_OUT', expectedStatus: 'AVAILABLE' }));

    expect(response.statusCode).to.equal(404);
  });

  it('returns 400 for an invalid status enum', async () => {
    const response = await handler(event('book-1', { status: 'LOST', expectedStatus: 'AVAILABLE' }));
    expect(response.statusCode).to.equal(400);
    expect(ddbMock.commandCalls(UpdateItemCommand)).to.have.length(0);
  });

  it('returns 400 for a missing expectedStatus', async () => {
    const response = await handler(event('book-1', { status: 'CHECKED_OUT' }));
    expect(response.statusCode).to.equal(400);
    expect(ddbMock.commandCalls(UpdateItemCommand)).to.have.length(0);
  });

  it('returns 400 for invalid JSON body', async () => {
    const response = await handler(event('book-1', '{not json'));
    expect(response.statusCode).to.equal(400);
  });

  it('returns 400 when id path parameter is missing', async () => {
    const response = await handler(event(undefined, { status: 'CHECKED_OUT', expectedStatus: 'AVAILABLE' }));
    expect(response.statusCode).to.equal(400);
  });

  it('returns 500 on an unexpected DynamoDB error', async () => {
    ddbMock.on(UpdateItemCommand).rejects(new Error('ddb down'));
    const response = await handler(event('book-1', { status: 'CHECKED_OUT', expectedStatus: 'AVAILABLE' }));
    expect(response.statusCode).to.equal(500);
  });

  it('accepts QUARANTINED as a valid target status', async () => {
    ddbMock.on(UpdateItemCommand).resolves({
      Attributes: {
        isbn: { S: 'book-1' }, title: { S: 't' }, author: { S: 'a' },
        status: { S: 'QUARANTINED' }, version: { N: '4' }
      }
    });

    const response = await handler(event('book-1', { status: 'QUARANTINED', expectedStatus: 'CHECKED_OUT' }));

    expect(response.statusCode).to.equal(200);
    expect(JSON.parse(response.body).status).to.equal('QUARANTINED');
  });

  it('still rejects an unknown status value with 400', async () => {
    const response = await handler(event('book-1', { status: 'ON_FIRE', expectedStatus: 'AVAILABLE' }));
    expect(response.statusCode).to.equal(400);
    expect(ddbMock.commandCalls(UpdateItemCommand)).to.have.length(0);
  });

  it('claims a HOLD_PENDING_PICKUP book for the matching claimant -> 200', async () => {
    ddbMock.on(UpdateItemCommand).resolves({
      Attributes: {
        isbn: { S: 'book-1' }, title: { S: 't' }, author: { S: 'a' },
        status: { S: 'CHECKED_OUT' }, version: { N: '5' }
      }
    });

    const response = await handler(event('book-1', {
      status: 'CHECKED_OUT', expectedStatus: 'HOLD_PENDING_PICKUP', claimant: 'user-123'
    }));

    expect(response.statusCode).to.equal(200);
    const call = ddbMock.commandCalls(UpdateItemCommand)[0];
    const input = call.args[0].input;
    // claim is conditional on both the hold status and the exact claimant
    expect(input.ConditionExpression).to.contain('heldFor = :claimant');
    expect(input.ExpressionAttributeValues![':claimant']).to.deep.equal({ S: 'user-123' });
    // hold fields are cleared
    expect(input.UpdateExpression).to.contain('REMOVE heldFor, holdExpiresAt');
  });

  it('returns 409 when a non-held user tries to claim (conditional fails)', async () => {
    ddbMock.on(UpdateItemCommand).rejects(ccfe());
    ddbMock.on(GetItemCommand).resolves({ Item: { isbn: { S: 'book-1' }, status: { S: 'HOLD_PENDING_PICKUP' } } });

    const response = await handler(event('book-1', {
      status: 'CHECKED_OUT', expectedStatus: 'HOLD_PENDING_PICKUP', claimant: 'intruder'
    }));

    expect(response.statusCode).to.equal(409);
  });

  it('returns 400 when a claim omits the claimant', async () => {
    const response = await handler(event('book-1', {
      status: 'CHECKED_OUT', expectedStatus: 'HOLD_PENDING_PICKUP'
    }));
    expect(response.statusCode).to.equal(400);
    expect(ddbMock.commandCalls(UpdateItemCommand)).to.have.length(0);
  });
});
