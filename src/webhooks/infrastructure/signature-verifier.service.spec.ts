import { createHmac } from 'node:crypto';
import { SignatureVerifierService } from './signature-verifier.service.js';
import { ProviderType } from '../domain/provider-type.js';

describe('SignatureVerifierService', () => {
  const service = new SignatureVerifierService();
  const SECRET = 'test-secret';
  const ENV_KEY = 'WEBHOOK_PSP_STRIPE_SECRET';

  const sign = (payload: string, secret = SECRET) =>
    createHmac('sha256', secret).update(payload).digest('hex');

  afterEach(() => {
    delete process.env[ENV_KEY];
  });

  it('skips verification when no secret is configured', () => {
    const result = service.verify(ProviderType.PSP, 'stripe', '{}', undefined);
    expect(result).toEqual({ ok: true, skipped: true });
  });

  it('accepts a valid HMAC-SHA256 signature', () => {
    process.env[ENV_KEY] = SECRET;
    const payload = JSON.stringify({ amount: 100 });

    const result = service.verify(
      ProviderType.PSP,
      'stripe',
      payload,
      sign(payload),
    );

    expect(result.ok).toBe(true);
    expect(result.skipped).toBe(false);
  });

  it('rejects a tampered payload', () => {
    process.env[ENV_KEY] = SECRET;
    const signature = sign(JSON.stringify({ amount: 100 }));

    const result = service.verify(
      ProviderType.PSP,
      'stripe',
      JSON.stringify({ amount: 999 }),
      signature,
    );

    expect(result.ok).toBe(false);
  });

  it('rejects when secret is configured but signature header is missing', () => {
    process.env[ENV_KEY] = SECRET;

    const result = service.verify(ProviderType.PSP, 'stripe', '{}', undefined);

    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/missing/i);
  });

  it('rejects a signature signed with the wrong secret', () => {
    process.env[ENV_KEY] = SECRET;
    const payload = JSON.stringify({ amount: 100 });

    const result = service.verify(
      ProviderType.PSP,
      'stripe',
      payload,
      sign(payload, 'wrong-secret'),
    );

    expect(result.ok).toBe(false);
  });
});
