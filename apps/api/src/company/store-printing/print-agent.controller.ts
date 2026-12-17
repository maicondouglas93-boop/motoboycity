import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type {
  IdentidadeAgenteImpressao,
  JobImpressaoLoja,
  JobImpressaoParaAgente,
} from '@motoboycity/types';
import {
  printAgentFailJobSchema,
  printAgentHeartbeatSchema,
  type PrintAgentFailJobPayload,
  type PrintAgentHeartbeatPayload,
} from '@motoboycity/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  CurrentPrintAgent,
  StorePrintAgentGuard,
  type AuthenticatedPrintAgent,
} from './store-print-agent.guard';
import { StorePrintingService } from './store-printing.service';

@Controller('print-agent/v1')
@Throttle({ default: { limit: 120, ttl: 60_000 } })
@UseGuards(StorePrintAgentGuard)
export class PrintAgentController {
  constructor(private readonly storePrintingService: StorePrintingService) {}

  @Get('me')
  @Header('Cache-Control', 'no-store')
  me(@CurrentPrintAgent() agent: AuthenticatedPrintAgent): Promise<IdentidadeAgenteImpressao> {
    return this.storePrintingService.agentMe(agent);
  }

  @Post('heartbeat')
  @HttpCode(200)
  heartbeat(
    @CurrentPrintAgent() agent: AuthenticatedPrintAgent,
    @Body(new ZodValidationPipe(printAgentHeartbeatSchema)) body: PrintAgentHeartbeatPayload,
  ): Promise<{ ok: true; serverTime: string }> {
    return this.storePrintingService.agentHeartbeat(agent, body);
  }

  @Get('jobs/pending')
  @Header('Cache-Control', 'no-store')
  listPending(
    @CurrentPrintAgent() agent: AuthenticatedPrintAgent,
  ): Promise<JobImpressaoParaAgente[]> {
    return this.storePrintingService.listPendingJobsForAgent(agent);
  }

  @Post('jobs/:id/claim')
  @HttpCode(200)
  claim(
    @CurrentPrintAgent() agent: AuthenticatedPrintAgent,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<JobImpressaoParaAgente> {
    return this.storePrintingService.claimJobForAgent(agent, id);
  }

  @Post('jobs/:id/ack')
  @HttpCode(200)
  ack(
    @CurrentPrintAgent() agent: AuthenticatedPrintAgent,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<JobImpressaoLoja> {
    return this.storePrintingService.ackJobForAgent(agent, id);
  }

  @Post('jobs/:id/fail')
  @HttpCode(200)
  fail(
    @CurrentPrintAgent() agent: AuthenticatedPrintAgent,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(printAgentFailJobSchema)) body: PrintAgentFailJobPayload,
  ): Promise<JobImpressaoLoja> {
    return this.storePrintingService.failJobForAgent(agent, id, body);
  }
}
