import {
  computeEasterDate,
  getActiveSeasonalHolidayWindow,
  getMsUntilNextSaoPauloMidnight,
  getNextSeasonalHoliday,
  resolveActiveSeasonalHoliday,
} from '@motoboycity/validation';
import { AdminPlatformSettingsService } from '../../admin/platform-settings/admin-platform-settings.service';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { CompanySeasonalThemeService } from './company-seasonal-theme.service';

describe('CompanySeasonalThemeService', () => {
  let platformSettings: { get: jest.Mock };
  let realtimeGateway: {
    emitSeasonalThemeChanged: jest.Mock;
    emitAdminActivity: jest.Mock;
  };
  let service: CompanySeasonalThemeService;

  beforeEach(() => {
    platformSettings = { get: jest.fn() };
    realtimeGateway = {
      emitSeasonalThemeChanged: jest.fn(),
      emitAdminActivity: jest.fn(),
    };
    service = new CompanySeasonalThemeService(
      platformSettings as unknown as AdminPlatformSettingsService,
      realtimeGateway as unknown as RealtimeGateway,
    );
  });

  it('retorna activeTheme null quando desligado (NONE)', async () => {
    platformSettings.get.mockResolvedValue({
      companyHomeTheme: 'NONE',
      companyHomeThemeAnimations: true,
      companyHomeThemeMessage: null,
    });

    await expect(service.getCurrent(new Date('2027-03-28T15:00:00Z'))).resolves.toEqual({
      setting: 'NONE',
      activeTheme: null,
      animationsEnabled: true,
      customMessage: null,
    });
  });

  it('força o feriado configurado manualmente fora da data do calendário', async () => {
    platformSettings.get.mockResolvedValue({
      companyHomeTheme: 'NATAL',
      companyHomeThemeAnimations: false,
      companyHomeThemeMessage: 'Boas festas a todos!',
    });

    await expect(service.getCurrent(new Date('2027-05-10T15:00:00Z'))).resolves.toEqual({
      setting: 'NATAL',
      activeTheme: 'NATAL',
      animationsEnabled: false,
      customMessage: 'Boas festas a todos!',
    });
  });

  it('resolve automaticamente datas móveis e fixas no fuso America/Sao_Paulo', () => {
    expect(computeEasterDate(2025)).toEqual({ year: 2025, month: 4, day: 20 });
    expect(computeEasterDate(2026)).toEqual({ year: 2026, month: 4, day: 5 });
    expect(computeEasterDate(2027)).toEqual({ year: 2027, month: 3, day: 28 });
    expect(computeEasterDate(2028)).toEqual({ year: 2028, month: 4, day: 16 });

    // Ano Novo (incluindo virada 23:00 BRT = 02:00 UTC do dia seguinte)
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-01-01T02:00:00Z'))).toBe('ANO_NOVO');
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-01-03T18:00:00Z'))).toBe('ANO_NOVO');
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-01-04T15:00:00Z'))).toBeNull();

    // Carnaval 2027 (Páscoa 28/03 -> -51 = 05/02, -46 = 10/02)
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-02-09T15:00:00Z'))).toBe('CARNAVAL');
    // Páscoa 2026 (05/04) e 2027 (28/03)
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2026-04-05T15:00:00Z'))).toBe('PASCOA');
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-03-28T15:00:00Z'))).toBe('PASCOA');
    // Dia das Mães 2027 (2º domingo de maio = 09/05)
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-05-09T15:00:00Z'))).toBe(
      'DIA_DAS_MAES',
    );
    // Dia dos Namorados e Festa Junina
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-06-12T15:00:00Z'))).toBe(
      'DIA_DOS_NAMORADOS',
    );
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-06-24T15:00:00Z'))).toBe(
      'FESTA_JUNINA',
    );
    // Dia dos Pais 2027 (2º domingo de agosto = 08/08)
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-08-08T15:00:00Z'))).toBe(
      'DIA_DOS_PAIS',
    );
    // 7 de Setembro, Dia das Crianças e Natal
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-09-07T15:00:00Z'))).toBe(
      'INDEPENDENCIA',
    );
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-10-12T15:00:00Z'))).toBe(
      'DIA_DAS_CRIANCAS',
    );
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-12-25T15:00:00Z'))).toBe('NATAL');
  });

  it('ativa e desativa exatamente na virada de meia-noite de Brasília', () => {
    // Páscoa 2027: janela 22/03 a 28/03, desativa em 29/03 às 00:00 BRT (03:00 UTC)
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-03-22T02:59:59Z'))).toBeNull();
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-03-22T03:00:00Z'))).toBe('PASCOA');
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-03-29T02:59:59Z'))).toBe('PASCOA');
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-03-29T03:00:00Z'))).toBeNull();

    // Ano Novo: janela contínua 30/12 a 03/01, desativa em 04/01 às 00:00 BRT
    expect(getActiveSeasonalHolidayWindow(new Date('2026-12-30T15:00:00Z'))).toEqual({
      theme: 'ANO_NOVO',
      startsOn: '2026-12-30',
      endsOn: '2027-01-03',
      deactivatesOn: '2027-01-04',
      label: '30/12 a 03/01',
    });
    expect(getActiveSeasonalHolidayWindow(new Date('2027-01-02T15:00:00Z'))).toEqual({
      theme: 'ANO_NOVO',
      startsOn: '2026-12-30',
      endsOn: '2027-01-03',
      deactivatesOn: '2027-01-04',
      label: '30/12 a 03/01',
    });
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-01-04T02:59:59Z'))).toBe('ANO_NOVO');
    expect(resolveActiveSeasonalHoliday('AUTO', new Date('2027-01-04T03:00:00Z'))).toBeNull();

    // Natal 2027 -> próximo Ano Novo 2027/2028
    expect(getNextSeasonalHoliday(new Date('2027-12-27T15:00:00Z'))).toEqual({
      theme: 'ANO_NOVO',
      startsOn: '2027-12-30',
      endsOn: '2028-01-03',
      deactivatesOn: '2028-01-04',
      label: '30/12 a 03/01',
    });

    // 23:59:50 BRT (02:59:50 UTC do dia seguinte) -> ~11,5s até 00:00:01.5 BRT
    expect(getMsUntilNextSaoPauloMidnight(new Date('2027-03-22T02:59:50.000Z'))).toBe(11_500);
  });

  it('usa o modo AUTO no service e indica o próximo feriado quando fora de janela', async () => {
    platformSettings.get.mockResolvedValue({
      companyHomeTheme: 'AUTO',
      companyHomeThemeAnimations: true,
      companyHomeThemeMessage: null,
    });

    await expect(service.getCurrent(new Date('2027-03-28T15:00:00Z'))).resolves.toEqual({
      setting: 'AUTO',
      activeTheme: 'PASCOA',
      animationsEnabled: true,
      customMessage: null,
    });
    expect(getNextSeasonalHoliday(new Date('2027-01-10T15:00:00Z'))).toMatchObject({
      theme: 'CARNAVAL',
      startsOn: '2027-02-05',
      endsOn: '2027-02-10',
      deactivatesOn: '2027-02-11',
    });
  });

  it('emite ativação e desativação automática na virada do calendário sem consultar o banco à toa', async () => {
    platformSettings.get.mockResolvedValue({
      companyHomeTheme: 'AUTO',
      companyHomeThemeAnimations: true,
      companyHomeThemeMessage: null,
    });

    // Inicializa em 21/03 23:59 BRT (sem feriado)
    await expect(service.syncCalendarTransition(new Date('2027-03-22T02:59:00Z'))).resolves.toBe(
      false,
    );
    expect(platformSettings.get).not.toHaveBeenCalled();

    // Mesmo dia: não consulta banco nem emite
    await expect(service.syncCalendarTransition(new Date('2027-03-22T02:59:30Z'))).resolves.toBe(
      false,
    );
    expect(platformSettings.get).not.toHaveBeenCalled();

    // 22/03 00:00 BRT -> ativa Páscoa automaticamente
    await expect(service.syncCalendarTransition(new Date('2027-03-22T03:00:00Z'))).resolves.toBe(
      true,
    );
    expect(platformSettings.get).toHaveBeenCalledTimes(1);
    expect(realtimeGateway.emitSeasonalThemeChanged).toHaveBeenLastCalledWith({
      setting: 'AUTO',
      activeTheme: 'PASCOA',
      animationsEnabled: true,
      customMessage: null,
    });
    expect(realtimeGateway.emitAdminActivity).toHaveBeenLastCalledWith(
      'Tema sazonal ativado automaticamente: Páscoa.',
    );

    // 23/03 00:00 BRT -> continua Páscoa, sem consultar banco nem emitir
    await expect(service.syncCalendarTransition(new Date('2027-03-23T03:00:00Z'))).resolves.toBe(
      false,
    );
    expect(platformSettings.get).toHaveBeenCalledTimes(1);

    // 29/03 00:00 BRT -> desativa Páscoa automaticamente
    await expect(service.syncCalendarTransition(new Date('2027-03-29T03:00:00Z'))).resolves.toBe(
      true,
    );
    expect(platformSettings.get).toHaveBeenCalledTimes(2);
    expect(realtimeGateway.emitSeasonalThemeChanged).toHaveBeenLastCalledWith({
      setting: 'AUTO',
      activeTheme: null,
      animationsEnabled: true,
      customMessage: null,
    });
    expect(realtimeGateway.emitAdminActivity).toHaveBeenLastCalledWith(
      'Tema sazonal desativado automaticamente ao fim de Páscoa.',
    );
  });

  it('não sobrescreve escolha manual ou NONE durante a virada do calendário', async () => {
    await service.syncCalendarTransition(new Date('2027-03-22T02:59:00Z'));

    platformSettings.get.mockResolvedValueOnce({
      companyHomeTheme: 'NONE',
      companyHomeThemeAnimations: true,
      companyHomeThemeMessage: null,
    });
    await expect(service.syncCalendarTransition(new Date('2027-03-22T03:00:00Z'))).resolves.toBe(
      false,
    );
    expect(realtimeGateway.emitSeasonalThemeChanged).not.toHaveBeenCalled();

    platformSettings.get.mockResolvedValueOnce({
      companyHomeTheme: 'NATAL',
      companyHomeThemeAnimations: true,
      companyHomeThemeMessage: null,
    });
    await expect(service.syncCalendarTransition(new Date('2027-03-29T03:00:00Z'))).resolves.toBe(
      false,
    );
    expect(realtimeGateway.emitSeasonalThemeChanged).not.toHaveBeenCalled();
  });
});
