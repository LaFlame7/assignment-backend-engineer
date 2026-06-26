import { Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { ProviderType } from '../domain/provider-type.js';

export interface VerificationResult {
  ok: boolean;
  skipped: boolean; // true when no secret is configured for the provider
  reason?: string;
}

// HMAC-SHA256 verification. Secrets are read per provider from env, e.g.
// WEBHOOK_PSP_STRIPE_SECRET.
@Injectable()
export class SignatureVerifierService {
  verify(
    providerType: ProviderType,
    provider: string,
    rawPayload: string,
    signature: string | undefined,
  ): VerificationResult {
    const secret = this.resolveSecret(providerType, provider);

    // No secret configured: don't enforce a signature (keeps local dev runnable).
    if (!secret) {
      return { ok: true, skipped: true };
    }

    if (!signature) {
      return { ok: false, skipped: false, reason: 'Missing signature header' };
    }

    const expected = createHmac('sha256', secret)
      .update(rawPayload)
      .digest('hex');

    return { ok: this.safeEqual(expected, signature), skipped: false };
  }

  private resolveSecret(
    providerType: ProviderType,
    provider: string,
  ): string | undefined {
    const key = `WEBHOOK_${providerType.toUpperCase()}_${provider.toUpperCase()}_SECRET`;
    return process.env[key];
  }

  private safeEqual(a: string, b: string): boolean {
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) return false; // timingSafeEqual needs equal lengths
    return timingSafeEqual(bufA, bufB);
  }
}
