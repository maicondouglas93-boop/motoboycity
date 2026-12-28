import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';

const uniqueSuffix = Date.now();
const testServiceTypeCode = `TESTE_PRECO_${uniqueSuffix}`;

const adminEmail = process.env['ADMIN_SEED_EMAIL'] ?? 'admin@motoboycity.local';
const adminPassword = process.env['ADMIN_SEED_PASSWORD'] ?? 'admin_dev_only_change_me';

describe('AdminPricingTablesController (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let adminToken: string;
  let serviceTypeId: string;
  let firstPricingTableId: string;
  let companyId: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    prisma = moduleFixture.get(PrismaService);
    await app.init();

    const adminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: adminEmail, password: adminPassword });
    adminToken = adminLogin.body.accessToken;

    const serviceTypeResponse = await request(app.getHttpServer())
      .post('/admin/service-types')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: testServiceTypeCode, name: 'Serviço Teste Preço E2E' });
    serviceTypeId = serviceTypeResponse.body.id;

    const region = await prisma.region.findFirstOrThrow({ where: { active: true } });
    const company = await prisma.company.create({
      data: {
        legalName: `Empresa Teste Preço E2E ${uniqueSuffix}`,
        tradeName: `Loja Preço E2E ${uniqueSuffix}`,
        document: `E2E-PRECO-${uniqueSuffix}`,
        status: 'ACTIVE',
        regionId: region.id,
      },
    });
    companyId = company.id;
  });

  afterAll(async () => {
    if (serviceTypeId) {
      await prisma.pricingTable.deleteMany({ where: { serviceTypeId } });
    }
    if (companyId) {
      await prisma.company.deleteMany({ where: { id: companyId } });
    }
    await prisma.serviceType.deleteMany({ where: { code: testServiceTypeCode } });
    await app.close();
  });

  it('rejeita listagem sem token com 401', async () => {
    await request(app.getHttpServer()).get('/admin/pricing-tables').expect(401);
  });

  it('rejeita criar tabela para tipo de serviço inexistente com 404', async () => {
    await request(app.getHttpServer())
      .post('/admin/pricing-tables')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ serviceTypeId: '00000000-0000-0000-0000-000000000000', baseFee: 5, perKmFee: 1.5 })
      .expect(404);
  });

  it('admin cria a primeira tabela de preços para o tipo de serviço', async () => {
    const response = await request(app.getHttpServer())
      .post('/admin/pricing-tables')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ serviceTypeId, baseFee: 5, perKmFee: 1.5, minimumFee: 8, returnFee: 3 })
      .expect(201);

    firstPricingTableId = response.body.id;
    expect(response.body).toEqual({
      id: expect.any(String),
      regionId: expect.any(String),
      serviceTypeId,
      serviceTypeName: 'Serviço Teste Preço E2E',
      // Tabela GLOBAL: sem empresa, vale para todas. Uma tabela especifica de
      // empresa traria os dois campos preenchidos e teria precedencia na
      // cotacao.
      companyId: null,
      companyName: null,
      baseFee: 5,
      // Sem bandeirada no payload, a coluna entra com o default do banco — que
      // e o que preserva o comportamento das tabelas criadas antes do campo.
      includedDistanceKm: 0,
      perKmFee: 1.5,
      minimumFee: 8,
      returnFee: 3,
      driverCommissionPercentage: null,
      active: true,
      createdAt: expect.any(String),
    });
  });

  it('admin cria uma segunda tabela para o mesmo serviço, e a primeira é desativada automaticamente', async () => {
    const response = await request(app.getHttpServer())
      .post('/admin/pricing-tables')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ serviceTypeId, baseFee: 6, perKmFee: 1.8 })
      .expect(201);

    expect(response.body.active).toBe(true);
    expect(response.body.minimumFee).toBeNull();
    expect(response.body.returnFee).toBeNull();

    const first = await prisma.pricingTable.findUnique({ where: { id: firstPricingTableId } });
    expect(first?.active).toBe(false);
  });

  it('admin cria tabela com bandeirada e ela volta na resposta', async () => {
    const response = await request(app.getHttpServer())
      .post('/admin/pricing-tables')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ serviceTypeId, baseFee: 8, includedDistanceKm: 3, perKmFee: 1.5 })
      .expect(201);

    expect(response.body.includedDistanceKm).toBe(3);
  });

  it('recusa bandeirada negativa', async () => {
    await request(app.getHttpServer())
      .post('/admin/pricing-tables')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ serviceTypeId, baseFee: 8, includedDistanceKm: -1, perKmFee: 1.5 })
      .expect(400);
  });

  it('exige uma divisão própria ao criar preço personalizado', async () => {
    await request(app.getHttpServer())
      .post('/admin/pricing-tables')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        serviceTypeId,
        companyId,
        baseFee: 8,
        perKmFee: 1.5,
      })
      .expect(400);
  });

  it('recusa divisão personalizada fora de 0 a 100', async () => {
    await request(app.getHttpServer())
      .post('/admin/pricing-tables')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        serviceTypeId,
        companyId,
        baseFee: 8,
        perKmFee: 1.5,
        driverCommissionPercentage: 101,
      })
      .expect(400);
  });

  it('recusa divisão personalizada com mais de duas casas decimais', async () => {
    await request(app.getHttpServer())
      .post('/admin/pricing-tables')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        serviceTypeId,
        companyId,
        baseFee: 8,
        perKmFee: 1.5,
        driverCommissionPercentage: 72.555,
      })
      .expect(400);
  });

  it('recusa divisão personalizada em uma tabela geral', async () => {
    await request(app.getHttpServer())
      .post('/admin/pricing-tables')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        serviceTypeId,
        baseFee: 8,
        perKmFee: 1.5,
        driverCommissionPercentage: 70,
      })
      .expect(400);
  });

  it('admin lista tabelas de preço filtrando por serviceTypeId e active', async () => {
    const response = await request(app.getHttpServer())
      .get('/admin/pricing-tables')
      .query({ serviceTypeId, active: 'true' })
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(response.body).toHaveLength(1);
    expect(response.body[0].active).toBe(true);
  });

  it('cria, persiste e devolve a divisão personalizada da empresa', async () => {
    const response = await request(app.getHttpServer())
      .post('/admin/pricing-tables')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        serviceTypeId,
        companyId,
        baseFee: 4,
        perKmFee: 1.2,
        driverCommissionPercentage: 72.5,
      })
      .expect(201);

    expect(response.body).toEqual(
      expect.objectContaining({
        companyId,
        companyName: `Loja Preço E2E ${uniqueSuffix}`,
        driverCommissionPercentage: 72.5,
        active: true,
      }),
    );
    const persisted = await prisma.pricingTable.findUniqueOrThrow({
      where: { id: response.body.id },
    });
    expect(Number(persisted.driverCommissionPercentage)).toBe(72.5);
  });

  it('rejeita desativar uma tabela já inativa com 409', async () => {
    await request(app.getHttpServer())
      .patch(`/admin/pricing-tables/${firstPricingTableId}/deactivate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);
  });

  it('retorna 404 ao desativar uma tabela inexistente', async () => {
    await request(app.getHttpServer())
      .patch('/admin/pricing-tables/00000000-0000-0000-0000-000000000000/deactivate')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
  });

  it('atualiza tabela geral ativa in-place sem criar nova linha e limpa campos opcionais', async () => {
    const activeBefore = await prisma.pricingTable.findFirstOrThrow({
      where: { serviceTypeId, companyId: null, active: true },
    });
    const countBefore = await prisma.pricingTable.count({ where: { serviceTypeId } });

    const response = await request(app.getHttpServer())
      .patch(`/admin/pricing-tables/${activeBefore.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        baseFee: 9.5,
        includedDistanceKm: 4,
        perKmFee: 2.25,
        minimumFee: null,
        returnFee: null,
      })
      .expect(200);

    expect(response.body).toEqual(
      expect.objectContaining({
        id: activeBefore.id,
        active: true,
        baseFee: 9.5,
        includedDistanceKm: 4,
        perKmFee: 2.25,
        minimumFee: null,
        returnFee: null,
        driverCommissionPercentage: null,
      }),
    );
    expect(await prisma.pricingTable.count({ where: { serviceTypeId } })).toBe(countBefore);
  });

  it('valida payload e escopo ao atualizar tabela de preços', async () => {
    const activeGeneral = await prisma.pricingTable.findFirstOrThrow({
      where: { serviceTypeId, companyId: null, active: true },
    });
    const activeCompany = await prisma.pricingTable.findFirstOrThrow({
      where: { serviceTypeId, companyId, active: true },
    });

    await request(app.getHttpServer())
      .patch(`/admin/pricing-tables/${activeGeneral.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/admin/pricing-tables/${activeGeneral.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ driverCommissionPercentage: 70 })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/admin/pricing-tables/00000000-0000-0000-0000-000000000000')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ baseFee: 10 })
      .expect(404);

    const updatedCompany = await request(app.getHttpServer())
      .patch(`/admin/pricing-tables/${activeCompany.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ baseFee: 6.5, driverCommissionPercentage: 75.25 })
      .expect(200);

    expect(updatedCompany.body).toEqual(
      expect.objectContaining({
        id: activeCompany.id,
        baseFee: 6.5,
        driverCommissionPercentage: 75.25,
        active: true,
      }),
    );
  });

  it('exclui tabela inativa e tabela ativa e retorna 404 para inexistente', async () => {
    const activeGeneral = await prisma.pricingTable.findFirstOrThrow({
      where: { serviceTypeId, companyId: null, active: true },
    });

    await request(app.getHttpServer())
      .delete(`/admin/pricing-tables/${firstPricingTableId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(204);
    expect(await prisma.pricingTable.findUnique({ where: { id: firstPricingTableId } })).toBeNull();

    await request(app.getHttpServer())
      .delete(`/admin/pricing-tables/${activeGeneral.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(204);
    expect(await prisma.pricingTable.findUnique({ where: { id: activeGeneral.id } })).toBeNull();

    await request(app.getHttpServer())
      .delete('/admin/pricing-tables/00000000-0000-0000-0000-000000000000')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
  });
});
