import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

// Reads the brandId that BrandContextGuard validated and attached.
export const BrandId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const request = ctx
      .switchToHttp()
      .getRequest<Request & { brandId?: string }>();
    return request.brandId as string;
  },
);
