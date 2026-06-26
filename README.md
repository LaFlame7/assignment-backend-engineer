# Backend Engineer Assignment — PSP/GSP Callback Service

A NestJS service demonstrating identity basics, **safe PSP/GSP callback handling**
(signature verification + idempotency + tenant isolation), and a clean boundary
for a future ledger/outbox consumer to process events.

## Tech Stack

- **NestJS 11** + TypeScript
- **PostgreSQL** + **Prisma 7** (via the `@prisma/adapter-pg` driver adapter)
- **JWT** auth (passport-jwt) with hashed session records
- **Jest** (unit + integration)
- **Swagger / OpenAPI** at `/api`
- **Docker Compose** for app + database

## Quick Start

### Prerequisites
Node.js 22+, pnpm, Docker.

### Option A — everything in Docker (single command)
```bash
docker compose up --build
```
App on `http://localhost:3000`, OpenAPI docs on `http://localhost:3000/api`.

### Option B — local app, Dockerized DB
```bash
docker compose up postgres -d      # 1. start Postgres
pnpm install                       # 2. deps
npx prisma migrate deploy          # 3. apply migrations
pnpm start:dev                     # 4. run (watch mode)
```

## Testing

```bash
pnpm test        # unit tests (no DB needed)
pnpm test:e2e    # integration tests (needs Postgres running)
```

- **Unit**: use-case logic, HMAC signature verification, auth, payload contract
- **Integration**: callback idempotency (incl. concurrent retries), tenant
  leakage, signature rejection — all against a real Postgres.

## Architecture

Clean module boundaries with a light **DDD layering** in the core (webhooks) module:

```
src/
  auth/                         # Identity bounded context
    application/  auth.service  # use-cases: register, login, profile
    infrastructure/session      # session persistence (stores token HASH)
    dto / guards / strategies
  webhooks/                     # Callbacks bounded context
    domain/                     # ProviderType, Callback, DuplicateCallbackError
    application/                # ProcessCallbackService (the use-case)
    infrastructure/             # RawEventsRepository, SignatureVerifierService
    dto/                        # inbound payload contract
    webhooks.controller.ts      # transport/interface layer
  database/                     # Prisma client (global)
  common/
    guards/      BrandContextGuard      # validates + attaches tenant context
    logger/      AppLogger              # structured, context-aware logs
    filters/     GlobalExceptionFilter  # structured errors, 5xx-only stacks
    interceptors/LoggingInterceptor     # per-request timing + correlation id
    middleware/  CorrelationIdMiddleware
    decorators/  @BrandId() @CorrelationId()
```

The application layer never imports Prisma; persistence and conflict handling
live behind `RawEventsRepository`, so the storage engine stays an infrastructure
detail and the use-case can be tested in isolation.

## API

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/auth/register` | `X-Brand-Id` | Register a user within a brand |
| POST | `/auth/login` | `X-Brand-Id` | Authenticate, returns JWT |
| GET | `/profile/me` | Bearer JWT | Current user profile |
| POST | `/webhooks/psp/:provider` | `X-Brand-Id` (+sig) | PSP callback |
| POST | `/webhooks/gsp/:provider` | `X-Brand-Id` (+sig) | GSP callback |

Full request/response examples in [API.md](API.md). Design rationale and
trade-offs in [DECISIONS.md](DECISIONS.md).

## Key Properties

- **Safe callbacks** — HMAC-SHA256 signature verification (timing-safe), verified
  against the **raw** request bytes. Fails open only when no provider secret is
  configured, so the project runs from this README with zero setup.
- **Idempotent** — duplicate callbacks are deduplicated via a unique
  `(idempotencyKey, brandId)` constraint using insert-and-catch, which is correct
  even under concurrent retries (not just check-then-insert).
- **Multi-tenant** — every row is scoped by `brandId`; tenant context is
  validated at the boundary and applied to all queries.
- **No side effects in adapters** — callbacks are only persisted to `raw_events`;
  no balance mutations. A downstream ledger/outbox consumer owns processing.
- **Observable** — correlation id per request, structured JSON log context,
  secrets redacted before logging/storage.

## Configuration

| Env var | Purpose | Default |
|---------|---------|---------|
| `DATABASE_URL` | Postgres connection | see `.env` |
| `JWT_SECRET` | JWT signing secret | dev fallback |
| `PORT` | HTTP port | `3000` |
| `WEBHOOK_<TYPE>_<PROVIDER>_SECRET` | Per-provider HMAC secret, e.g. `WEBHOOK_PSP_STRIPE_SECRET` | unset → verification skipped |
