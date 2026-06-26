import {
  Controller,
  Post,
  Param,
  Body,
  Headers,
  Req,
  UseGuards,
  HttpCode,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiHeader,
  ApiOkResponse,
} from '@nestjs/swagger';
import { ProcessCallbackService } from './application/process-callback.service.js';
import { ProviderType } from './domain/provider-type.js';
import { PersistedCallback } from './domain/callback.js';
import { CallbackPayloadDto } from './dto/callback-payload.dto.js';
import { BrandContextGuard } from '../common/guards/brand-context.guard.js';
import { BrandId } from '../common/decorators/brand-id.decorator.js';
import { CorrelationId } from '../common/decorators/correlation-id.decorator.js';

@ApiTags('webhooks')
@ApiHeader({ name: 'X-Brand-Id', required: true, description: 'Tenant id' })
@ApiHeader({
  name: 'X-Idempotency-Key',
  required: false,
  description: 'Caller-supplied dedup key; derived from payload if omitted',
})
@ApiHeader({
  name: 'X-Signature',
  required: false,
  description:
    'HMAC-SHA256 of the raw body, required when a provider secret is configured',
})
@UseGuards(BrandContextGuard)
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly callbacks: ProcessCallbackService) {}

  @Post('psp/:provider')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Receive a PSP (Payment Service Provider) callback',
  })
  @ApiOkResponse({
    schema: { example: { received: true, eventId: 'uuid', duplicate: false } },
  })
  handlePsp(
    @Param('provider') provider: string,
    // validated for shape; the full payload is parsed from the raw body
    @Body() _body: CallbackPayloadDto,
    @Headers() headers: Record<string, string>,
    @Req() req: RawBodyRequest<Request>,
    @BrandId() brandId: string,
    @CorrelationId() correlationId: string,
  ) {
    return this.ingest(
      ProviderType.PSP,
      provider,
      headers,
      req.rawBody,
      brandId,
      correlationId,
    );
  }

  @Post('gsp/:provider')
  @HttpCode(200)
  @ApiOperation({ summary: 'Receive a GSP (Game Service Provider) callback' })
  @ApiOkResponse({
    schema: { example: { received: true, eventId: 'uuid', duplicate: false } },
  })
  handleGsp(
    @Param('provider') provider: string,
    @Body() _body: CallbackPayloadDto,
    @Headers() headers: Record<string, string>,
    @Req() req: RawBodyRequest<Request>,
    @BrandId() brandId: string,
    @CorrelationId() correlationId: string,
  ) {
    return this.ingest(
      ProviderType.GSP,
      provider,
      headers,
      req.rawBody,
      brandId,
      correlationId,
    );
  }

  private async ingest(
    providerType: ProviderType,
    provider: string,
    headers: Record<string, string>,
    rawBody: Buffer | undefined,
    brandId: string,
    correlationId: string,
  ) {
    const result: PersistedCallback = await this.callbacks.ingest({
      providerType,
      provider,
      brandId,
      correlationId,
      signature: headers['x-signature'] ?? null,
      idempotencyKeyHeader: headers['x-idempotency-key'] ?? null,
      rawBody: rawBody?.toString('utf8') ?? null,
      headers,
    });

    return {
      received: true,
      eventId: result.eventId,
      duplicate: result.duplicate,
    };
  }
}
