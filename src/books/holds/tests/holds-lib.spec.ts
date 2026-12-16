// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import * as chai from 'chai';
import { mockClient } from 'aws-sdk-client-mock';
import {
  DeleteItemCommand,
  DynamoDBClient,
  QueryCommand,
  UpdateItemCommand
} from '@aws-sdk/client-dynamodb';
import { assignOrRelease, isExpired, positionOf } from '../holds-lib';

const expect = chai.expect;

describe('holds-lib', () => {
  const ddb = mockClient(DynamoDBClient);
  beforeEach(() => ddb.reset());

  describe('positionOf', () => {
    it('returns 1-based position or 0 if absent', () => {
      const holds = [{ userId: 'a', createdAt: '1' }, { userId: 'b', createdAt: '2' }];
      expect(positionOf(holds, 'a')).to.equal(1);
      expect(positionOf(holds, 'b')).to.equal(2);
      expect(positionOf(holds, 'c')).to.equal(0);
    });
  });

  describe('isExpired', () => {
    const now = new Date('2026-01-02T00:00:00.000Z');
    it('true for a HOLD_PENDING_PICKUP past its window', () => {
      expect(isExpired({ status: { S: 'HOLD_PENDING_PICKUP' }, holdExpiresAt: { S: '2026-01-01T00:00:00.000Z' } }, now)).to.equal(true);
    });
    it('false when not yet expired', () => {
      expect(isExpired({ status: { S: 'HOLD_PENDING_PICKUP' }, holdExpiresAt: { S: '2026-01-03T00:00:00.000Z' } }, now)).to.equal(false);
    });
    it('false for non-hold statuses', () => {
      expect(isExpired({ status: { S: 'CHECKED_OUT' } }, now)).to.equal(false);
      expect(isExpired({ status: { S: 'AVAILABLE' } }, now)).to.equal(false);
    });
  });

  describe('assignOrRelease', () => {
    it('reserves the head of the queue as HOLD_PENDING_PICKUP with a 24h window', async () => {
      ddb.on(QueryCommand).resolves({
        Items: [
          { bookId: { S: 'b1' }, createdAt: { S: '2026-01-01T00:00:00.000Z#x' }, userId: { S: 'u-next' } },
          { bookId: { S: 'b1' }, createdAt: { S: '2026-01-01T00:01:00.000Z#y' }, userId: { S: 'u-later' } }
        ]
      });
      ddb.on(DeleteItemCommand).resolves({});
      ddb.on(UpdateItemCommand).resolves({});

      const now = new Date('2026-06-01T00:00:00.000Z');
      const result = await assignOrRelease(ddb as any, 'books', 'holds', 'b1', now);

      expect(result.status).to.equal('HOLD_PENDING_PICKUP');
      expect(result.heldFor).to.equal('u-next');
      expect(new Date(result.holdExpiresAt!).toISOString()).to.equal('2026-06-02T00:00:00.000Z'); // +24h
      const upd = ddb.commandCalls(UpdateItemCommand)[0];
      expect(upd.args[0].input.ExpressionAttributeValues![':hold']).to.deep.equal({ S: 'HOLD_PENDING_PICKUP' });
      // head hold was deleted
      expect(ddb.commandCalls(DeleteItemCommand)).to.have.length(1);
    });

    it('makes the book AVAILABLE when the queue is empty', async () => {
      ddb.on(QueryCommand).resolves({ Items: [] });
      ddb.on(UpdateItemCommand).resolves({});

      const result = await assignOrRelease(ddb as any, 'books', 'holds', 'b1');

      expect(result.status).to.equal('AVAILABLE');
      expect(result.heldFor).to.equal(undefined);
      expect(ddb.commandCalls(DeleteItemCommand)).to.have.length(0);
      const upd = ddb.commandCalls(UpdateItemCommand)[0];
      expect(upd.args[0].input.ExpressionAttributeValues![':avail']).to.deep.equal({ S: 'AVAILABLE' });
    });
  });
});
