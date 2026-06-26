import { Injectable, Logger } from '@nestjs/common';

export interface LogContext {
  correlationId?: string;
  brandId?: string;
  provider?: string;
  [key: string]: unknown;
}

type Level = 'info' | 'warn' | 'error' | 'debug';

@Injectable()
export class AppLogger {
  private readonly logger = new Logger(AppLogger.name);

  info(message: string, ctx?: LogContext) {
    this.write('info', message, ctx);
  }

  warn(message: string, ctx?: LogContext) {
    this.write('warn', message, ctx);
  }

  error(message: string, ctx?: LogContext) {
    this.write('error', message, ctx);
  }

  debug(message: string, ctx?: LogContext) {
    this.write('debug', message, ctx);
  }

  private write(level: Level, message: string, ctx?: LogContext) {
    const payload =
      ctx && Object.keys(ctx).length
        ? `${message} ${JSON.stringify(ctx)}`
        : message;

    // NestJS Logger calls the "info" level "log".
    this.logger[level === 'info' ? 'log' : level](payload);
  }
}
