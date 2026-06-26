import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import {
  ProcessCallbackService,
  IngestCommand,
} from './process-callback.service.js';
import { RawEventsRepository } from '../infrastructure/raw-events.repository.js';
import { SignatureVerifierService } from '../infrastructure/signature-verifier.service.js';
import { AppLogger } from '../../common/logger/logger.service.js';
import { DuplicateCallbackError } from '../domain/errors.js';
import { ProviderType } from '../domain/provider-type.js';

describe('ProcessCallbackService (use-case)', () => {
  let service: ProcessCallbackService;
  const repo = { persist: jest.fn() };
  const verifier = { verify: jest.fn() };
  const logger = {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  };

  const command = (overrides: Partial<IngestCommand> = {}): IngestCommand => ({
    providerType: ProviderType.PSP,
    provider: 'stripe',
    brandId: 'brand-a',
    correlationId: 'corr-1',
    signature: null,
    idempotencyKeyHeader: 'evt-1',
    rawBody: '{"eventType":"payment.completed"}',
    headers: {},
    ...overrides,
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    verifier.verify.mockReturnValue({ ok: true, skipped: false });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProcessCallbackService,
        { provide: RawEventsRepository, useValue: repo },
        { provide: SignatureVerifierService, useValue: verifier },
        { provide: AppLogger, useValue: logger },
      ],
    }).compile();
    service = module.get(ProcessCallbackService);
  });

  it('persists a new callback and reports duplicate=false', async () => {
    repo.persist.mockResolvedValue({ eventId: 'event-1' });

    const result = await service.ingest(command());

    expect(result).toEqual({ eventId: 'event-1', duplicate: false });
    expect(repo.persist).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: 'brand-a', idempotencyKey: 'evt-1' }),
    );
  });

  it('derives the idempotency key from the body when no header is given', async () => {
    repo.persist.mockResolvedValue({ eventId: 'event-1' });

    await service.ingest(
      command({ idempotencyKeyHeader: null, rawBody: '{"id":"txn-9"}' }),
    );

    expect(repo.persist).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: 'txn-9' }),
    );
  });

  it('treats a DuplicateCallbackError as a safe no-op with duplicate=true', async () => {
    repo.persist.mockRejectedValue(new DuplicateCallbackError('event-1'));

    const result = await service.ingest(command());

    expect(result).toEqual({ eventId: 'event-1', duplicate: true });
  });

  it('rejects an invalid signature before persisting', async () => {
    verifier.verify.mockReturnValue({
      ok: false,
      skipped: false,
      reason: 'bad signature',
    });

    await expect(
      service.ingest(command({ signature: 'nope' })),
    ).rejects.toThrow(UnauthorizedException);
    expect(repo.persist).not.toHaveBeenCalled();
  });

  it('propagates unexpected persistence errors', async () => {
    repo.persist.mockRejectedValue(new Error('db down'));

    await expect(service.ingest(command())).rejects.toThrow('db down');
  });
});
