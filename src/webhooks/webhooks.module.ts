import { Module } from '@nestjs/common';
import { WebhooksController } from './webhooks.controller.js';
import { ProcessCallbackService } from './application/process-callback.service.js';
import { RawEventsRepository } from './infrastructure/raw-events.repository.js';
import { SignatureVerifierService } from './infrastructure/signature-verifier.service.js';

@Module({
  controllers: [WebhooksController],
  providers: [
    ProcessCallbackService,
    RawEventsRepository,
    SignatureVerifierService,
  ],
})
export class WebhooksModule {}
