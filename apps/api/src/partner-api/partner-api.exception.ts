import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PartnerApiErrorBody, PartnerApiErrorDetail } from '@motoboycity/types';
import type { PartnerHttpResponse } from './partner-api.types';

export interface PartnerApiExceptionOptions {
  status: HttpStatus;
  code: string;
  message: string;
  retryable?: boolean;
  details?: PartnerApiErrorDetail[];
}

export class PartnerApiException extends HttpException {
  readonly code: string;
  readonly retryable: boolean;
  readonly details?: PartnerApiErrorDetail[];

  constructor(options: PartnerApiExceptionOptions) {
    super(
      {
        code: options.code,
        message: options.message,
        retryable: options.retryable ?? false,
        ...(options.details ? { details: options.details } : {}),
      },
      options.status,
    );
    this.code = options.code;
    this.retryable = options.retryable ?? false;
    this.details = options.details;
  }
}

const DEFAULT_CODE_BY_STATUS: Partial<Record<number, string>> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'UNPROCESSABLE_ENTITY',
  429: 'RATE_LIMIT_EXCEEDED',
  503: 'SERVICE_UNAVAILABLE',
};

function readHeaderString(
  value: number | string | string[] | undefined,
): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (Array.isArray(value) && typeof value[0] === 'string' && value[0].trim()) {
    return value[0].trim();
  }
  return null;
}

function extractIssues(raw: Record<string, unknown>): PartnerApiErrorDetail[] | undefined {
  if (!Array.isArray(raw['issues'])) return undefined;
  const details: PartnerApiErrorDetail[] = [];
  for (const item of raw['issues']) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    const message = typeof record['message'] === 'string' ? record['message'] : null;
    if (!message) continue;
    const path = typeof record['path'] === 'string' && record['path'] ? record['path'] : undefined;
    details.push(path ? { field: path, message } : { message });
  }
  return details.length > 0 ? details : undefined;
}

@Catch()
export class PartnerExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PartnerExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<PartnerHttpResponse>();

    let requestId = readHeaderString(response.getHeader?.('X-Request-Id'));
    if (!requestId) {
      requestId = randomUUID();
      response.setHeader?.('X-Request-Id', requestId);
    }

    if (exception instanceof PartnerApiException) {
      const body: PartnerApiErrorBody = {
        error: {
          code: exception.code,
          message: exception.message,
          retryable: exception.retryable,
          ...(exception.details ? { details: exception.details } : {}),
          requestId,
        },
      };
      response.status(exception.getStatus()).json(body);
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const raw = exception.getResponse();
      const record =
        typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : null;
      const details = record ? extractIssues(record) : undefined;
      const code =
        details !== undefined
          ? 'VALIDATION_ERROR'
          : typeof record?.['code'] === 'string'
            ? record['code']
            : (DEFAULT_CODE_BY_STATUS[status] ?? 'HTTP_ERROR');
      const message =
        typeof record?.['message'] === 'string'
          ? record['message']
          : typeof raw === 'string'
            ? raw
            : 'Não foi possível processar a requisição.';

      const body: PartnerApiErrorBody = {
        error: {
          code,
          message,
          retryable: status === 429 || status === 503,
          ...(details ? { details } : {}),
          requestId,
        },
      };
      response.status(status).json(body);
      return;
    }

    this.logger.error(
      `Erro interno nao tratado na Partner API (requestId=${requestId}, type=${
        exception instanceof Error ? exception.name : 'UnknownError'
      }).`,
    );
    const body: PartnerApiErrorBody = {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Erro interno ao processar a requisição.',
        retryable: false,
        requestId,
      },
    };
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json(body);
  }
}
