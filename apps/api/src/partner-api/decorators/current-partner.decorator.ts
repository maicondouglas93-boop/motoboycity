import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthenticatedPartnerContext, PartnerHttpRequest } from '../partner-api.types';

export const CurrentPartner = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedPartnerContext => {
    const request = ctx.switchToHttp().getRequest<PartnerHttpRequest>();
    if (!request.partner) {
      throw new Error('CurrentPartner usado em rota sem PartnerApiKeyGuard.');
    }
    return request.partner;
  },
);
