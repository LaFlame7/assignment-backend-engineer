import { ProviderType } from './provider-type.js';

export interface Callback {
  brandId: string;
  provider: string;
  providerType: ProviderType;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  headers: Record<string, unknown>;
}

export interface PersistedCallback {
  eventId: string;
  duplicate: boolean;
}
