import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import {
  extractStorePrintKeyPrefix,
  verifyStorePrintAgentKeyHash,
} from './store-print-key.util';

export interface AuthenticatedPrintAgent {
  id: string;
  companyId: string;
  keyPrefix: string;
  name: string;
}

export interface PrintAgentRequest extends Request {
  printAgent?: AuthenticatedPrintAgent;
}

export const CurrentPrintAgent = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedPrintAgent => {
    const req = ctx.switchToHttp().getRequest<PrintAgentRequest>();
    if (!req.printAgent) {
      throw new UnauthorizedException('Credencial do programa de impressão ausente.');
    }
    return req.printAgent;
  },
);

function extractRawKey(request: Request): string | null {
  const headerKey = request.headers['x-print-agent-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) {
    return headerKey.trim();
  }
  const authorization = request.headers.authorization;
  if (typeof authorization === 'string' && authorization.startsWith('Bearer ')) {
    const token = authorization.slice('Bearer '.length).trim();
    if (token) return token;
  }
  return null;
}

@Injectable()
export class StorePrintAgentGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<PrintAgentRequest>();
    const rawKey = extractRawKey(request);
    if (!rawKey) {
      throw new UnauthorizedException('Informe a chave do programa de impressão.');
    }

    const prefix = extractStorePrintKeyPrefix(rawKey);
    if (!prefix) {
      throw new UnauthorizedException('Chave do programa de impressão inválida.');
    }

    const agent = await this.prisma.storePrintAgent.findUnique({
      where: { keyPrefix: prefix },
      select: {
        id: true,
        companyId: true,
        name: true,
        keyPrefix: true,
        keyHash: true,
        status: true,
        company: { select: { status: true } },
      },
    });

    if (
      !agent ||
      agent.status !== 'ACTIVE' ||
      !verifyStorePrintAgentKeyHash(rawKey, agent.keyHash)
    ) {
      throw new UnauthorizedException('Chave do programa de impressão inválida ou revogada.');
    }

    if (agent.company.status !== 'ACTIVE') {
      throw new ForbiddenException('A empresa não está ativa para receber impressões.');
    }

    request.printAgent = {
      id: agent.id,
      companyId: agent.companyId,
      keyPrefix: agent.keyPrefix,
      name: agent.name,
    };
    return true;
  }
}
