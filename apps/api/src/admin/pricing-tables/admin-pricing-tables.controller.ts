import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  createPricingTableSchema,
  listPricingTablesQuerySchema,
  updatePricingTableSchema,
  type CreatePricingTablePayload,
  type ListPricingTablesQuery,
  type UpdatePricingTablePayload,
} from '@motoboycity/validation';
import type { PricingTableItem } from '@motoboycity/types';
import type { User } from '@prisma/client';
import { AdminOnlyGuard } from '../../auth/admin-only.guard';
import { CurrentUser } from '../../auth/current-user.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AdminPricingTablesService } from './admin-pricing-tables.service';

@Controller('admin/pricing-tables')
@UseGuards(JwtAuthGuard, AdminOnlyGuard)
export class AdminPricingTablesController {
  constructor(private readonly adminPricingTablesService: AdminPricingTablesService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listPricingTablesQuerySchema)) query: ListPricingTablesQuery,
  ): Promise<PricingTableItem[]> {
    return this.adminPricingTablesService.list(query);
  }

  @Post()
  create(
    @Body(new ZodValidationPipe(createPricingTableSchema)) body: CreatePricingTablePayload,
    @CurrentUser() admin: User,
  ): Promise<PricingTableItem> {
    return this.adminPricingTablesService.create(body, admin.id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updatePricingTableSchema)) body: UpdatePricingTablePayload,
    @CurrentUser() admin: User,
  ): Promise<PricingTableItem> {
    return this.adminPricingTablesService.update(id, body, admin.id);
  }

  @Patch(':id/deactivate')
  deactivate(@Param('id') id: string, @CurrentUser() admin: User): Promise<PricingTableItem> {
    return this.adminPricingTablesService.deactivate(id, admin.id);
  }

  /** Sem esta rota, desativar era um caminho sem volta. */
  @Patch(':id/reactivate')
  reactivate(@Param('id') id: string, @CurrentUser() admin: User): Promise<PricingTableItem> {
    return this.adminPricingTablesService.reactivate(id, admin.id);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string, @CurrentUser() admin: User): Promise<void> {
    return this.adminPricingTablesService.remove(id, admin.id);
  }
}
