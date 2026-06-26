import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CallbackPayloadDto } from './callback-payload.dto.js';

// Representative provider payloads should pass the inbound schema; guards
// against accidentally tightening the DTO and rejecting real traffic.
describe('CallbackPayloadDto contract', () => {
  const validPayloads: Array<[string, Record<string, unknown>]> = [
    [
      'stripe payment_intent',
      { id: 'evt_1', eventType: 'payment.completed', data: { amount: 1000 } },
    ],
    [
      'adyen notification',
      {
        eventId: 'ntf_1',
        eventType: 'AUTHORISATION',
        data: { pspReference: 'x' },
      },
    ],
    ['gsp payout', { transactionId: 'txn_9', eventType: 'payout.completed' }],
    ['minimal/unknown shape', { foo: 'bar' }],
  ];

  it.each(validPayloads)('accepts %s', async (_name, payload) => {
    const dto = plainToInstance(CallbackPayloadDto, payload);
    const errors = await validate(dto, { whitelist: true });
    expect(errors).toHaveLength(0);
  });

  it('rejects a wrong-typed field (eventType must be string)', async () => {
    const dto = plainToInstance(CallbackPayloadDto, { eventType: 123 });
    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
  });
});
