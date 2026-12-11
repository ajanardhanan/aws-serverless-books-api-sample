// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';

/** Detail payload for the downstream BookQuarantined event (RFC-2026-022 §2). */
export interface QuarantinedEvent {
  eventId: string;
  bookId: string;
  reason: string;
  quarantinedAt: string;
}

/**
 * Injectable EventBridge wrapper emitting the books-api downstream BookQuarantined
 * fan-out event for future consumers (notifications, reporting).
 */
export class QuarantineEvents {
  private readonly busName: string;
  private readonly client: EventBridgeClient;

  constructor(busName: string, client?: EventBridgeClient) {
    this.busName = busName;
    this.client = client ?? new EventBridgeClient({});
  }

  async emitQuarantined(detail: QuarantinedEvent): Promise<void> {
    const result = await this.client.send(new PutEventsCommand({
      Entries: [
        {
          EventBusName: this.busName,
          Source: 'books.api',
          DetailType: 'BookQuarantined',
          Detail: JSON.stringify(detail)
        }
      ]
    }));

    if ((result.FailedEntryCount ?? 0) > 0) {
      const reason = result.Entries?.[0]?.ErrorMessage ?? 'unknown';
      throw new Error(`PutEvents failed for BookQuarantined: ${reason}`);
    }
  }
}
