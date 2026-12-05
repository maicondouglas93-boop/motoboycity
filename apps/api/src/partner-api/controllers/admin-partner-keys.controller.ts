import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import type {
  CreatePartnerApiKeyResult,
  PartnerApiKeyItem,
  RotatePartnerApiKeyResult,
} from '@motoboycity/types';
import {
  createPartnerApiKeySchema,
  revokePartnerApiKeySchema,
  rotatePartnerApiKeySchema,
  type CreatePartnerApiKeyPayload,
  type RevokePartnerApiKeyPayload,
  type RotatePartnerApiKeyPayload,
} from '@motoboycity/validation';
import type { User } from '@prisma/client';
import { AdminOnlyGuard } from '../../auth/admin-only.guard';
import { CurrentUser } from '../../auth/current-user.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { PartnerApiKeysService } from '../services/partner-api-keys.service';

@Controller('admin/companies/:companyId/partner-keys')
@UseGuards(JwtAuthGuard, AdminOnlyGuard)
export class AdminPartnerKeysController {
  private readonly logger = new Logger(AdminPartnerKeysController.name);

  constructor(private readonly partnerApiKeysService: PartnerApiKeysService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Body(new ZodValidationPipe(createPartnerApiKeySchema)) body: CreatePartnerApiKeyPayload,
    @CurrentUser() admin: User,
  ): Promise<CreatePartnerApiKeyResult> {
    const result = await this.partnerApiKeysService.createForCompany(companyId, body, admin.id);
    this.logger.log(
      `Admin ${admin.id} emitiu credencial Partner API (${result.key.keyPrefix}) para empresa ${companyId}.`,
    );
    return result;
  }

  @Get()
  list(@Param('companyId', new ParseUUIDPipe()) companyId: string): Promise<PartnerApiKeyItem[]> {
    return this.partnerApiKeysService.listForCompany(companyId);
  }

  @Patch(':keyId/revoke')
  async revoke(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('keyId', new ParseUUIDPipe()) keyId: string,
    @Body(new ZodValidationPipe(revokePartnerApiKeySchema)) body: RevokePartnerApiKeyPayload,
    @CurrentUser() admin: User,
  ): Promise<PartnerApiKeyItem> {
    const result = await this.partnerApiKeysService.revokeForCompany(
      companyId,
      keyId,
      body,
      admin.id,
    );
    this.logger.warn(
      `Admin ${admin.id} revogou credencial Partner API (${result.keyPrefix}) da empresa ${companyId}.`,
    );
    return result;
  }

  @Post(':keyId/rotate')
  @HttpCode(HttpStatus.OK)
  async rotate(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('keyId', new ParseUUIDPipe()) keyId: string,
    @Body(new ZodValidationPipe(rotatePartnerApiKeySchema)) body: RotatePartnerApiKeyPayload,
    @CurrentUser() admin: User,
  ): Promise<RotatePartnerApiKeyResult> {
    const result = await this.partnerApiKeysService.rotateForCompany(
      companyId,
      keyId,
      body,
      admin.id,
    );
    this.logger.warn(
      `Admin ${admin.id} rotacionou credencial Partner API (${result.revokedKeyId} -> ${result.key.keyPrefix}) da empresa ${companyId}.`,
    );
    return result;
  }
}
