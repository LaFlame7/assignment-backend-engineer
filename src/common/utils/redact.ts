const SENSITIVE_PATTERN =
  /password|secret|token|key|credential|authorization|cookie|signature/i;

// Mask secret-bearing keys before headers/payloads are logged or stored.
export function redact(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object') return undefined;

  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return undefined;

  return Object.fromEntries(
    entries.map(([k, v]) => [k, SENSITIVE_PATTERN.test(k) ? '[REDACTED]' : v]),
  );
}
