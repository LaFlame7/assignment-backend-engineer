import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const raw =
      exception instanceof HttpException
        ? exception.getResponse()
        : 'Internal server error';

    const { message, error } = this.normalize(raw);
    const correlationId = request.headers['x-correlation-id'] as string;
    const text = Array.isArray(message) ? message.join(', ') : message;
    const line = `[${correlationId}] ${request.method} ${request.url} ${status} ${text}`;

    // Only 5xx is a server fault worth a stack trace; 4xx is the caller's problem.
    if (status >= 500) {
      this.logger.error(
        line,
        exception instanceof Error ? exception.stack : undefined,
      );
    } else {
      this.logger.warn(line);
    }

    response.status(status).json({
      statusCode: status,
      message,
      error,
      correlationId,
      timestamp: new Date().toISOString(),
      path: request.url,
    });
  }

  private normalize(raw: string | object): {
    message: string | string[];
    error?: string;
  } {
    if (typeof raw === 'string') return { message: raw };
    const obj = raw as Record<string, unknown>;
    return {
      message: (obj['message'] as string | string[]) ?? 'Error',
      error: obj['error'] as string | undefined,
    };
  }
}
