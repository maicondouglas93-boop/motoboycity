import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AdminPlatformSettingsService } from '../admin/platform-settings/admin-platform-settings.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  calculatePricing,
  ReturnNotSupportedError,
  type PricingCalculatorResult,
} from './pricing-calculator';
import { isSurchargeActiveAt } from './surcharge-window';
import { RainWeatherService } from '../weather/rain-weather.service';

export interface PricingQuoteInput {
  /** Empresa dona do pedido, usada para resolver uma tabela personalizada. */
  companyId: string;
  /**
   * Região da EMPRESA dona do pedido (`Company.regionId`), obrigatória.
   *
   * Antes o preço resolvia a região sozinho, com `findFirst({ active: true })` — a
   * primeira região ativa numa ordem que o banco não garante. Com uma praça só isso
   * acertava por acidente; na segunda, uma empresa passaria a ser cobrada pela tabela
   * de outra cidade, sem erro nenhum aparecendo.
   *
   * Por isso o parâmetro é exigido em vez de opcional com fallback: quem cota precisa
   * dizer de qual praça está falando, e não existe caminho silencioso de volta ao
   * palpite.
   */
  regionId: string;
  serviceTypeId: string;
  distanceKm: number;
  requiresReturn: boolean;
  /**
   * Instante usado para decidir quais taxas adicionais estao valendo. Existe
   * como parametro, e nao `new Date()` la dentro, para o calculo ser
   * reproduzivel — recalcular uma entrega antiga precisa reaplicar a taxa que
   * valia naquela hora, nao a de agora.
   */
  at?: Date;
}

export interface PricingAssertPriceableInput {
  companyId: string;
  regionId: string;
  serviceTypeId: string;
  requiresReturn: boolean;
}

@Injectable()
export class PricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly platformSettingsService: AdminPlatformSettingsService,
    private readonly rainWeather: RainWeatherService,
  ) {}

  async quote(input: PricingQuoteInput): Promise<PricingCalculatorResult> {
    const { region, pricingTable, driverCommissionPercentage } =
      await this.resolvePricingContext(input);

    const surcharge = await this.resolveSurcharge(region.id, input.at ?? new Date());

    return calculatePricing({
      distanceKm: input.distanceKm,
      baseFee: Number(pricingTable.baseFee),
      includedDistanceKm: Number(pricingTable.includedDistanceKm),
      perKmFee: Number(pricingTable.perKmFee),
      minimumFee: pricingTable.minimumFee === null ? null : Number(pricingTable.minimumFee),
      returnFee: pricingTable.returnFee === null ? null : Number(pricingTable.returnFee),
      requiresReturn: input.requiresReturn,
      driverCommissionPercentage,
      surcharge,
    });
  }

  /**
   * Garante antes da criação que a entrega poderá ser precificada pela regra real do sistema,
   * tanto no Modo A quanto no Modo B (em que o preço só será calculado na conclusão pelo GPS).
   */
  async assertPriceable(input: PricingAssertPriceableInput): Promise<void> {
    const serviceType = await this.prisma.serviceType.findFirst({
      where: { id: input.serviceTypeId, active: true },
      select: { id: true },
    });
    if (!serviceType) {
      throw new UnprocessableEntityException(
        'A modalidade de entrega selecionada não existe ou está inativa.',
      );
    }

    const { pricingTable } = await this.resolvePricingContext(input);

    if (
      input.requiresReturn &&
      (pricingTable.returnFee === null || pricingTable.returnFee === undefined)
    ) {
      throw new ReturnNotSupportedError();
    }
  }

  private async resolvePricingContext(input: {
    companyId: string;
    regionId: string;
    serviceTypeId: string;
  }) {
    // A região vem de quem cota e é conferida aqui. Uma praça desativada precisa
    // interromper a cotação com mensagem própria: cair para outra região seria cobrar
    // o cliente por uma tabela que não é a dele.
    const region = await this.prisma.region.findFirst({
      where: { id: input.regionId, active: true },
    });
    if (!region) {
      throw new ConflictException(
        'A região desta empresa não está ativa. Contate o suporte antes de criar pedidos.',
      );
    }

    const companyPricingTable = await this.prisma.pricingTable.findFirst({
      where: {
        regionId: region.id,
        serviceTypeId: input.serviceTypeId,
        companyId: input.companyId,
        active: true,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const pricingTable =
      companyPricingTable ??
      (await this.prisma.pricingTable.findFirst({
        where: {
          regionId: region.id,
          serviceTypeId: input.serviceTypeId,
          companyId: null,
          active: true,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }));
    if (!pricingTable) {
      throw new NotFoundException(
        'Nenhuma tabela de preços ativa para esta empresa ou para sua região.',
      );
    }

    let driverCommissionPercentage: number;
    if (
      pricingTable.companyId !== null &&
      pricingTable.companyId !== undefined &&
      pricingTable.driverCommissionPercentage !== null &&
      pricingTable.driverCommissionPercentage !== undefined
    ) {
      driverCommissionPercentage = Number(pricingTable.driverCommissionPercentage);
    } else {
      const settings = await this.platformSettingsService.get();
      if (settings.driverCommissionPercentage === null) {
        throw new ConflictException(
          'A divisão entregador/plataforma ainda não foi configurada pelo admin.',
        );
      }
      driverCommissionPercentage = settings.driverCommissionPercentage;
    }

    if (
      !Number.isFinite(driverCommissionPercentage) ||
      driverCommissionPercentage < 0 ||
      driverCommissionPercentage > 100
    ) {
      throw new ConflictException('A divisão entregador/plataforma configurada é inválida.');
    }

    const includedDistanceKm = Number(pricingTable.includedDistanceKm);
    if (!Number.isFinite(includedDistanceKm) || includedDistanceKm < 0) {
      throw new ConflictException('A distância incluída da tabela de preços é inválida.');
    }

    return {
      region,
      pricingTable,
      driverCommissionPercentage,
    };
  }

  /**
   * Qual taxa adicional esta valendo agora — no maximo UMA.
   *
   * Somar taxas seria a decisao perigosa: numa sexta feriado chovendo, tres
   * regras se empilhariam e o cliente pagaria um acrescimo que ninguem
   * configurou de proposito. Com uma so, o pior caso e a taxa mais recente,
   * que e um numero que o admin escolheu.
   *
   * O criterio de desempate e a criacao mais recente: e o que o admin acabou
   * de mexer, e a tela mostra qual esta valendo para nao virar surpresa.
   */
  private async resolveSurcharge(
    regionId: string,
    at: Date,
  ): Promise<{
    label: string;
    type: 'PERCENTAGE' | 'FIXED';
    value: number;
    driverSharePercentage: number;
  } | null> {
    const candidates = await this.prisma.surcharge.findMany({
      where: { regionId, active: true },
      include: { schedules: true },
      orderBy: { createdAt: 'desc' },
    });

    const vigente = candidates.find((surcharge) =>
      isSurchargeActiveAt(
        {
          active: surcharge.active,
          manuallyActive: surcharge.manuallyActive,
          automaticRainEnabled: surcharge.automaticRainEnabled,
          weatherActive: this.rainWeather.forSurcharge(surcharge.id, at)?.activeNow ?? false,
          schedules: surcharge.schedules,
        },
        at,
      ),
    );
    if (!vigente) return null;

    return {
      label: vigente.name,
      type: vigente.type,
      value: Number(vigente.value),
      driverSharePercentage: Number(vigente.driverSharePercentage),
    };
  }
}
