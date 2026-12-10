import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { Injectable, Logger, type CallHandler, type ExecutionContext } from '@nestjs/common';
import type { NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';

const MAX_WINDOW_MS = 15 * 60_000;
const MAX_ADDRESSES = 16;
const MAX_HEADER_LENGTH = 768;
const FINAL_PROBE = 24;
const TOKEN_FORMAT = /^[a-f0-9]{64}$/;
const CASE_FORMAT = /^[1-9]\d?$/;

type ProbeRequest = Request & { user?: { id: string; type: string } };

function readConfig() {
  const adminId = process.env['PROXY_DIAGNOSTIC_ADMIN_ID'];
  const token = process.env['PROXY_DIAGNOSTIC_TOKEN'];
  const end = process.env['PROXY_DIAGNOSTIC_EXPIRES_AT'];
  if (
    !adminId ||
    !token ||
    !TOKEN_FORMAT.test(token) ||
    !end ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(end)
  ) {
    return null;
  }
  const expiresAt = Date.parse(end);
  const remaining = expiresAt - Date.now();
  if (!(remaining > 0 && remaining <= MAX_WINDOW_MS)) return null;

  return { adminId, token: Buffer.from(token, 'hex'), expiresAt };
}

function ipLiteral(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && /^[\da-f:.]+$/i.test(trimmed) && isIP(trimmed) ? trimmed : null;
}

function forwardedAddresses(value: string | string[] | undefined): Array<string | null> | null {
  if (value === undefined) return [];
  if (typeof value !== 'string' || value.length > MAX_HEADER_LENGTH) return null;
  const entries = value.split(',');
  return entries.length <= MAX_ADDRESSES ? entries.map(ipLiteral) : null;
}

@Injectable()
export class ProxyDiagnosticsInterceptor implements NestInterceptor {
  private readonly logger = new Logger(ProxyDiagnosticsInterceptor.name);
  private readonly config = readConfig();
  private readonly recorded = new Set<number>();

  intercept(context: ExecutionContext, next: CallHandler) {
    const config = this.config;
    if (config && Date.now() < config.expiresAt && !this.recorded.has(FINAL_PROBE)) {
      try {
        this.recordProbe(context.switchToHttp().getRequest<ProbeRequest>(), config);
      } catch {
        // Uma falha de diagnóstico não interfere na resposta da rota.
      }
    }
    return next.handle();
  }

  private recordProbe(request: ProbeRequest, config: NonNullable<ReturnType<typeof readConfig>>) {
    if (request.user?.type !== 'ADMIN' || request.user.id !== config.adminId) return;

    const token = request.headers['x-proxy-diagnostic'];
    const probe = request.headers['x-proxy-diagnostic-case'];
    if (
      typeof token !== 'string' ||
      !TOKEN_FORMAT.test(token) ||
      !timingSafeEqual(Buffer.from(token, 'hex'), config.token) ||
      typeof probe !== 'string' ||
      !CASE_FORMAT.test(probe)
    ) {
      return;
    }

    const probeNumber = Number(probe);
    // A última sonda autorizada encerra a coleta neste processo.
    if (probeNumber > FINAL_PROBE || this.recorded.has(probeNumber)) return;
    this.recorded.add(probeNumber);
    this.logger.log(
      JSON.stringify({
        kind: 'proxy_diagnostic',
        probe: probeNumber,
        remoteAddress: ipLiteral(request.socket.remoteAddress),
        xForwardedFor: forwardedAddresses(request.headers['x-forwarded-for']),
        expressIp: ipLiteral(request.ip),
        expressIps: request.ips.length <= MAX_ADDRESSES ? request.ips.map(ipLiteral) : null,
      }),
    );
  }
}
