import { Injectable, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AppLogger } from '../../common/logger/logger.service.js';
import { redact } from '../../common/utils/redact.js';
import { RawEventsRepository } from '../infrastructure/raw-events.repository.js';
import { SignatureVerifierService } from '../infrastructure/signature-verifier.service.js';
import { ProviderType } from '../domain/provider-type.js';
import { PersistedCallback } from '../domain/callback.js';
import { DuplicateCallbackError } from '../domain/errors.js';

// Raw inputs the controller extracts from the HTTP request.
export interface IngestCommand {
  providerType: ProviderType;
  provider: string;
  brandId: string;
  correlationId: string;
  signature: string | null;
  idempotencyKeyHeader: string | null;
  rawBody: string | null;
  headers: Record<string, string>;
}

// Ingests a verified callback as a raw event. No balance/business writes here;
// a downstream consumer processes raw_events separately.
@Injectable()
export class ProcessCallbackService {
  constructor(
    private readonly repo: RawEventsRepository,
    private readonly verifier: SignatureVerifierService,
    private readonly logger: AppLogger,
  ) {}

  async ingest(cmd: IngestCommand): Promise<PersistedCallback> {
    this.verifySignature(cmd);

    const body = this.parseBody(cmd.rawBody);
    const idempotencyKey = cmd.idempotencyKeyHeader || this.deriveKey(body);
    const ctx = { ...this.context(cmd), idempotencyKey };

    try {
      const { eventId } = await this.repo.persist({
        brandId: cmd.brandId,
        provider: cmd.provider,
        providerType: cmd.providerType,
        idempotencyKey,
        payload: body,
        headers: redact(cmd.headers) ?? {},
      });
      this.logger.info('Callback persisted', { ...ctx, eventId });
      return { eventId, duplicate: false };
    } catch (err) {
      if (err instanceof DuplicateCallbackError) {
        this.logger.warn('Duplicate callback ignored', {
          ...ctx,
          eventId: err.existingEventId,
        });
        return { eventId: err.existingEventId, duplicate: true };
      }
      throw err;
    }
  }

  private verifySignature(cmd: IngestCommand): void {
    const result = this.verifier.verify(
      cmd.providerType,
      cmd.provider,
      cmd.rawBody ?? '{}',
      cmd.signature ?? undefined,
    );

    if (!result.ok) {
      this.logger.warn('Callback signature rejected', {
        ...this.context(cmd),
        reason: result.reason,
      });
      throw new UnauthorizedException('Invalid webhook signature');
    }
    if (result.skipped) {
      this.logger.warn(
        'Signature verification skipped (no secret configured)',
        this.context(cmd),
      );
    }
  }

  private parseBody(rawBody: string | null): Record<string, unknown> {
    if (!rawBody) return {};
    try {
      const parsed: unknown = JSON.parse(rawBody);
      return typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  private deriveKey(body: Record<string, unknown>): string {
    for (const field of ['eventId', 'transactionId', 'id'] as const) {
      if (typeof body[field] === 'string') return body[field];
    }
    return randomUUID();
  }

  private context(cmd: IngestCommand) {
    return {
      correlationId: cmd.correlationId,
      brandId: cmd.brandId,
      provider: cmd.provider,
      providerType: cmd.providerType,
    };
  }
}
