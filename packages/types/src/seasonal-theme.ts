export type SeasonalHolidayTheme =
  | 'ANO_NOVO'
  | 'CARNAVAL'
  | 'PASCOA'
  | 'DIA_DAS_MAES'
  | 'DIA_DOS_NAMORADOS'
  | 'FESTA_JUNINA'
  | 'DIA_DOS_PAIS'
  | 'INDEPENDENCIA'
  | 'DIA_DAS_CRIANCAS'
  | 'NATAL';

export type SeasonalThemeSetting = 'NONE' | 'AUTO' | SeasonalHolidayTheme;

export interface CompanySeasonalThemeState {
  setting: SeasonalThemeSetting;
  activeTheme: SeasonalHolidayTheme | null;
  animationsEnabled: boolean;
  customMessage: string | null;
}
