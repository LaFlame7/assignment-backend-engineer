import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/database/database.service';
import { GlobalExceptionFilter } from '../src/common/filters/http-exception.filter';

describe('Webhooks (integration)', () => {
  let app: INestApplication;
  let db: DatabaseService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication({ rawBody: true });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();

    db = app.get(DatabaseService);
  });

  afterAll(async () => {
    await db.idempotencyKey.deleteMany();
    await db.rawEvent.deleteMany();
    await app.close();
  });

  afterEach(async () => {
    await db.idempotencyKey.deleteMany();
    await db.rawEvent.deleteMany();
  });

  describe('Idempotency', () => {
    it('persists the callback on first delivery', async () => {
      const res = await request(app.getHttpServer())
        .post('/webhooks/psp/stripe')
        .set('X-Brand-Id', 'brand-a')
        .set('X-Idempotency-Key', 'evt-unique-1')
        .send({ eventType: 'payment.completed', data: { amount: 100 } })
        .expect(200);

      expect(res.body).toMatchObject({ received: true, duplicate: false });
      expect(res.body.eventId).toBeDefined();

      const events = await db.rawEvent.findMany({
        where: { brandId: 'brand-a', idempotencyKey: 'evt-unique-1' },
      });
      expect(events).toHaveLength(1);
    });

    it('deduplicates repeated deliveries of the same callback', async () => {
      const payload = { eventType: 'payment.completed', data: { amount: 200 } };
      const deliver = () =>
        request(app.getHttpServer())
          .post('/webhooks/psp/stripe')
          .set('X-Brand-Id', 'brand-a')
          .set('X-Idempotency-Key', 'evt-dup-1')
          .send(payload);

      const first = await deliver().expect(200);
      const second = await deliver().expect(200);
      const third = await deliver().expect(200);

      expect(first.body.duplicate).toBe(false);
      expect(second.body.duplicate).toBe(true);
      expect(third.body.duplicate).toBe(true);
      expect(second.body.eventId).toBe(first.body.eventId);

      const events = await db.rawEvent.findMany({
        where: { brandId: 'brand-a', idempotencyKey: 'evt-dup-1' },
      });
      expect(events).toHaveLength(1);
    });

    it('handles concurrent retries without creating duplicates', async () => {
      const payload = { eventType: 'charge.created', id: 'race-1' };
      const fire = () =>
        request(app.getHttpServer())
          .post('/webhooks/psp/stripe')
          .set('X-Brand-Id', 'brand-a')
          .send(payload);

      const results = await Promise.all([
        fire(),
        fire(),
        fire(),
        fire(),
        fire(),
      ]);
      results.forEach((r) => expect(r.status).toBe(200));

      const created = results.filter((r) => r.body.duplicate === false);
      expect(created).toHaveLength(1);

      const events = await db.rawEvent.findMany({
        where: { brandId: 'brand-a', idempotencyKey: 'race-1' },
      });
      expect(events).toHaveLength(1);
    });

    it('scopes idempotency per brand (same key, different brand = new event)', async () => {
      const payload = { eventType: 'charge.created', id: 'shared-key' };

      const a = await request(app.getHttpServer())
        .post('/webhooks/psp/stripe')
        .set('X-Brand-Id', 'brand-a')
        .send(payload)
        .expect(200);

      const b = await request(app.getHttpServer())
        .post('/webhooks/psp/stripe')
        .set('X-Brand-Id', 'brand-b')
        .send(payload)
        .expect(200);

      expect(a.body.duplicate).toBe(false);
      expect(b.body.duplicate).toBe(false);
      expect(a.body.eventId).not.toBe(b.body.eventId);
    });
  });

  describe('GSP callbacks', () => {
    it('persists a GSP callback with the correct provider type', async () => {
      await request(app.getHttpServer())
        .post('/webhooks/gsp/adyen')
        .set('X-Brand-Id', 'brand-c')
        .set('X-Idempotency-Key', 'gsp-evt-1')
        .send({ eventType: 'payout.completed' })
        .expect(200);

      const event = await db.rawEvent.findFirst({
        where: { brandId: 'brand-c', provider: 'adyen', providerType: 'gsp' },
      });
      expect(event).toBeTruthy();
    });
  });

  describe('Tenant isolation', () => {
    it('rejects a request with no X-Brand-Id', async () => {
      await request(app.getHttpServer())
        .post('/webhooks/psp/stripe')
        .send({ eventType: 'test' })
        .expect(400);
    });

    it('rejects a malformed X-Brand-Id', async () => {
      await request(app.getHttpServer())
        .post('/webhooks/psp/stripe')
        .set('X-Brand-Id', 'bad brand!*')
        .send({ eventType: 'test' })
        .expect(400);
    });

    it('does not leak brand-a events into brand-b queries', async () => {
      await request(app.getHttpServer())
        .post('/webhooks/psp/stripe')
        .set('X-Brand-Id', 'brand-a')
        .set('X-Idempotency-Key', 'tenant-test-1')
        .send({ eventType: 'payment.completed' })
        .expect(200);

      const brandA = await db.rawEvent.findMany({
        where: { brandId: 'brand-a' },
      });
      const brandB = await db.rawEvent.findMany({
        where: { brandId: 'brand-b' },
      });

      expect(brandA).toHaveLength(1);
      expect(brandB).toHaveLength(0);
    });
  });

  describe('Signature verification', () => {
    const ENV_KEY = 'WEBHOOK_PSP_SECUREPROVIDER_SECRET';
    const SECRET = 'integration-secret';

    beforeAll(() => {
      process.env[ENV_KEY] = SECRET;
    });
    afterAll(() => {
      delete process.env[ENV_KEY];
    });

    it('rejects a callback with an invalid signature (401)', async () => {
      const raw = JSON.stringify({ eventType: 'payment.completed' });
      await request(app.getHttpServer())
        .post('/webhooks/psp/secureprovider')
        .set('X-Brand-Id', 'brand-a')
        .set('Content-Type', 'application/json')
        .set('X-Signature', 'deadbeef')
        .send(raw)
        .expect(401);
    });

    it('accepts a callback with a valid HMAC signature over the raw body', async () => {
      const raw = JSON.stringify({
        eventType: 'payment.completed',
        id: 'signed-1',
      });
      const signature = createHmac('sha256', SECRET).update(raw).digest('hex');

      await request(app.getHttpServer())
        .post('/webhooks/psp/secureprovider')
        .set('X-Brand-Id', 'brand-a')
        .set('Content-Type', 'application/json')
        .set('X-Signature', signature)
        .send(raw)
        .expect(200);
    });
  });
});
