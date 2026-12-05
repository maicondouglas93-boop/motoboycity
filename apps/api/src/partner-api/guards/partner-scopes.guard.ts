import {
  HttpStatus,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PartnerApiScope } from '@motoboycity/types';
import { PARTNER_SCOPES_METADATA_KEY } from '../partner-api.constants';
import { PartnerApiException } from '../partner-api.exception';
import type { PartnerHttpRequest } from '../partner-api.types';

@Injectable()
export class PartnerScopesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredScopes = this.reflector.getAllAndOverride<PartnerApiScope[] | undefined>(
      PARTNER_SCOPES_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredScopes || requiredScopes.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<PartnerHttpRequest>();
    const partner = request.partner;
    if (!partner) {
      throw new PartnerApiException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'UNAUTHORIZED',
        message: 'Credencial de parceiro não autenticada.',
      });
    }

    const hasAll = requiredScopes.every((scope) => partner.scopes.includes(scope));
    if (!hasAll) {
      throw new PartnerApiException({
        status: HttpStatus.FORBIDDEN,
        code: 'INSUFFICIENT_SCOPE',
        message: 'Esta credencial não possui permissão (escopo) para esta operação.',
      });
    }

    return true;
  }
}
