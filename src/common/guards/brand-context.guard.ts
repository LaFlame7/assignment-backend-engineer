import {
  Injectable,
  CanActivate,
  ExecutionContext,
  BadRequestException,
} from '@nestjs/common';
import type { Request } from 'express';

// Validates the X-Brand-Id header and pins it to the request so handlers and
// the @BrandId() decorator can scope queries by tenant.
@Injectable()
export class BrandContextGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const raw = request.headers['x-brand-id'];
    const brandId = (Array.isArray(raw) ? raw[0] : raw)?.trim();

    if (!brandId) {
      throw new BadRequestException('X-Brand-Id header is required');
    }
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(brandId)) {
      throw new BadRequestException('X-Brand-Id has an invalid format');
    }

    (request as Request & { brandId: string }).brandId = brandId;
    return true;
  }
}
