import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DatabaseService } from '../../database/database.service.js';

const SESSION_TTL_MS = 60 * 60 * 1000; // 1h, matches the access token lifetime

@Injectable()
export class SessionService {
  constructor(private readonly db: DatabaseService) {}

  hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  // Persist only the token hash, so a leaked sessions table can't be replayed.
  async create(params: {
    userId: string;
    brandId: string;
    token: string;
  }): Promise<void> {
    await this.db.session.create({
      data: {
        userId: params.userId,
        brandId: params.brandId,
        token: this.hashToken(params.token),
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      },
    });
  }
}
