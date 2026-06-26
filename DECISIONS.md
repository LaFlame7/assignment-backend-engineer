# Design Decisions & Trade-offs

## Module boundaries (light DDD)

Two bounded contexts — **identity** (`auth`) and **callbacks** (`webhooks`) —
plus shared `common` and `database`. The callbacks module is split into
`domain` / `application` / `infrastructure`:

- **domain** — `ProviderType`, the `Callback` shape, `DuplicateCallbackError`.
  Pure, dependency-free.
- **application** — `ProcessCallbackService`, the use-case. Depends on
  abstractions, not Prisma.
- **infrastructure** — `RawEventsRepository` (persistence) and
  `SignatureVerifierService` (crypto). Where the framework/DB details live.

When the application layer talks to Prisma directly, business logic and query
details tend to fuse and get harder to test. Keeping persistence behind a
repository lets the use-case be tested with a mocked repo (no DB), and swapping
the store or adding an outbox queue later doesn't touch business logic. I didn't
apply the same layering to `auth` — it's small enough that the extra structure
wouldn't earn its keep.

## Tenant isolation (`brandId`)

Every row carries `brandId`. Context arrives via `X-Brand-Id`, is **validated**
(presence + format) by `BrandContextGuard` at the boundary, attached to the
request, and read through a `@BrandId()` decorator — controllers never plumb
headers themselves. Uniqueness is per-tenant: `(email, brandId)` for users,
`(key, brandId)` for idempotency keys, so the same email or callback id can
exist in different brands without collision.

**Trade-off:** header-based tenancy is right for an MVP with machine-to-machine
callbacks. For production I'd validate `brandId` against a brand registry and
enforce isolation at the database with **Row-Level Security**, so a missing
`where brandId` clause can't leak data even if application code slips.

## Idempotency: insert-and-catch, not check-then-insert

`RawEventsRepository.persist` inserts the event + idempotency key in one
transaction and lets the **unique constraint** on `(key, brandId)` reject
duplicates. On a unique violation it looks up the original event id and throws a
domain `DuplicateCallbackError`, which the use-case turns into
`{ duplicate: true }` with the original `eventId`.

"Look up the key, insert if absent" has a time-of-check/time-of-use race: under
the partner's 5 retries, two requests can both read "absent" and both insert.
Only the unique constraint is authoritative. The integration suite has a
concurrent-retry test (5 parallel deliveries, expecting exactly one row) that a
check-then-insert version would fail.

## Raw events / outbox, with no side effects in adapters

Callbacks are persisted verbatim to `raw_events` and nothing else — no balance
math, no business state. The full original payload is stored (read from
`req.body`, **not** the validation-whitelisted DTO, which would silently drop
provider-specific fields).

Financial state changes need their own idempotency, ordering, and reconciliation,
so they don't belong in an HTTP handler racing against retries. A downstream
ledger/outbox consumer reads `raw_events` and processes at its own pace, and
events can be replayed. The `processedAt` column is the hook for that consumer.

## Signature verification (safe callbacks)

`SignatureVerifierService` computes HMAC-SHA256 over the body and compares with a
**timing-safe** equality (`crypto.timingSafeEqual`). Two deliberate details:

1. **Verify the raw bytes.** The app enables `rawBody`, and the verifier hashes
   the exact received bytes — not a re-serialized object, whose key order or
   whitespace can differ from what the provider signed and cause false rejects.
2. **Fail-open only when unconfigured.** If no `WEBHOOK_<TYPE>_<PROVIDER>_SECRET`
   is set, verification is skipped (with a warning log) so the service runs
   locally without provisioning secrets. If a secret *is* set, a missing or
   wrong signature is a hard 401.

**Trade-off:** fail-open-when-unconfigured trades strictness for zero-setup
local runs. In production I'd fail closed and require secrets per provider, plus
provider-specific schemes
(some sign a timestamp + body, some use different headers).

## Sessions store a token hash

The `sessions` row stores a SHA-256 **hash** of the issued token, never the token
itself, so a leaked `sessions` table can't be used to impersonate users. It also
sets up revocation (delete/lookup by hash) and refresh-token rotation later. The
JWT remains the stateless auth mechanism; the session row is for management/audit.

## Observability

- **Correlation id** per request (from `X-Correlation-Id` or generated), attached
  by middleware, surfaced in every log line and every error response — request
  tracing without a full tracing stack.
- **Structured logger** (`AppLogger`) emits a JSON context blob
  (`correlationId`, `brandId`, `provider`, …) so logs are queryable in an
  aggregator instead of being grepped as free text.
- **Secret redaction** before anything is logged or persisted to `raw_events.headers`
  (authorization, signature, cookies, … → `[REDACTED]`).
- **5xx-only stack traces** — the exception filter logs stacks for server faults
  and a one-line warning for 4xx, so client mistakes don't spam error logs.

## Smaller choices

- **bcrypt, cost 12.** Argon2id is stronger but pulls a native dependency that
  complicates Docker/CI; bcrypt at 12 is comfortably above threshold.
- **`crypto.randomUUID()`** instead of the `uuid` package — one less dependency,
  and avoids an ESM-only package fighting the CommonJS test runner.

## Prisma 7 with a driver adapter

Prisma 7 removes the bundled query engine, which changes the setup in three ways
this project accounts for:

1. **Driver adapter.** The runtime client connects through `@prisma/adapter-pg`
   (a `PrismaPg` instance passed to the `PrismaClient` constructor in
   `DatabaseService`). The connection URL is no longer allowed in the schema — it
   lives in `prisma.config.ts` for Migrate/CLI, and the adapter owns it for the
   client.
2. **CommonJS client in `src/`.** The client is generated with
   `moduleFormat = "cjs"` into `src/generated/prisma`. Generating *inside* `src`
   means the Nest build compiles it into `dist`; CommonJS output means Jest
   (ts-jest, CommonJS) loads it without ESM `import.meta` gymnastics. The
   generated dir is git-ignored and recreated by a `postinstall` hook.
3. **WASM query compiler.** Prisma 7's compiler is WebAssembly, loaded via a
   dynamic `import()`. Under Jest that needs `--experimental-vm-modules`, set on
   the test scripts via `cross-env` for cross-platform support. At normal runtime
   (`node dist/main.js`) no flag is needed.

**Trade-off:** more wiring than the bundled-engine era. The payoff is where
Prisma is heading: no native engine binary, a smaller footprint, and an adapter
model that also works on edge/serverless runtimes.

## What I'd add for production

- Outbox consumer (`raw_events` → ledger) with its own idempotency + DLQ
- Row-Level Security for defence-in-depth tenant isolation
- Per-provider, per-brand rate limiting on webhook endpoints
- Refresh-token rotation + session revocation (the data model already supports it)
- `/health` + readiness probes, metrics (OTEL/Prometheus)
- Fail-closed signature policy with per-provider schemes
