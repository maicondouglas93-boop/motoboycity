import {
  Injectable,
  Logger,
  Optional,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { CompanySeasonalThemeState, SeasonalHolidayTheme } from '@motoboycity/types';
import {
  SEASONAL_HOLIDAY_METADATA,
  getSaoPauloIsoDate,
  resolveActiveSeasonalHoliday,
} from '@motoboycity/validation';
import { AdminPlatformSettingsService } from '../../admin/platform-settings/admin-platform-settings.service';
import { isBackgroundJobsEnabled } from '../../common/runtime-environment';
import { RealtimeGateway } from '../../realtime/realtime.gateway';

@Injectable()
export class CompanySeasonalThemeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CompanySeasonalThemeService.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastSyncedDateIso: string | null = null;
  private lastResolvedAutoTheme: SeasonalHolidayTheme | null = null;

  constructor(
    private readonly platformSettings: AdminPlatformSettingsService,
    @Optional() private readonly realtimeGateway?: RealtimeGateway,
  ) {}

  onModuleInit(): void {
    const now = new Date();
    this.lastSyncedDateIso = getSaoPauloIsoDate(now);
    this.lastResolvedAutoTheme = resolveActiveSeasonalHoliday('AUTO', now);

    if (!isBackgroundJobsEnabled()) return;

    this.timer = setInterval(() => {
      void this.syncCalendarTransition().catch((error: unknown) => {
        this.logger.warn(
          `Não foi possível sincronizar a virada automática do tema sazonal: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
    }, 60_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async getCurrent(now: Date = new Date()): Promise<CompanySeasonalThemeState> {
    const settings = await this.platformSettings.get();
    const setting = settings.companyHomeTheme;
    return {
      setting,
      activeTheme: resolveActiveSeasonalHoliday(setting, now),
      animationsEnabled: settings.companyHomeThemeAnimations,
      customMessage: settings.companyHomeThemeMessage,
    };
  }

  async syncCalendarTransition(now: Date = new Date()): Promise<boolean> {
    const currentDateIso = getSaoPauloIsoDate(now);
    if (this.lastSyncedDateIso === null) {
      this.lastSyncedDateIso = currentDateIso;
      this.lastResolvedAutoTheme = resolveActiveSeasonalHoliday('AUTO', now);
      return false;
    }

    if (currentDateIso === this.lastSyncedDateIso) {
      return false;
    }

    const previousAutoTheme = this.lastResolvedAutoTheme;
    const nextAutoTheme = resolveActiveSeasonalHoliday('AUTO', now);
    if (previousAutoTheme === nextAutoTheme) {
      this.lastSyncedDateIso = currentDateIso;
      return false;
    }

    const state = await this.getCurrent(now);
    this.lastSyncedDateIso = currentDateIso;
    this.lastResolvedAutoTheme = nextAutoTheme;

    if (state.setting !== 'AUTO') {
      return false;
    }

    this.realtimeGateway?.emitSeasonalThemeChanged?.(state);
    if (state.activeTheme && previousAutoTheme) {
      this.realtimeGateway?.emitAdminActivity?.(
        `Tema sazonal trocado automaticamente: ${SEASONAL_HOLIDAY_METADATA[state.activeTheme].name}.`,
      );
    } else if (state.activeTheme) {
      this.realtimeGateway?.emitAdminActivity?.(
        `Tema sazonal ativado automaticamente: ${SEASONAL_HOLIDAY_METADATA[state.activeTheme].name}.`,
      );
    } else if (previousAutoTheme) {
      this.realtimeGateway?.emitAdminActivity?.(
        `Tema sazonal desativado automaticamente ao fim de ${SEASONAL_HOLIDAY_METADATA[previousAutoTheme].name}.`,
      );
    }
    return true;
  }
}
