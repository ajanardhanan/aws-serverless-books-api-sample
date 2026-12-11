// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import * as chai from 'chai';
import { mockClient } from 'aws-sdk-client-mock';
import {
  ConditionalCheckFailedException,
  DynamoDBClient,
  PutItemCommand,
  UpdateItemCommand
} from '@aws-sdk/client-dynamodb';
import { QuarantineEvents, QuarantinedEvent } from '../events';

const expect = chai.expect;

import { handler } from '../index';

class FakeEvents extends QuarantineEvents {
  public emitted: QuarantinedEvent[] = [];
  constructor() { super('test-bus'); }
  async emitQuarantined(detail: QuarantinedEvent): Promise<void> {
    this.emitted.push(detail);
  }
}

function event(overrides: Partial<Record<string, string>> = {}) {
  return {
    detail: {
      eventId: overrides.eventId ?? 'evt-1',
      bookId: overrides.bookId ?? 'book-1',
      loanId: overrides.loanId ?? 'loan-1',
      reason: overrides.reason ?? 'RETURNED_DAMAGED',
      disputedBy: overrides.disputedBy ?? 'user-123',
      occurredAt: overrides.occurredAt ?? '2026-01-01T00:00:00.000Z'
    }
  };
}

function ccfe() {
  return new ConditionalCheckFailedException({ message: 'conditional failed', $metadata: {} });
}

describe('quarantine handler', () => {
  const ddbMock = mockClient(DynamoDBClient);

  beforeEach(() => ddbMock.reset());

  it('first-time event: writes audit, sets QUARANTINED, emits BookQuarantined once', async () => {
    ddbMock.on(PutItemCommand).resolves({});
    ddbMock.on(UpdateItemCommand).resolves({});
    const events = new FakeEvents();

    await handler(event(), { events });

    // audit written with dedup condition
    const put = ddbMock.commandCalls(PutItemCommand)[0];
    expect(put.args[0].input.ConditionExpression).to.contain('attribute_not_exists(eventId)');
    // book quarantined
    const upd = ddbMock.commandCalls(UpdateItemCommand)[0];
    expect(upd.args[0].input.ExpressionAttributeValues![':q']).to.deep.equal({ S: 'QUARANTINED' });
    // downstream emit once, echoing eventId
    expect(events.emitted).to.have.length(1);
    expect(events.emitted[0]).to.include({ eventId: 'evt-1', bookId: 'book-1', reason: 'RETURNED_DAMAGED' });
  });

  it('duplicate event: no status change and no downstream emit', async () => {
    ddbMock.on(PutItemCommand).rejects(ccfe()); // dedup says already processed
    const events = new FakeEvents();

    await handler(event(), { events });

    expect(ddbMock.commandCalls(UpdateItemCommand)).to.have.length(0);
    expect(events.emitted).to.have.length(0);
  });

  it('missing book: does not throw, still emits (audit already recorded)', async () => {
    ddbMock.on(PutItemCommand).resolves({});
    ddbMock.on(UpdateItemCommand).rejects(ccfe()); // attribute_exists(isbn) fails
    const events = new FakeEvents();

    await handler(event({ bookId: 'ghost' }), { events });

    expect(events.emitted).to.have.length(1);
  });

  it('transient audit error (non-conditional): rethrows so EventBridge retries', async () => {
    ddbMock.on(PutItemCommand).rejects(new Error('ddb throttled'));
    const events = new FakeEvents();

    let threw = false;
    try {
      await handler(event(), { events });
    } catch {
      threw = true;
    }
    expect(threw).to.equal(true);
    expect(ddbMock.commandCalls(UpdateItemCommand)).to.have.length(0);
    expect(events.emitted).to.have.length(0);
  });
});
