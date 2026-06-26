import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { DatabaseService } from '../../database/database.service.js';
import { Callback } from '../domain/callback.js';
import { DuplicateCallbackError } from '../domain/errors.js';

@Injectable()
export class RawEventsRepository {
  constructor(private readonly db: DatabaseService) {}

  // Insert the event and its idempotency key in one transaction. The unique
  // (key, brandId) constraint rejects duplicates, which holds up under
  // concurrent retries where a check-then-insert would race.
  async persist(callback: Callback): Promise<{ eventId: string }> {
    try {
      const eventId = await this.db.$transaction(async (tx) => {
        const event = await tx.rawEvent.create({
          data: {
            brandId: callback.brandId,
            provider: callback.provider,
            providerType: callback.providerType,
            idempotencyKey: callback.idempotencyKey,
            payload: callback.payload as unknown as Prisma.InputJsonValue,
            headers: callback.headers as unknown as Prisma.InputJsonValue,
          },
        });

        await tx.idempotencyKey.create({
          data: {
            key: callback.idempotencyKey,
            brandId: callback.brandId,
            eventId: event.id,
          },
        });

        return event.id;
      });

      return { eventId };
    } catch (err) {
      if (this.isUniqueViolation(err)) {
        // Already stored under this key — return the original event id.
        const existing = await this.db.idempotencyKey.findUnique({
          where: {
            key_brandId: {
              key: callback.idempotencyKey,
              brandId: callback.brandId,
            },
          },
          select: { eventId: true },
        });
        throw new DuplicateCallbackError(existing?.eventId ?? '');
      }
      throw err;
    }
  }

  private isUniqueViolation(err: unknown): boolean {
    return (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      err.code === 'P2002'
    );
  }
}
