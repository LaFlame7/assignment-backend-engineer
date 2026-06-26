// Thrown when a callback with the same (idempotencyKey, brandId) already exists.
// Carries the original event id so the caller can return a stable response.
export class DuplicateCallbackError extends Error {
  constructor(public readonly existingEventId: string) {
    super('Callback already processed');
    this.name = 'DuplicateCallbackError';
  }
}
