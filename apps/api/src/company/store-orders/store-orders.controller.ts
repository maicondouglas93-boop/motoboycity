import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import type { CatalogoDoPedidoAvulso, JobImpressaoLoja, PedidoDaLoja } from '@motoboycity/types';
import {
  storeManualOrderSchema,
  storeManualPrintSchema,
  storeOrderCancelSchema,
  storeOrderStageSchema,
  webPushSubscriptionSchema,
  webPushUnsubscribeSchema,
  type StoreManualPrintPayload,
  type StoreOrderCancelPayload,
  type StoreManualOrderPayload,
  type StoreOrderStagePayload,
  type WebPushSubscriptionPayload,
  type WebPushUnsubscribePayload,
} from '@motoboycity/validation';
import type { User } from '@prisma/client';
import { CompanyOnlyGuard } from '../../auth/company-only.guard';
import { CurrentUser } from '../../auth/current-user.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { StoreOrdersService } from './store-orders.service';

/** Os pedidos da loja online, no painel da empresa: a fila de Vendas e o que fazer com cada um. */
@Controller('company/store/orders')
@UseGuards(JwtAuthGuard, CompanyOnlyGuard)
export class StoreOrdersController {
  constructor(private readonly storeOrdersService: StoreOrdersService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  vendas(@CurrentUser() user: User): Promise<PedidoDaLoja[]> {
    return this.storeOrdersService.vendas(user);
  }

  @Get('manual-catalog')
  @Header('Cache-Control', 'no-store')
  catalogoAvulso(@CurrentUser() user: User): Promise<CatalogoDoPedidoAvulso> {
    return this.storeOrdersService.catalogoAvulso(user);
  }

  @Post('manual')
  criarAvulso(
    @CurrentUser() user: User,
    @Body(new ZodValidationPipe(storeManualOrderSchema)) body: StoreManualOrderPayload,
  ): Promise<PedidoDaLoja> {
    return this.storeOrdersService.criarAvulso(user, body);
  }

  /** O painel deste aparelho passa a receber os avisos da loja com ele fechado. */
  @Put('push-subscription')
  @HttpCode(204)
  async inscrever(
    @CurrentUser() user: User,
    @Body(new ZodValidationPipe(webPushSubscriptionSchema)) inscricao: WebPushSubscriptionPayload,
  ): Promise<void> {
    await this.storeOrdersService.inscreverAvisosDaLoja(user, inscricao);
  }

  @Delete('push-subscription')
  @HttpCode(204)
  async cancelarInscricao(
    @CurrentUser() user: User,
    @Body(new ZodValidationPipe(webPushUnsubscribeSchema)) { endpoint }: WebPushUnsubscribePayload,
  ): Promise<void> {
    await this.storeOrdersService.cancelarAvisosDaLoja(user, endpoint);
  }

  @Put(':id/stage')
  avancar(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(storeOrderStageSchema)) body: StoreOrderStagePayload,
  ): Promise<PedidoDaLoja> {
    return this.storeOrdersService.avancarEtapa(user, id, body);
  }

  @Post(':id/cancel')
  cancelar(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(storeOrderCancelSchema)) body: StoreOrderCancelPayload,
  ): Promise<PedidoDaLoja> {
    return this.storeOrdersService.cancelar(user, id, body.motivo);
  }

  @Post(':id/call-motoboycity')
  chamarMotoboy(@CurrentUser() user: User, @Param('id') id: string): Promise<PedidoDaLoja> {
    return this.storeOrdersService.chamarMotoboy(user, id);
  }

  /** A corrida não nasceu, ou a central a cancelou: chama o motoboy de novo. */
  @Post(':id/ride')
  chamarDeNovo(@CurrentUser() user: User, @Param('id') id: string): Promise<PedidoDaLoja> {
    return this.storeOrdersService.chamarDeNovo(user, id);
  }

  /**
   * A loja conferiu o comprovante do Pix direto e confirma o pagamento. Repetir a
   * confirmação não muda nada.
   */
  @Post(':id/confirm-pix')
  confirmarPixDireto(@CurrentUser() user: User, @Param('id') id: string): Promise<PedidoDaLoja> {
    return this.storeOrdersService.confirmarPixDireto(user, id);
  }

  /** O pedido que o MOTOboyCity não vai levar passa ao entregador da loja. */
  @Post(':id/own-courier')
  entregarComALoja(@CurrentUser() user: User, @Param('id') id: string): Promise<PedidoDaLoja> {
    return this.storeOrdersService.entregarComALoja(user, id);
  }

  /** Enfileira (ou reimprime) a comanda deste pedido no programa Windows da loja. */
  @Post(':id/print')
  imprimirNaImpressora(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(storeManualPrintSchema)) body: StoreManualPrintPayload,
  ): Promise<JobImpressaoLoja> {
    return this.storeOrdersService.enfileirarImpressaoManual(user, id, body?.copies);
  }
}
