# API Reference

Base URL: `http://localhost:3000` · Interactive OpenAPI docs: `http://localhost:3000/api`

All requests require the `X-Brand-Id` header (tenant context). It must match
`^[a-zA-Z0-9_-]{1,64}$`.

---

## Identity

### POST /auth/register
```bash
curl -X POST http://localhost:3000/auth/register \
  -H "Content-Type: application/json" \
  -H "X-Brand-Id: brand-a" \
  -d '{"email": "user@example.com", "password": "secret123"}'
```
```json
{ "id": "uuid", "email": "user@example.com", "brandId": "brand-a" }
```
The same email may register under different brands (unique per `(email, brandId)`).

### POST /auth/login
```bash
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -H "X-Brand-Id: brand-a" \
  -d '{"email": "user@example.com", "password": "secret123"}'
```
```json
{ "accessToken": "eyJhbGciOiJIUzI1NiIs..." }
```

### GET /profile/me
```bash
curl http://localhost:3000/profile/me \
  -H "Authorization: Bearer <accessToken>"
```
```json
{ "id": "uuid", "email": "user@example.com", "brandId": "brand-a", "createdAt": "..." }
```

---

## Webhooks

Both endpoints behave identically; only the persisted `providerType` differs
(`psp` vs `gsp`). `:provider` is the concrete provider (e.g. `stripe`, `adyen`).

### Headers

| Header | Required | Notes |
|--------|----------|-------|
| `X-Brand-Id` | yes | Tenant context |
| `X-Idempotency-Key` | no | Dedup key; if omitted, derived from `eventId`/`transactionId`/`id` in the body, else a random UUID |
| `X-Signature` | conditional | HMAC-SHA256 hex of the raw body. Required only when a secret is configured for the provider (`WEBHOOK_<TYPE>_<PROVIDER>_SECRET`) |

### POST /webhooks/psp/:provider
```bash
curl -X POST http://localhost:3000/webhooks/psp/stripe \
  -H "Content-Type: application/json" \
  -H "X-Brand-Id: brand-a" \
  -H "X-Idempotency-Key: evt-abc-123" \
  -d '{"eventType": "payment.completed", "data": {"amount": 1000}}'
```
```json
{ "received": true, "eventId": "uuid", "duplicate": false }
```
A repeated delivery with the same idempotency key returns `"duplicate": true`
and the **same** `eventId`, and does **not** create a second `raw_events` row.

### POST /webhooks/gsp/:provider
```bash
curl -X POST http://localhost:3000/webhooks/gsp/adyen \
  -H "Content-Type: application/json" \
  -H "X-Brand-Id: brand-b" \
  -d '{"eventType": "payout.completed", "transactionId": "txn_9"}'
```

### Signed request example
With `WEBHOOK_PSP_STRIPE_SECRET=shhh` configured:
```bash
BODY='{"eventType":"payment.completed","id":"evt_1"}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "shhh" | sed 's/^.* //')

curl -X POST http://localhost:3000/webhooks/psp/stripe \
  -H "Content-Type: application/json" \
  -H "X-Brand-Id: brand-a" \
  -H "X-Signature: $SIG" \
  --data-raw "$BODY"
```
An invalid/missing signature (when a secret is configured) returns **401**.

---

## Error format

Every error is structured and carries the request's correlation id:
```json
{
  "statusCode": 400,
  "message": "X-Brand-Id header is required",
  "error": "Bad Request",
  "correlationId": "uuid",
  "timestamp": "2026-01-01T00:00:00.000Z",
  "path": "/webhooks/psp/stripe"
}
```

| Status | When |
|--------|------|
| 400 | Missing/invalid `X-Brand-Id`, invalid body shape |
| 401 | Invalid JWT, or invalid/missing webhook signature |
| 409 | Duplicate registration |
| 500 | Unexpected server error |
