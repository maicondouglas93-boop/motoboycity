import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  CustomerPaymentMethod,
  PartnerDeliveryAddress,
  PartnerDeliveryFailureReason,
  PartnerDeliveryListItem,
  PartnerDeliveryListResponse,
  PartnerDeliveryQuote,
  PartnerDeliveryResponse,
  PartnerPricingStatus,
} from '@motoboycity/types';
import {
  partnerIdempotencyKeySchema,
  type CancelPartnerDeliveryPayload,
  type CreatePartnerDeliveryPayload,
  type ListPartnerDeliveriesQuery,
  type QuotePartnerDeliveryPayload,
} from '@motoboycity/validation';
import type { DeliveryStatus } from '@prisma/client';
import { endOfDayInSaoPaulo, startOfDayInSaoPaulo } from '../common/sao-paulo-time';
import {
  DeliveriesService,
  type CompanyDeliveryDetail,
  type DeliveryAddressItem,
} from '../deliveries/deliveries.service';
import { PrismaService } from '../prisma/prisma.service';
import { PartnerApiException } from './partner-api.exception';
import { canonicalJsonStringify, computePartnerCreateRequestHash } from './partner-api-request-hash';
import type { AuthenticatedPartnerContext } from './partner-api.types';
import { PartnerQuoteTokenService } from './partner-quote-token.service';

interface PartnerLinkLookupRow {
  deliveryId: string;
  partnerSystem: string;
  externalOrderId: string;
  idempotencyKey: string | null;
  requestHash: string;
}

interface PartnerListDeliveryRow {
  id: string;
  displayNumber: number;
  externalOrderNumber: string | null;
  status: DeliveryStatus;
  serviceTypeId: string;
  serviceType: { id: string; name: string };
  destinationKnownAtCreation: boolean;
  distanceKm: { toString(): string } | null;
  totalValue: { toString(): string } | null;
  returnValue: { toString(): string } | null;
  surchargeLabel: string | null;
  surchargeValue: { toString(): string } | null;
  paymentMethod: 'BILLED' | 'ONLINE';
  requiresReturn: boolean;
  urgent: boolean;
  recipientName: string | null;
  customerPaymentMethod: CustomerPaymentMethod | null;
  scheduledAt: Date | null;
  statusChangedAt: Date;
  createdAt: Date;
  partnerDeliveryLink: {
    externalOrderId: string;
    partnerSystem: string;
  } | null;
}

export interface PartnerCreateDeliveryResult {
  delivery: PartnerDeliveryResponse;
  replayed: boolean;
}

function resolvePricingStatus(totalValue: number | null): PartnerPricingStatus {
  return totalValue !== null ? 'CALCULATED' : 'PENDING_DELIVERY';
}

function toPartnerDeliveryAddress(
  address: DeliveryAddressItem | undefined | null,
): PartnerDeliveryAddress | null {
  if (!address) return null;
  return {
    street: address.street ?? null,
    number: address.number ?? null,
    complement: address.complement ?? null,
    city: address.city ?? null,
    state: address.state ?? null,
    zip: address.zip ?? null,
    referenceNote: address.referenceNote ?? null,
  };
}

function toPartnerDeliveryListItem(row: PartnerListDeliveryRow): PartnerDeliveryListItem {
  if (!row.partnerDeliveryLink) {
    throw new PartnerApiException({
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_ERROR',
      message: 'Erro interno ao processar a requisição.',
    });
  }

  const totalValue = row.totalValue === null ? null : Number(row.totalValue);

  return {
    id: row.id,
    displayNumber: row.displayNumber,
    externalOrderId: row.partnerDeliveryLink.externalOrderId,
    externalOrderNumber: row.externalOrderNumber,
    partnerSystem: row.partnerDeliveryLink.partnerSystem,
    status: row.status,
    serviceTypeId: row.serviceType.id,
    serviceTypeName: row.serviceType.name,
    destinationKnownAtCreation: row.destinationKnownAtCreation,
    pricingStatus: resolvePricingStatus(totalValue),
    distanceKm: row.distanceKm === null ? null : Number(row.distanceKm),
    totalValue,
    returnValue: row.returnValue === null ? null : Number(row.returnValue),
    surchargeLabel: row.surchargeLabel,
    surchargeValue: row.surchargeValue === null ? null : Number(row.surchargeValue),
    paymentMethod: row.paymentMethod,
    requiresReturn: row.requiresReturn,
    urgent: row.urgent,
    recipientName: row.recipientName,
    customerPaymentMethod: row.customerPaymentMethod,
    scheduledAt: row.scheduledAt ? row.scheduledAt.toISOString() : null,
    statusChangedAt: row.statusChangedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

function toPartnerDeliveryResponse(
  detail: CompanyDeliveryDetail,
  link: { externalOrderId: string; partnerSystem: string },
): PartnerDeliveryResponse {
  const pickupAddress = detail.addresses.find((address) => address.type === 'PICKUP');
  const dropoffAddress = detail.addresses.find((address) => address.type === 'DROPOFF');

  return {
    id: detail.id,
    displayNumber: detail.displayNumber,
    externalOrderId: link.externalOrderId,
    externalOrderNumber: detail.externalOrderNumber,
    partnerSystem: link.partnerSystem,
    status: detail.status,
    serviceTypeId: detail.serviceTypeId,
    serviceTypeName: detail.serviceTypeName,
    destinationKnownAtCreation: detail.destinationKnownAtCreation,
    pricingStatus: resolvePricingStatus(detail.totalValue),
    distanceKm: detail.distanceKm,
    totalValue: detail.totalValue,
    returnValue: detail.returnValue,
    surchargeLabel: detail.surchargeLabel,
    surchargeValue: detail.surchargeValue,
    paymentMethod: detail.paymentMethod,
    requiresReturn: detail.requiresReturn,
    urgent: detail.urgent,
    recipientName: detail.recipientName,
    customerPaymentMethod: detail.customerPaymentMethod,
    scheduledAt: detail.scheduledAt,
    statusChangedAt: detail.statusChangedAt,
    createdAt: detail.createdAt,
    recipientPhone: detail.recipientPhone,
    driverNote: detail.driverNote,
    cashToReturn: detail.cashToReturn,
    failureReason: (detail.failureReason ?? null) as PartnerDeliveryFailureReason | null,
    pickupAddress: toPartnerDeliveryAddress(pickupAddress),
    dropoffAddress: toPartnerDeliveryAddress(dropoffAddress),
    driver: detail.driver ? { name: detail.driver.name } : null,
    statusHistory: detail.statusHistory.map((entry) => ({
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      changedAt: entry.changedAt,
    })),
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

function extractHttpMessageAndCode(exception: HttpException): {
  message: string;
  code?: string;
} {
  const raw = exception.getResponse();
  if (typeof raw === 'string') {
    return { message: raw };
  }
  if (typeof raw === 'object' && raw !== null) {
    const record = raw as Record<string, unknown>;
    const message =
      typeof record['message'] === 'string'
        ? record['message']
        : 'Não foi possível processar a requisição.';
    const code = typeof record['code'] === 'string' ? record['code'] : undefined;
    return { message, code };
  }
  return { message: 'Não foi possível processar a requisição.' };
}

@Injectable()
export class PartnerDeliveriesService {
  private readonly logger = new Logger(PartnerDeliveriesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly deliveriesService: DeliveriesService,
    private readonly quoteTokens: PartnerQuoteTokenService,
  ) {}

  async quote(
    partner: AuthenticatedPartnerContext,
    payload: QuotePartnerDeliveryPayload,
  ): Promise<PartnerDeliveryQuote> {
    const serviceTypeId = this.resolveServiceType(partner, payload.serviceTypeId);
    this.assertFutureSchedule(payload.scheduledAt);

    try {
      const price = await this.deliveriesService.quoteFromPartner({
        companyId: partner.companyId,
        serviceTypeId,
        dropoffAddress: payload.dropoffAddress,
        requiresReturn: payload.requiresReturn,
        scheduledAt: payload.scheduledAt,
      });
      const token = this.quoteTokens.issue(
        price,
        this.quoteContext(partner, payload, serviceTypeId),
      );
      return {
        ...token,
        externalOrderId: payload.externalOrderId,
        serviceTypeId,
        currency: 'BRL',
        distanceKm: price.distanceKm,
        totalValue: price.totalValue,
        returnValue: price.returnValue,
        surchargeLabel: price.surchargeLabel,
        surchargeValue: price.surchargeValue,
      };
    } catch (error) {
      throw this.translateDomainError(error, partner);
    }
  }

  async create(
    partner: AuthenticatedPartnerContext,
    payload: CreatePartnerDeliveryPayload,
    rawIdempotencyKey?: string | string[],
  ): Promise<PartnerCreateDeliveryResult> {
    const idempotencyKey = this.parseIdempotencyKeyHeader(rawIdempotencyKey);
    const serviceTypeId = this.resolveServiceType(partner, payload.serviceTypeId);

    const requestHash = computePartnerCreateRequestHash({
      externalOrderId: payload.externalOrderId,
      serviceTypeId,
      quoteToken: payload.quoteToken,
      destinationKnownAtCreation: payload.destinationKnownAtCreation,
      dropoffAddress: payload.dropoffAddress,
      referenceAddress: payload.referenceAddress,
      recipientName: payload.recipientName,
      recipientPhone: payload.recipientPhone,
      externalOrderNumber: payload.externalOrderNumber,
      driverNote: payload.driverNote,
      customerPaymentMethod: payload.customerPaymentMethod,
      requiresReturn: payload.requiresReturn,
      urgent: payload.urgent,
      scheduledAt: payload.scheduledAt,
    });

    const preExisting = await this.resolveExistingLink(
      partner,
      payload.externalOrderId,
      idempotencyKey,
      requestHash,
    );
    if (preExisting) {
      const detail = await this.loadDetailForReplay(partner.companyId, preExisting.deliveryId);
      return {
        delivery: toPartnerDeliveryResponse(detail, preExisting),
        replayed: true,
      };
    }

    this.assertFutureSchedule(payload.scheduledAt);

    try {
      const quote = payload.quoteToken
        ? this.quoteTokens.read(
            payload.quoteToken,
            this.quoteContext(partner, payload, serviceTypeId),
          )
        : undefined;
      const created = await this.deliveriesService.createFromPartner({
        companyId: partner.companyId,
        partnerApiKeyId: partner.apiKeyId,
        partnerSystem: partner.partnerSystem,
        keyPrefix: partner.keyPrefix,
        externalOrderId: payload.externalOrderId,
        idempotencyKey,
        requestHash,
        serviceTypeId,
        destinationKnownAtCreation: payload.destinationKnownAtCreation,
        dropoffAddress: payload.dropoffAddress,
        referenceAddress: payload.referenceAddress,
        recipientName: payload.recipientName,
        recipientPhone: payload.recipientPhone,
        externalOrderNumber: payload.externalOrderNumber,
        driverNote: payload.driverNote,
        customerPaymentMethod: payload.customerPaymentMethod,
        requiresReturn: payload.requiresReturn,
        urgent: payload.urgent,
        scheduledAt: payload.scheduledAt,
        ...(quote && { quote }),
      });

      return {
        delivery: toPartnerDeliveryResponse(created, {
          externalOrderId: payload.externalOrderId,
          partnerSystem: partner.partnerSystem,
        }),
        replayed: false,
      };
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const winner = await this.resolveExistingLink(
          partner,
          payload.externalOrderId,
          idempotencyKey,
          requestHash,
        );
        if (winner) {
          const detail = await this.loadDetailForReplay(partner.companyId, winner.deliveryId);
          return {
            delivery: toPartnerDeliveryResponse(detail, winner),
            replayed: true,
          };
        }
        throw new PartnerApiException({
          status: HttpStatus.CONFLICT,
          code: 'EXTERNAL_ORDER_CONFLICT',
          message: 'Já existe uma entrega conflitante para este identificador externo.',
        });
      }

      throw this.translateDomainError(error, partner);
    }
  }

  private quoteContext(
    partner: AuthenticatedPartnerContext,
    payload: Pick<
      CreatePartnerDeliveryPayload,
      'externalOrderId' | 'dropoffAddress' | 'requiresReturn' | 'scheduledAt'
    >,
    serviceTypeId: string,
  ): string {
    return canonicalJsonStringify([
      partner.companyId,
      partner.partnerSystem,
      partner.companyRegionId,
      computePartnerCreateRequestHash({
        externalOrderId: payload.externalOrderId,
        dropoffAddress: payload.dropoffAddress,
        requiresReturn: payload.requiresReturn,
        scheduledAt: payload.scheduledAt,
        serviceTypeId,
        destinationKnownAtCreation: true,
        urgent: false,
      }),
    ]);
  }

  private resolveServiceType(partner: AuthenticatedPartnerContext, requested?: string): string {
    const serviceTypeId = requested ?? partner.defaultServiceTypeId;
    if (!serviceTypeId) {
      throw new PartnerApiException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'SERVICE_TYPE_UNAVAILABLE',
        message:
          'Informe serviceTypeId na requisição ou configure defaultServiceTypeId na credencial.',
      });
    }
    return serviceTypeId;
  }

  private assertFutureSchedule(scheduledAt?: string): void {
    if (scheduledAt && !(Date.parse(scheduledAt) > Date.now())) {
      throw new PartnerApiException({
        status: HttpStatus.BAD_REQUEST,
        code: 'VALIDATION_ERROR',
        message: 'Dados inválidos.',
        details: [{ field: 'scheduledAt', message: 'A data agendada deve estar no futuro.' }],
      });
    }
  }

  async list(
    partner: AuthenticatedPartnerContext,
    query: ListPartnerDeliveriesQuery,
  ): Promise<PartnerDeliveryListResponse> {
    const where = {
      companyId: partner.companyId,
      integrationId: null,
      partnerDeliveryLink: {
        is: {
          companyId: partner.companyId,
          partnerSystem: partner.partnerSystem,
          ...(query.externalOrderId ? { externalOrderId: query.externalOrderId } : {}),
        },
      },
      ...(query.status ? { status: query.status } : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: startOfDayInSaoPaulo(query.from) } : {}),
              ...(query.to ? { lte: endOfDayInSaoPaulo(query.to) } : {}),
            },
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.delivery.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          displayNumber: true,
          externalOrderNumber: true,
          status: true,
          serviceTypeId: true,
          serviceType: { select: { id: true, name: true } },
          destinationKnownAtCreation: true,
          distanceKm: true,
          totalValue: true,
          returnValue: true,
          surchargeLabel: true,
          surchargeValue: true,
          paymentMethod: true,
          requiresReturn: true,
          urgent: true,
          recipientName: true,
          customerPaymentMethod: true,
          scheduledAt: true,
          statusChangedAt: true,
          createdAt: true,
          partnerDeliveryLink: {
            select: {
              externalOrderId: true,
              partnerSystem: true,
            },
          },
        },
      }),
      this.prisma.delivery.count({ where }),
    ]);

    return {
      items: (rows as PartnerListDeliveryRow[]).map((row) => toPartnerDeliveryListItem(row)),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async getById(
    partner: AuthenticatedPartnerContext,
    deliveryId: string,
  ): Promise<PartnerDeliveryResponse> {
    const link = await this.prisma.partnerDeliveryLink.findFirst({
      where: {
        deliveryId,
        companyId: partner.companyId,
        partnerSystem: partner.partnerSystem,
        delivery: {
          is: {
            companyId: partner.companyId,
            integrationId: null,
          },
        },
      },
      select: {
        deliveryId: true,
        partnerSystem: true,
        externalOrderId: true,
      },
    });

    if (!link || link.partnerSystem !== partner.partnerSystem) {
      throw new PartnerApiException({
        status: HttpStatus.NOT_FOUND,
        code: 'DELIVERY_NOT_FOUND',
        message: 'Entrega não encontrada.',
      });
    }

    const detail = await this.loadDetailOrNotFound(partner.companyId, link.deliveryId);
    return toPartnerDeliveryResponse(detail, link);
  }

  async getByExternalOrderId(
    partner: AuthenticatedPartnerContext,
    externalOrderId: string,
  ): Promise<PartnerDeliveryResponse> {
    const link = await this.prisma.partnerDeliveryLink.findFirst({
      where: {
        companyId: partner.companyId,
        partnerSystem: partner.partnerSystem,
        externalOrderId,
        delivery: {
          is: {
            companyId: partner.companyId,
            integrationId: null,
          },
        },
      },
      select: {
        deliveryId: true,
        partnerSystem: true,
        externalOrderId: true,
      },
    });

    if (!link || link.partnerSystem !== partner.partnerSystem) {
      throw new PartnerApiException({
        status: HttpStatus.NOT_FOUND,
        code: 'DELIVERY_NOT_FOUND',
        message: 'Entrega não encontrada.',
      });
    }

    const detail = await this.loadDetailOrNotFound(partner.companyId, link.deliveryId);
    return toPartnerDeliveryResponse(detail, link);
  }

  async cancel(
    partner: AuthenticatedPartnerContext,
    deliveryId: string,
    payload: CancelPartnerDeliveryPayload,
  ): Promise<PartnerDeliveryResponse> {
    const reasonText = payload.reason?.trim();
    const note = reasonText
      ? `Cancelado via Partner API (${partner.partnerSystem}, chave ${partner.keyPrefix}): ${reasonText}`
      : `Cancelado via Partner API (${partner.partnerSystem}, chave ${partner.keyPrefix}).`;

    let outcome;
    try {
      outcome = await this.deliveriesService.cancelFromPartner({
        companyId: partner.companyId,
        partnerSystem: partner.partnerSystem,
        deliveryId,
        note,
      });
    } catch (error) {
      throw this.translateDomainError(error, partner);
    }

    switch (outcome) {
      case 'CANCELLED':
      case 'ALREADY_CANCELLED':
        return this.getById(partner, deliveryId);
      case 'ALREADY_COMPLETED':
        throw new PartnerApiException({
          status: HttpStatus.CONFLICT,
          code: 'DELIVERY_ALREADY_COMPLETED',
          message: 'A entrega já foi concluída e não pode mais ser cancelada.',
        });
      case 'NOT_CANCELLABLE':
        throw new PartnerApiException({
          status: HttpStatus.CONFLICT,
          code: 'DELIVERY_NOT_CANCELLABLE',
          message:
            'A entrega já saiu para atendimento ou pertence a um lote e não pode ser cancelada pela Partner API.',
        });
      case 'NOT_FOUND':
      default:
        throw new PartnerApiException({
          status: HttpStatus.NOT_FOUND,
          code: 'DELIVERY_NOT_FOUND',
          message: 'Entrega não encontrada.',
        });
    }
  }

  private parseIdempotencyKeyHeader(raw: string | string[] | undefined): string | null {
    if (raw === undefined) {
      return null;
    }
    if (Array.isArray(raw)) {
      if (raw.length === 0) return null;
      if (raw.length > 1) {
        throw new PartnerApiException({
          status: HttpStatus.BAD_REQUEST,
          code: 'VALIDATION_ERROR',
          message: 'Cabeçalho Idempotency-Key inválido.',
          details: [
            {
              field: 'Idempotency-Key',
              message: 'Envie no máximo um cabeçalho Idempotency-Key por requisição.',
            },
          ],
        });
      }
      raw = raw[0];
    }

    const parsed = partnerIdempotencyKeySchema.safeParse(raw);
    if (!parsed.success) {
      throw new PartnerApiException({
        status: HttpStatus.BAD_REQUEST,
        code: 'VALIDATION_ERROR',
        message: 'Cabeçalho Idempotency-Key inválido.',
        details: parsed.error.issues.map((issue) => ({
          field: 'Idempotency-Key',
          message: issue.message,
        })),
      });
    }

    return parsed.data;
  }

  private async resolveExistingLink(
    partner: AuthenticatedPartnerContext,
    externalOrderId: string,
    idempotencyKey: string | null,
    requestHash: string,
  ): Promise<PartnerLinkLookupRow | null> {
    const links = await this.prisma.partnerDeliveryLink.findMany({
      where: {
        companyId: partner.companyId,
        partnerSystem: partner.partnerSystem,
        OR: [{ externalOrderId }, ...(idempotencyKey ? [{ idempotencyKey }] : [])],
      },
      select: {
        deliveryId: true,
        partnerSystem: true,
        externalOrderId: true,
        idempotencyKey: true,
        requestHash: true,
      },
    });

    if (links.length === 0) {
      return null;
    }

    const byExternal = links.find((item) => item.externalOrderId === externalOrderId) ?? null;
    const byIdempotency =
      idempotencyKey !== null
        ? (links.find((item) => item.idempotencyKey === idempotencyKey) ?? null)
        : null;

    if (byExternal && byIdempotency && byExternal.deliveryId !== byIdempotency.deliveryId) {
      throw new PartnerApiException({
        status: HttpStatus.CONFLICT,
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'A Idempotency-Key informada já foi usada em outra entrega.',
      });
    }

    if (byIdempotency) {
      if (
        byIdempotency.externalOrderId !== externalOrderId ||
        byIdempotency.requestHash !== requestHash
      ) {
        throw new PartnerApiException({
          status: HttpStatus.CONFLICT,
          code: 'IDEMPOTENCY_KEY_REUSED',
          message: 'A Idempotency-Key informada já foi usada com conteúdo diferente.',
        });
      }
      return byIdempotency;
    }

    if (byExternal) {
      if (byExternal.requestHash !== requestHash) {
        throw new PartnerApiException({
          status: HttpStatus.CONFLICT,
          code: 'EXTERNAL_ORDER_CONFLICT',
          message: 'Já existe uma entrega para este externalOrderId com conteúdo diferente.',
        });
      }
      return byExternal;
    }

    return null;
  }

  private async loadDetailForReplay(
    companyId: string,
    deliveryId: string,
  ): Promise<CompanyDeliveryDetail> {
    try {
      return await this.deliveriesService.detailForCompany(companyId, deliveryId);
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw new PartnerApiException({
          status: HttpStatus.NOT_FOUND,
          code: 'DELIVERY_NOT_FOUND',
          message: 'Entrega vinculada não encontrada.',
        });
      }
      throw this.translateUnexpectedError(error);
    }
  }

  private async loadDetailOrNotFound(
    companyId: string,
    deliveryId: string,
  ): Promise<CompanyDeliveryDetail> {
    try {
      return await this.deliveriesService.detailForCompany(companyId, deliveryId);
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw new PartnerApiException({
          status: HttpStatus.NOT_FOUND,
          code: 'DELIVERY_NOT_FOUND',
          message: 'Entrega não encontrada.',
        });
      }
      throw this.translateUnexpectedError(error);
    }
  }

  private translateDomainError(
    error: unknown,
    partner: AuthenticatedPartnerContext,
  ): PartnerApiException {
    if (error instanceof PartnerApiException) {
      return error;
    }

    if (error instanceof BadRequestException) {
      const { message } = extractHttpMessageAndCode(error);
      return new PartnerApiException({
        status: HttpStatus.BAD_REQUEST,
        code: 'VALIDATION_ERROR',
        message,
      });
    }

    if (error instanceof ForbiddenException) {
      const { message } = extractHttpMessageAndCode(error);
      return new PartnerApiException({
        status: HttpStatus.FORBIDDEN,
        code: 'COMPANY_NOT_ACTIVE',
        message,
      });
    }

    if (error instanceof NotFoundException) {
      const { message } = extractHttpMessageAndCode(error);
      if (message.includes('tabela de preços')) {
        return new PartnerApiException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          code: 'PRICING_NOT_CONFIGURED',
          message,
        });
      }
      if (message.includes('Empresa')) {
        return new PartnerApiException({
          status: HttpStatus.FORBIDDEN,
          code: 'COMPANY_NOT_ACTIVE',
          message,
        });
      }
      return new PartnerApiException({
        status: HttpStatus.NOT_FOUND,
        code: 'DELIVERY_NOT_FOUND',
        message: 'Entrega não encontrada.',
      });
    }

    if (error instanceof UnprocessableEntityException) {
      const { message, code } = extractHttpMessageAndCode(error);
      if (code === 'RETURN_NOT_SUPPORTED') {
        return new PartnerApiException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          code: 'RETURN_NOT_SUPPORTED',
          message,
        });
      }
      if (message.includes('modalidade')) {
        return new PartnerApiException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          code: 'SERVICE_TYPE_UNAVAILABLE',
          message,
        });
      }
      return new PartnerApiException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: code ?? 'UNPROCESSABLE_ENTITY',
        message,
      });
    }

    if (error instanceof ConflictException) {
      const { message } = extractHttpMessageAndCode(error);
      if (message.includes('endereço de coleta')) {
        return new PartnerApiException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          code: 'PICKUP_ADDRESS_NOT_CONFIGURED',
          message,
        });
      }
      if (
        message.includes('região') ||
        message.includes('divisão entregador/plataforma') ||
        message.includes('distância incluída')
      ) {
        return new PartnerApiException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          code: 'PRICING_NOT_CONFIGURED',
          message,
        });
      }
      if (message.includes('tempo de resposta do despacho')) {
        return new PartnerApiException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          code: 'DISPATCH_NOT_CONFIGURED',
          message,
        });
      }
      if (message.includes('atendimentos estão encerrados')) {
        return new PartnerApiException({
          status: HttpStatus.CONFLICT,
          code: 'SERVICE_CLOSED',
          message,
          retryable: true,
        });
      }
      if (message.includes('horário de funcionamento')) {
        return new PartnerApiException({
          status: HttpStatus.CONFLICT,
          code: 'OUTSIDE_BUSINESS_HOURS',
          message,
        });
      }
      return new PartnerApiException({
        status: HttpStatus.CONFLICT,
        code: 'CONFLICT',
        message,
      });
    }

    if (error instanceof ServiceUnavailableException) {
      const { message, code } = extractHttpMessageAndCode(error);
      if (code === 'DELIVERY_ROUTE_NOT_FOUND') {
        return new PartnerApiException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          code: 'UNROUTABLE_ADDRESS',
          message,
        });
      }
      if (message.includes('distância')) {
        return new PartnerApiException({
          status: HttpStatus.SERVICE_UNAVAILABLE,
          code: 'MAPS_UNAVAILABLE',
          message,
          retryable: true,
        });
      }
      return new PartnerApiException({
        status: HttpStatus.SERVICE_UNAVAILABLE,
        code: 'SERVICE_UNAVAILABLE',
        message,
        retryable: true,
      });
    }

    return this.translateUnexpectedError(error, partner);
  }

  private translateUnexpectedError(
    error: unknown,
    partner?: AuthenticatedPartnerContext,
  ): PartnerApiException {
    const errorName = error instanceof Error ? error.name : 'UnknownError';
    const scopeInfo = partner
      ? `companyId=${partner.companyId}, partnerSystem=${partner.partnerSystem}`
      : 'scope=unknown';
    this.logger.error(`Erro interno na Partner API de entregas (${scopeInfo}, type=${errorName}).`);
    return new PartnerApiException({
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_ERROR',
      message: 'Erro interno ao processar a requisição.',
    });
  }
}
