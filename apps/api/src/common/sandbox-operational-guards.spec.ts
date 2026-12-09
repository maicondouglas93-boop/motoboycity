import { ForbiddenException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { User } from '@prisma/client';
import type { Job } from 'bullmq';
import * as firebaseApp from 'firebase-admin/app';
import * as firebaseMessaging from 'firebase-admin/messaging';
import * as webPush from 'web-push';
import { credentialFingerprint } from '../auth/credential-fingerprint';
import { AdminDeliveriesService } from '../admin/deliveries/admin-deliveries.service';
import { StoreAsaasAccountService } from '../company/store-asaas/store-asaas-account.service';
import { StoreAsaasClient } from '../company/store-asaas/store-asaas.client';
import { StoreOrdersProcessor } from '../company/store-orders/store-orders.processor';
import { StoreOrdersService } from '../company/store-orders/store-orders.service';
import { DeliveriesService } from '../deliveries/deliveries.service';
import { DispatchProcessor } from '../dispatch/dispatch.processor';
import { DispatchService } from '../dispatch/dispatch.service';
import { AdminFinancialService } from '../finance/admin-financial.service';
import { AsaasBillingService } from '../finance/asaas/asaas-billing.service';
import { AsaasClient, callAsaas } from '../finance/asaas/asaas.client';
import { readAsaasRuntimeConfig, requireAsaasRuntimeConfig } from '../finance/asaas/asaas.config';
import { asaasPaymentSchema } from '../finance/asaas/asaas.schemas';
import { FinanceLedgerService } from '../finance/finance-ledger.service';
import { FinancialPayoutProcessor } from '../finance/financial-payout.processor';
import { FinancialPayoutService } from '../finance/financial-payout.service';
import { InvoiceService } from '../finance/invoice.service';
import { PaymentNoticeService } from '../finance/payment-notice.service';
import { AiqfomeClient } from '../integrations/aiqfome/aiqfome-client';
import { AiqfomeInboundProcessor } from '../integrations/aiqfome/aiqfome-inbound.processor';
import { AiqfomeOutboundProcessor } from '../integrations/aiqfome/aiqfome-outbound.processor';
import { AiqfomeOutboundService } from '../integrations/aiqfome/aiqfome-outbound.service';
import { AiqfomeWebhookService } from '../integrations/aiqfome/aiqfome-webhook.service';
import { IntegrationOutboxRecorder } from '../integrations/integration-outbox-recorder.service';
import { LivePresenceProcessor } from '../live-presence/live-presence.processor';
import { PushService } from '../push/push.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { LocationSilenceService } from '../tracking/location-silence.service';
import { TrackingRetentionProcessor } from '../tracking/tracking-retention.processor';
import { WebPushService } from '../web-push/web-push.service';
import { assertNotSandboxOperation } from './runtime-environment';

jest.mock('firebase-admin/app', () => ({
  cert: jest.fn(),
  deleteApp: jest.fn(),
  getApps: jest.fn(() => []),
  initializeApp: jest.fn(),
}));

jest.mock('firebase-admin/messaging', () => ({
  getMessaging: jest.fn(),
}));

jest.mock('web-push', () => ({
  sendNotification: jest.fn(),
}));

const ENV_KEYS = [
  'APP_ENVIRONMENT',
  'FIREBASE_PROJECT_ID',
  'FIREBASE_CLIENT_EMAIL',
  'FIREBASE_PRIVATE_KEY',
  'WEB_PUSH_PUBLIC_KEY',
  'WEB_PUSH_PRIVATE_KEY',
  'WEB_PUSH_SUBJECT',
  'ASAAS_API_KEY',
  'ASAAS_WEBHOOK_TOKEN',
  'ASAAS_ENVIRONMENT',
  'AIQFOME_CLIENT_ID',
  'AIQFOME_CLIENT_SECRET',
  'AIQFOME_REDIRECT_URI',
  'AIQFOME_TOKEN_ENCRYPTION_KEY',
] as const;

const dummyUser = {
  id: 'user-1',
  type: 'ADMIN',
  name: 'Operador Sandbox',
  email: 'sandbox@example.invalid',
} as unknown as User;

describe('Proteção Operacional do Sandbox (Etapa 3)', () => {
  const savedEnv = new Map<string, string | undefined>();
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    for (const key of ENV_KEYS) {
      savedEnv.set(key, process.env[key]);
    }
    process.env['APP_ENVIRONMENT'] = 'sandbox';
    fetchSpy = jest.spyOn(globalThis, 'fetch').mockRejectedValue(
      new Error('fetch externo não deveria ser chamado no Sandbox.'),
    );
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    for (const key of ENV_KEYS) {
      const value = savedEnv.get(key);
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it('1. bloqueia despacho, ofertas e atribuições diretas ou indiretas de motoboys', async () => {
    const prisma = {
      delivery: { findUnique: jest.fn(), findMany: jest.fn() },
      deliveryOffer: { findFirst: jest.fn(), findUnique: jest.fn(), findMany: jest.fn() },
      driver: { findUnique: jest.fn(), findFirst: jest.fn() },
    };
    const platformSettings = {
      get: jest.fn().mockResolvedValue({ dispatchOfferTimeoutSeconds: 60 }),
    };
    const realtimeGateway = {
      emitToDriver: jest.fn(),
      emitAdminActivity: jest.fn(),
      emitDeliveryUpdated: jest.fn(),
    };
    const livePresence = { isLive: jest.fn() };
    const pushService = { sendToDriver: jest.fn() };
    const dispatchQueue = { add: jest.fn(), remove: jest.fn(), getJob: jest.fn() };
    const integrationOutbox = { record: jest.fn() };
    const punishmentService = { activeFor: jest.fn() };
    const scheduleService = { offShiftMessage: jest.fn() };

    const dispatchService = new DispatchService(
      prisma as never,
      platformSettings as never,
      realtimeGateway as never,
      livePresence as never,
      pushService as never,
      dispatchQueue as never,
      integrationOutbox as never,
      punishmentService as never,
      scheduleService as never,
    );

    // Pre-checagem exigida na criação via Partner API permanece funcional
    await expect(dispatchService.assertConfigured()).resolves.toBeUndefined();

    // Caminhos automaticos/legados chamados no ciclo Partner API viram no-op sem tocar banco/fila/push/socket
    await expect(dispatchService.dispatchDelivery('delivery-1')).resolves.toBeUndefined();
    await expect(
      dispatchService.scheduleActivation('delivery-1', new Date(Date.now() + 60_000)),
    ).resolves.toBeUndefined();
    await expect(dispatchService.cancelScheduledActivation('delivery-1')).resolves.toBeUndefined();
    await expect(dispatchService.cancelPendingOfferForDelivery('delivery-1')).resolves.toBeUndefined();
    await expect(dispatchService.agendarPrazoDeColeta('delivery-1', 'driver-1', new Date())).resolves.toBeUndefined();
    await expect(dispatchService.dispatchAvailableDeliveries()).resolves.toBeUndefined();
    await expect(dispatchService.sweepStuckDeliveries()).resolves.toBeUndefined();
    await expect(dispatchService.handlePunishmentExpired()).resolves.toBeUndefined();
    await expect(dispatchService.handleOfferExpired('offer-1')).resolves.toBeUndefined();
    await expect(dispatchService.handlePickupExpired('delivery-1', 'driver-1', new Date().toISOString())).resolves.toBeUndefined();
    await expect(dispatchService.handleScheduledActivation('delivery-1')).resolves.toBeUndefined();
    await expect(dispatchService.releasePendingOffersForDriver('driver-1')).resolves.toBe(0);
    await expect(dispatchService.listAvailableForDriver('driver-1')).resolves.toEqual([]);
    await expect(dispatchService.findPendingOfferForDriver('driver-1')).resolves.toBeNull();

    expect(prisma.delivery.findUnique).not.toHaveBeenCalled();
    expect(prisma.deliveryOffer.findFirst).not.toHaveBeenCalled();
    expect(dispatchQueue.add).not.toHaveBeenCalled();
    expect(dispatchQueue.remove).not.toHaveBeenCalled();
    expect(pushService.sendToDriver).not.toHaveBeenCalled();
    expect(realtimeGateway.emitToDriver).not.toHaveBeenCalled();

    // Acoes explicitas de atribuicao/aceite/reoferta e troca manual via admin falham explicitamente
    await expect(
      dispatchService.reofferDeliveryToDriver('delivery-1', 'driver-1', {
        adminId: 'admin-1',
        adminName: 'Admin',
        reason: 'teste',
      }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      dispatchService.releaseScheduledNow('delivery-1', { userId: 'admin-1', note: 'teste' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(dispatchService.acceptOffer('offer-1', 'driver-1', 'user-driver')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(dispatchService.declineOffer('offer-1', 'driver-1')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(dispatchService.claimDelivery('delivery-1', 'driver-1', 'user-driver')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      dispatchService.returnDeliveryToQueue('delivery-1', 'driver-1', 'motivo', 'user-driver'),
    ).rejects.toThrow(ForbiddenException);

    const adminDeliveries = new AdminDeliveriesService(
      prisma as never,
      {} as never,
      {} as never,
      integrationOutbox as never,
      {} as never,
      dispatchService,
    );
    await expect(
      adminDeliveries.reassignDriver(dummyUser, 'delivery-1', {
        driverId: 'driver-2',
        reason: 'teste',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('bloqueia correções financeiras de entregas concluídas antes de abrir transação', async () => {
    const prisma = { $transaction: jest.fn() };
    const adminDeliveries = new AdminDeliveriesService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(
      adminDeliveries.cancelCompleted(dummyUser, 'delivery-1', { reason: 'Teste Sandbox' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      adminDeliveries.updateValues(dummyUser, 'delivery-1', {
        totalValue: 1,
        driverValue: 1,
        reason: 'Teste Sandbox',
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('2. bloqueia FCM e Web Push mesmo com credenciais presentes no ambiente', async () => {
    process.env['FIREBASE_PROJECT_ID'] = 'sandbox-proj';
    process.env['FIREBASE_CLIENT_EMAIL'] = 'push@sandbox.invalid';
    process.env['FIREBASE_PRIVATE_KEY'] = '-----BEGIN PRIVATE KEY-----\\nFAKE\\n-----END PRIVATE KEY-----';

    const prismaPush = {
      deviceToken: { findMany: jest.fn(), deleteMany: jest.fn() },
    };
    const pushService = new PushService(prismaPush as never);
    pushService.onModuleInit();

    expect(pushService.enabled).toBe(false);
    expect(firebaseApp.initializeApp).not.toHaveBeenCalled();

    await expect(
      pushService.sendToDriver('driver-1', { title: 'Oferta', body: 'Teste', kind: 'offer' }),
    ).resolves.toBe(0);
    expect(prismaPush.deviceToken.findMany).not.toHaveBeenCalled();
    expect(firebaseMessaging.getMessaging).not.toHaveBeenCalled();

    process.env['WEB_PUSH_PUBLIC_KEY'] = 'fake-public-key';
    process.env['WEB_PUSH_PRIVATE_KEY'] = 'fake-private-key';
    process.env['WEB_PUSH_SUBJECT'] = 'mailto:sandbox@example.invalid';

    const prismaWebPush = { webPushSubscription: { deleteMany: jest.fn() } };
    const webPushService = new WebPushService(prismaWebPush as never);
    webPushService.onModuleInit();

    expect(webPushService.disponivel()).toBe(false);
    expect(webPushService.chavePublica()).toBeNull();

    await expect(
      webPushService.enviar(
        [{ id: 'sub-1', endpoint: 'https://push.example.invalid', p256dh: 'p', auth: 'a' }],
        { titulo: 'Novo pedido', corpo: 'Teste', url: '/loja', etiqueta: 'tag' },
      ),
    ).resolves.toBeUndefined();
    expect(webPush.sendNotification).not.toHaveBeenCalled();
  });

  it('3. bloqueia chamadas HTTP, cobranças e webhooks Asaas (plataforma e lojas)', async () => {
    process.env['ASAAS_API_KEY'] = '$aact_fake_sandbox_key';
    process.env['ASAAS_WEBHOOK_TOKEN'] = 'token-muito-seguro-com-mais-de-32-caracteres-1234';
    process.env['ASAAS_ENVIRONMENT'] = 'sandbox';

    const config = new ConfigService(process.env);
    expect(readAsaasRuntimeConfig(config)).toBeNull();
    expect(() => requireAsaasRuntimeConfig(config)).toThrow(ForbiddenException);

    await expect(
      callAsaas(
        { apiKey: 'key', baseUrl: 'https://api-sandbox.asaas.com/v3' },
        '/payments',
        { method: 'POST', body: '{}' },
        asaasPaymentSchema,
        'CREATE_PAYMENT',
      ),
    ).rejects.toThrow(ForbiddenException);

    const asaasClient = new AsaasClient(config);
    await expect(
      asaasClient.createPixPayment({
        customer: 'cus_1',
        value: 50,
        dueDate: '2026-12-10',
        description: 'Fatura Sandbox',
        externalReference: 'inv-1',
      }),
    ).rejects.toThrow(ForbiddenException);

    const storeAsaasClient = new StoreAsaasClient();
    await expect(
      storeAsaasClient.criarCobrancaPix(
        { apiKey: 'key', baseUrl: 'https://api-sandbox.asaas.com/v3' },
        {
          customer: 'cus_1',
          value: 20,
          dueDate: '2026-12-10',
          description: 'Pedido',
          externalReference: 'ord-1',
        },
      ),
    ).rejects.toThrow(ForbiddenException);

    const prisma = { invoice: { findUnique: jest.fn() }, storeAsaasAccount: { findUnique: jest.fn() } };
    const billingService = new AsaasBillingService(
      prisma as never,
      asaasClient,
      config,
      { now: () => new Date() } as never,
    );
    await expect(billingService.getForCompany(dummyUser, 'inv-1')).rejects.toThrow(ForbiddenException);
    await expect(billingService.createForCompany(dummyUser, 'inv-1')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      billingService.receiveWebhook('token', { id: 'evt-1', event: 'PAYMENT_RECEIVED' } as never),
    ).rejects.toThrow(ForbiddenException);

    const storeAccountService = new StoreAsaasAccountService(
      prisma as never,
      config,
      { resolveCompanyId: jest.fn() } as never,
      storeAsaasClient,
      { disponivel: jest.fn().mockReturnValue(true) } as never,
    );
    await expect(
      storeAccountService.conectar(dummyUser, { ambiente: 'SANDBOX', chaveDaApi: 'k' } as never),
    ).rejects.toThrow(ForbiddenException);
    await expect(storeAccountService.desconectar(dummyUser)).rejects.toThrow(ForbiddenException);

    const storeOrdersService = new StoreOrdersService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      storeAsaasClient,
      {} as never,
      {} as never,
    );
    await expect(
      storeOrdersService.receberWebhook('company-1', 'token', {
        id: 'evt-1',
        event: 'PAYMENT_RECEIVED',
      } as never),
    ).rejects.toThrow(ForbiddenException);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('4. bloqueia repasses, saques, ajustes de carteira, avisos de pagamento e faturas', async () => {
    const prisma = {
      walletTransaction: { findMany: jest.fn(), create: jest.fn() },
      wallet: { upsert: jest.fn(), update: jest.fn() },
      invoice: { findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn() },
      company: { findMany: jest.fn(), findUnique: jest.fn() },
      driver: { findUnique: jest.fn() },
      $transaction: jest.fn(),
    };
    const clock = { now: () => new Date('2026-12-07T12:00:00.000Z') };
    const platformSettings = { get: jest.fn().mockResolvedValue({ withdrawalWeekday: 1 }) };

    const ledgerService = new FinanceLedgerService(platformSettings as never, clock as never);
    await expect(
      ledgerService.creditDriverRepasse(prisma as never, {
        id: 'delivery-1',
        driverId: 'driver-1',
        driverValue: 15,
      }),
    ).rejects.toThrow(ForbiddenException);

    const payoutService = new FinancialPayoutService(
      prisma as never,
      clock as never,
      platformSettings as never,
    );
    await expect(payoutService.releaseDueRepasses()).resolves.toBe(0);
    await expect(
      payoutService.requestWithdrawal(dummyUser, { amount: 20 } as never),
    ).rejects.toThrow(ForbiddenException);
    await expect(payoutService.approve(dummyUser, 'w-1', {} as never)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(payoutService.markPaid(dummyUser, 'w-1', {} as never)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(payoutService.reject(dummyUser, 'w-1', {} as never)).rejects.toThrow(
      ForbiddenException,
    );

    const invoiceService = new InvoiceService(prisma as never, clock as never);
    await expect(invoiceService.closeScheduledInvoices()).resolves.toEqual([]);
    await expect(invoiceService.processScheduledBilling()).resolves.toEqual({
      invoices: [],
      blockedCompanyIds: [],
    });
    await expect(invoiceService.refreshOverdueInvoices()).resolves.toBeUndefined();
    await expect(
      invoiceService.closeOpenInvoices(dummyUser, { companyId: 'company-1' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      invoiceService.createManualInvoice(dummyUser, {
        companyId: 'company-1',
        issueDate: '2026-12-07',
        dueDate: '2026-12-14',
        deliveryIds: ['delivery-1'],
      }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      invoiceService.markPaid(dummyUser, 'inv-1', {
        paymentDate: '2026-12-07',
        paymentMethod: 'PIX',
      } as never),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      invoiceService.markPaidWithinTransaction(prisma as never, dummyUser, 'inv-1', {
        paymentDate: '2026-12-07',
        paymentMethod: 'PIX',
      } as never),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      invoiceService.updateDueDate(dummyUser, 'inv-1', {
        dueDate: '2026-12-20',
        reason: 'teste',
      }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      invoiceService.cancelInvoice(dummyUser, 'inv-1', { reason: 'teste' } as never),
    ).rejects.toThrow(ForbiddenException);

    const paymentNoticeService = new PaymentNoticeService(
      prisma as never,
      invoiceService,
      clock as never,
    );
    await expect(
      paymentNoticeService.create(dummyUser, 'inv-1', {
        amount: 50,
        paidAt: '2026-12-07',
      } as never),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      paymentNoticeService.confirm(dummyUser, 'notice-1', {
        paymentDate: '2026-12-07',
        paymentMethod: 'PIX',
      } as never),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      paymentNoticeService.reject(dummyUser, 'notice-1', { reviewNote: 'teste' }),
    ).rejects.toThrow(ForbiddenException);

    const adminFinancialService = new AdminFinancialService(
      prisma as never,
      invoiceService,
      clock as never,
    );
    await expect(
      adminFinancialService.adjustDriverWallet(
        'driver-1',
        { type: 'CREDIT', amount: 10, reason: 'teste' },
        'admin-1',
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.invoice.findMany).not.toHaveBeenCalled();
    expect(prisma.walletTransaction.findMany).not.toHaveBeenCalled();
  });

  it('5. bloqueia outbox, outbound e HTTP da integração Aiqfome', async () => {
    process.env['AIQFOME_CLIENT_ID'] = 'sandbox-aiq-id';
    process.env['AIQFOME_CLIENT_SECRET'] = 'sandbox-aiq-secret';
    process.env['AIQFOME_REDIRECT_URI'] = 'https://sandbox.example.invalid/callback';
    process.env['AIQFOME_TOKEN_ENCRYPTION_KEY'] = Buffer.alloc(32, 7).toString('base64');

    const tx = {
      delivery: { findUnique: jest.fn() },
      integrationOutboundEvent: { upsert: jest.fn() },
    };
    const outboxRecorder = new IntegrationOutboxRecorder();
    await expect(outboxRecorder.record(tx as never, 'delivery-1', 'ACCEPTED')).resolves.toBeUndefined();
    expect(tx.delivery.findUnique).not.toHaveBeenCalled();
    expect(tx.integrationOutboundEvent.upsert).not.toHaveBeenCalled();

    const aiqfomeClient = new AiqfomeClient(new ConfigService(process.env));
    const sandboxDenial = {
      status: HttpStatus.FORBIDDEN,
      message: expect.stringContaining('bloqueada no ambiente Sandbox'),
    };
    await expect(aiqfomeClient.exchangeCode('auth-code')).rejects.toMatchObject(sandboxDenial);
    await expect(
      aiqfomeClient.markLogisticStatus('ext-1', 'pickup-ongoing', 'access-token'),
    ).rejects.toMatchObject(sandboxDenial);
    expect(fetchSpy).not.toHaveBeenCalled();

    const prisma = {
      integrationOutboundEvent: { updateMany: jest.fn(), findMany: jest.fn() },
      integrationInboundEvent: { updateMany: jest.fn(), findMany: jest.fn() },
    };
    const queue = { add: jest.fn() };
    const webhookService = new AiqfomeWebhookService(
      prisma as never,
      new ConfigService(process.env),
      aiqfomeClient,
      {} as never,
      {} as never,
      queue as never,
    );
    await expect(webhookService.enqueuePending()).resolves.toBeUndefined();
    await expect(webhookService.process('inbound-1')).resolves.toBeUndefined();

    const outboundService = new AiqfomeOutboundService(
      prisma as never,
      {} as never,
      aiqfomeClient,
      webhookService,
      queue as never,
    );
    await expect(outboundService.enqueuePending()).resolves.toBeUndefined();
    await expect(outboundService.send('outbound-1')).resolves.toBeUndefined();

    expect(prisma.integrationOutboundEvent.updateMany).not.toHaveBeenCalled();
    expect(prisma.integrationInboundEvent.updateMany).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('6. bloqueia emissões e conexões WebSocket de motoristas (driver:* e drivers) preservando admin/empresa', async () => {
    const jwtService = {
      verifyAsync: jest.fn().mockResolvedValue({ sub: 'user-driver', credentialVersion: 'v1' }),
    };
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'user-driver', type: 'DRIVER', passwordHash: 'h' }),
      },
      driver: { findUnique: jest.fn() },
      delivery: { findUnique: jest.fn() },
    };
    // Usa o mesmo fingerprint de auth/credential-fingerprint de forma simples mockando check via admin vs driver
    const serverEmit = jest.fn();
    const serverTo = jest.fn().mockReturnValue({ emit: serverEmit });
    const gateway = new RealtimeGateway(jwtService as never, prisma as never, {
      identifierFromToken: jest.fn(),
    } as never);
    (gateway as unknown as { server: unknown }).server = {
      to: serverTo,
      sockets: { sockets: { get: jest.fn() } },
    };

    gateway.emitToDriver('driver-1', 'delivery:offer', { offerId: 'offer-1' });
    expect(serverTo).not.toHaveBeenCalled();

    gateway.emitDriverPresence({ driverId: 'driver-1', availability: 'AVAILABLE' });
    expect(serverTo).toHaveBeenCalledWith('admin');
    expect(serverTo).not.toHaveBeenCalledWith('drivers');

    gateway.emitDispatchQueueUpdated({ driverId: 'driver-1' });
    expect(serverTo).not.toHaveBeenCalledWith('drivers');

    serverTo.mockClear();
    gateway.emitDeliveryUpdated('company-1', { deliveryId: 'del-1', status: 'AWAITING_DRIVER' });
    expect(serverTo).toHaveBeenCalledWith('admin');
    expect(serverTo).toHaveBeenCalledWith('company:company-1');
    expect(serverTo).not.toHaveBeenCalledWith(expect.stringMatching(/^driver/));

    prisma.user.findUnique.mockResolvedValue({
      id: 'user-driver',
      type: 'DRIVER',
      passwordHash: 'bcrypt-hash-driver',
    });
    jwtService.verifyAsync.mockResolvedValue({
      sub: 'user-driver',
      credentialVersion: credentialFingerprint('bcrypt-hash-driver'),
    });
    const driverSocket = {
      id: 'sock-driver',
      connected: true,
      handshake: { auth: { token: 'driver-jwt' }, headers: {} },
      join: jest.fn(),
      disconnect: jest.fn(),
    };
    await gateway.handleConnection(driverSocket as never);
    expect(driverSocket.disconnect).toHaveBeenCalledWith(true);
    expect(driverSocket.join).not.toHaveBeenCalled();
    expect(prisma.driver.findUnique).not.toHaveBeenCalled();
  });

  it('7. garante que todos os @Processor BullMQ e alertas de silêncio façam no-op em Sandbox para jobs já enfileirados', async () => {
    const dispatchService = {
      handleOfferExpired: jest.fn(),
      handleScheduledActivation: jest.fn(),
      handlePickupExpired: jest.fn(),
      handlePunishmentExpired: jest.fn(),
      sweepStuckDeliveries: jest.fn(),
    };
    const dispatchProcessor = new DispatchProcessor(dispatchService as never);
    await dispatchProcessor.process({ name: 'offer-expire', data: { offerId: 'o1' } } as Job);
    await dispatchProcessor.process({ name: 'sweep-dispatch', data: {} } as Job);
    expect(dispatchService.handleOfferExpired).not.toHaveBeenCalled();
    expect(dispatchService.sweepStuckDeliveries).not.toHaveBeenCalled();

    const payoutService = { releaseDueRepasses: jest.fn() };
    const invoiceService = { processScheduledBilling: jest.fn() };
    const financeProcessor = new FinancialPayoutProcessor(
      payoutService as never,
      invoiceService as never,
    );
    await financeProcessor.process({ name: 'release-driver-repasses', data: {} } as Job);
    await financeProcessor.process({ name: 'close-company-invoices', data: {} } as Job);
    expect(payoutService.releaseDueRepasses).not.toHaveBeenCalled();
    expect(invoiceService.processScheduledBilling).not.toHaveBeenCalled();

    const outboundService = { enqueuePending: jest.fn(), send: jest.fn() };
    const aiqOutProcessor = new AiqfomeOutboundProcessor(outboundService as never);
    await aiqOutProcessor.process({ name: 'scan-integration-outbox', data: {} } as Job);
    await aiqOutProcessor.process({ name: 'send-integration-outbox', data: { eventId: 'e1' } } as Job);
    expect(outboundService.enqueuePending).not.toHaveBeenCalled();
    expect(outboundService.send).not.toHaveBeenCalled();

    const webhookService = { enqueuePending: jest.fn(), process: jest.fn() };
    const aiqInProcessor = new AiqfomeInboundProcessor(webhookService as never);
    await aiqInProcessor.process({ name: 'scan-aiqfome-inbound', data: {} } as Job);
    await aiqInProcessor.process({ name: 'process-aiqfome-inbound', data: { eventId: 'e1' } } as Job);
    expect(webhookService.enqueuePending).not.toHaveBeenCalled();
    expect(webhookService.process).not.toHaveBeenCalled();

    const livePresence = { reconcileExpired: jest.fn() };
    const liveProcessor = new LivePresenceProcessor(livePresence as never);
    await liveProcessor.process({ name: 'reconcile-driver-presence', data: {} } as Job);
    expect(livePresence.reconcileExpired).not.toHaveBeenCalled();

    const trackingService = { purgeExpiredPoints: jest.fn() };
    const silenceService = { alertSilentDrivers: jest.fn() };
    const trackingProcessor = new TrackingRetentionProcessor(
      trackingService as never,
      silenceService as never,
    );
    await trackingProcessor.process({ name: 'alert-location-silence', data: {} } as Job);
    await trackingProcessor.process({ name: 'purge-expired-location-points', data: {} } as Job);
    expect(silenceService.alertSilentDrivers).not.toHaveBeenCalled();
    expect(trackingService.purgeExpiredPoints).not.toHaveBeenCalled();

    const realSilenceService = new LocationSilenceService(
      { driver: { findMany: jest.fn() } } as never,
      { get: jest.fn() } as never,
      { emitAdminActivity: jest.fn(), emitToDriver: jest.fn() } as never,
      { sendToDriver: jest.fn() } as never,
    );
    await expect(realSilenceService.alertSilentDrivers()).resolves.toBe(0);

    const storeOrders = { varrer: jest.fn() };
    const storeOrdersProcessor = new StoreOrdersProcessor(storeOrders as never);
    await storeOrdersProcessor.process({ name: 'sweep-store-orders', data: {} } as Job);
    expect(storeOrders.varrer).not.toHaveBeenCalled();
  });

  it('8. executa fluxo Partner API createFromPartner (Modo B) e cancelFromPartner em Sandbox sem gerar ofertas, push ou socket para motoboy', async () => {
    const fakeDeliveryRow = {
      id: 'delivery-sb-1',
      displayNumber: 101,
      companyId: 'company-sb-1',
      companyCustomerId: null,
      integrationId: null,
      externalOrderId: null,
      batchId: null,
      serviceTypeId: 'st-1',
      driverId: null,
      status: 'AWAITING_DRIVER',
      scheduledAt: null,
      destinationKnownAtCreation: false,
      distanceKm: null,
      totalValue: null,
      driverValue: null,
      platformValue: null,
      surchargeLabel: null,
      surchargeValue: null,
      paymentMethod: 'BILLED',
      requiresReturn: false,
      returnValue: null,
      urgent: false,
      recipientName: 'Paciente Teste',
      recipientPhone: null,
      externalOrderNumber: 'PED-SB-1',
      driverNote: null,
      customerPaymentMethod: null,
      requiresDeliveryProof: false,
      requiresCollectionRecipient: false,
      pickupSurchargeChargedToDriver: false,
      pickupDeadlineAt: null,
      statusChangedAt: new Date('2026-12-07T12:00:00.000Z'),
      createdAt: new Date('2026-12-07T12:00:00.000Z'),
      updatedAt: new Date('2026-12-07T12:00:00.000Z'),
      company: { id: 'company-sb-1', tradeName: 'Farmácia Sandbox Teste', regionId: 'reg-1' },
      serviceType: { id: 'st-1', name: 'Moto Padrão' },
      driver: null,
      addresses: [],
      statusHistory: [],
      partnerDeliveryLink: {
        companyId: 'company-sb-1',
        partnerSystem: 'INOVAFARMA',
        externalOrderId: 'PED-SB-1',
      },
    };

    const tx = {
      delivery: {
        create: jest.fn().mockResolvedValue(fakeDeliveryRow),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      deliveryAddress: { createMany: jest.fn().mockResolvedValue({ count: 2 }) },
      deliveryStatusHistory: { create: jest.fn().mockResolvedValue({ id: 'hist-1' }) },
      partnerDeliveryLink: { create: jest.fn().mockResolvedValue({ id: 'link-1' }) },
    };

    const prisma = {
      company: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'company-sb-1',
          status: 'ACTIVE',
          regionId: 'reg-1',
        }),
      },
      companyAddress: {
        findFirst: jest.fn().mockResolvedValue({
          street: 'Rua Teste',
          number: '10',
          complement: null,
          city: 'Lajinha',
          state: 'MG',
          zip: '36980000',
          lat: -20.15,
          lng: -41.62,
          isPrimary: true,
        }),
      },
      delivery: {
        findUnique: jest.fn().mockResolvedValue(fakeDeliveryRow),
        findFirst: jest.fn().mockResolvedValue(fakeDeliveryRow),
      },
      deliveryOffer: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        updateMany: jest.fn(),
      },
      $transaction: jest.fn().mockImplementation(async (cb) => cb(tx)),
    };

    const platformSettings = {
      get: jest.fn().mockResolvedValue({
        acceptingOrders: true,
        businessHoursEnabled: false,
        dispatchOfferTimeoutSeconds: 45,
      }),
    };
    const pricingService = { assertPriceable: jest.fn().mockResolvedValue(undefined) };
    const googleMapsService = { getDistance: jest.fn(), localizar: jest.fn(), geocode: jest.fn() };
    const pushService = { sendToDriver: jest.fn() };
    const dispatchQueue = { add: jest.fn(), remove: jest.fn() };
    const serverEmit = jest.fn();
    const serverTo = jest.fn().mockReturnValue({ emit: serverEmit });
    const realtimeGateway = new RealtimeGateway(
      { verifyAsync: jest.fn() } as never,
      prisma as never,
      { identifierFromToken: jest.fn() } as never,
    );
    (realtimeGateway as unknown as { server: unknown }).server = {
      to: serverTo,
      sockets: { sockets: { get: jest.fn() } },
    };

    const dispatchService = new DispatchService(
      prisma as never,
      platformSettings as never,
      realtimeGateway,
      { isLive: jest.fn(), orderForDispatch: jest.fn() } as never,
      pushService as never,
      dispatchQueue as never,
      new IntegrationOutboxRecorder(),
      { activeFor: jest.fn() } as never,
      { isWorking: jest.fn() } as never,
    );

    const deliveriesService = new DeliveriesService(
      prisma as never,
      pricingService as never,
      googleMapsService as never,
      dispatchService,
      new FinanceLedgerService(platformSettings as never, { now: () => new Date() } as never),
      platformSettings as never,
      realtimeGateway,
      new IntegrationOutboxRecorder(),
      { reserve: jest.fn(), find: jest.fn(), discard: jest.fn() } as never,
    );

    const created = await deliveriesService.createFromPartner({
      companyId: 'company-sb-1',
      partnerApiKeyId: 'key-sb-1',
      partnerSystem: 'INOVAFARMA',
      keyPrefix: 'mbc_test_a1b2c3d4',
      externalOrderId: 'PED-SB-1',
      idempotencyKey: null,
      requestHash: 'hash-1',
      serviceTypeId: 'st-1',
      destinationKnownAtCreation: false,
      referenceAddress: {
        street: 'Rua Destino',
        number: '99',
        city: 'Lajinha',
        state: 'MG',
        zip: '36980-000',
      },
      recipientName: 'Paciente Teste',
      requiresReturn: false,
      urgent: false,
    });

    expect(created.id).toBe('delivery-sb-1');

    const cancelled = await deliveriesService.cancelFromPartner({
      companyId: 'company-sb-1',
      partnerSystem: 'INOVAFARMA',
      deliveryId: 'delivery-sb-1',
      note: 'Cancelado no Sandbox',
    });
    expect(cancelled).toBe('CANCELLED');

    expect(googleMapsService.getDistance).not.toHaveBeenCalled();
    expect(prisma.deliveryOffer.findFirst).not.toHaveBeenCalled();
    expect(prisma.deliveryOffer.updateMany).not.toHaveBeenCalled();
    expect(dispatchQueue.add).not.toHaveBeenCalled();
    expect(dispatchQueue.remove).not.toHaveBeenCalled();
    expect(pushService.sendToDriver).not.toHaveBeenCalled();
    expect(serverTo).not.toHaveBeenCalledWith(expect.stringMatching(/^driver/));
  });

  it('9. preserva fluxo normal em produção ou com APP_ENVIRONMENT ausente', () => {
    delete process.env['APP_ENVIRONMENT'];
    expect(() => assertNotSandboxOperation('dispatch-accept-offer')).not.toThrow();

    process.env['APP_ENVIRONMENT'] = 'production';
    expect(() => assertNotSandboxOperation('asaas-billing')).not.toThrow();
  });
});
