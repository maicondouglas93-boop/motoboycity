import { SetMetadata } from '@nestjs/common';
import type { PartnerApiScope } from '@motoboycity/types';
import { PARTNER_SCOPES_METADATA_KEY } from '../partner-api.constants';

export const PartnerScopes = (...scopes: PartnerApiScope[]) =>
  SetMetadata(PARTNER_SCOPES_METADATA_KEY, scopes);
