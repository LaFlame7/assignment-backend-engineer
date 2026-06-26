import { IsOptional, IsObject, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

// Providers send varied shapes, so all fields are optional. The first few are
// the ones we read to derive an idempotency key when no header is supplied.
export class CallbackPayloadDto {
  @ApiProperty({ required: false, example: 'evt_123' })
  @IsOptional()
  @IsString()
  eventId?: string;

  @ApiProperty({ required: false, example: 'txn_456' })
  @IsOptional()
  @IsString()
  transactionId?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  id?: string;

  @ApiProperty({ required: false, example: 'payment.completed' })
  @IsOptional()
  @IsString()
  eventType?: string;

  @ApiProperty({ required: false, type: Object })
  @IsOptional()
  @IsObject()
  data?: Record<string, unknown>;
}
