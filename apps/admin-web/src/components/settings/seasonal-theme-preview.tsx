import type { CSSProperties } from 'react';
import type { SeasonalHolidayTheme } from '@motoboycity/types';
import { SEASONAL_HOLIDAY_METADATA } from '@motoboycity/validation';
import estilos from './seasonal-theme-preview.module.css';

interface PreviewPalette {
  bannerBg: string;
  bannerBorder: string;
  badgeBg: string;
  badgeText: string;
  titleColor: string;
  subtitleColor: string;
  garlandColors: readonly string[];
  particleColors: readonly string[];
  motionKind: 'fall' | 'rise' | 'twinkle';
}

const PREVIEW_PALETTES: Record<SeasonalHolidayTheme, PreviewPalette> = {
  ANO_NOVO: {
    bannerBg: 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 52%, #e0f2fe 100%)',
    bannerBorder: 'rgba(180, 83, 9, 0.28)',
    badgeBg: '#92400e',
    badgeText: '#fffbeb',
    titleColor: '#78350f',
    subtitleColor: '#713f12',
    garlandColors: ['#d97706', '#f59e0b', '#0284c7', '#fbbf24', '#0f766e'],
    particleColors: ['#d97706', '#f59e0b', '#fbbf24', '#0284c7'],
    motionKind: 'twinkle',
  },
  CARNAVAL: {
    bannerBg: 'linear-gradient(135deg, #f5f3ff 0%, #fdf2f8 48%, #fefce8 100%)',
    bannerBorder: 'rgba(124, 58, 237, 0.26)',
    badgeBg: '#6d28d9',
    badgeText: '#ffffff',
    titleColor: '#4c1d95',
    subtitleColor: '#6b21a8',
    garlandColors: ['#7c3aed', '#ec4899', '#f59e0b', '#06b6d4', '#16a34a'],
    particleColors: ['#7c3aed', '#ec4899', '#f59e0b', '#06b6d4', '#16a34a'],
    motionKind: 'fall',
  },
  PASCOA: {
    bannerBg: 'linear-gradient(135deg, #faf5ff 0%, #fef9c3 55%, #ecfdf5 100%)',
    bannerBorder: 'rgba(147, 51, 234, 0.24)',
    badgeBg: '#7e22ce',
    badgeText: '#ffffff',
    titleColor: '#581c87',
    subtitleColor: '#6b21a8',
    garlandColors: ['#a855f7', '#f59e0b', '#f472b6', '#34d399', '#38bdf8'],
    particleColors: ['#a855f7', '#f472b6', '#f59e0b', '#10b981', '#38bdf8'],
    motionKind: 'fall',
  },
  DIA_DAS_MAES: {
    bannerBg: 'linear-gradient(135deg, #fdf2f8 0%, #fff1f2 55%, #fefce8 100%)',
    bannerBorder: 'rgba(190, 24, 93, 0.24)',
    badgeBg: '#9d174d',
    badgeText: '#ffffff',
    titleColor: '#831843',
    subtitleColor: '#9d174d',
    garlandColors: ['#db2777', '#f472b6', '#fb7185', '#f59e0b', '#f9a8d4'],
    particleColors: ['#ec4899', '#f472b6', '#fb7185', '#fda4af'],
    motionKind: 'fall',
  },
  DIA_DOS_NAMORADOS: {
    bannerBg: 'linear-gradient(135deg, #fff1f2 0%, #ffe4e6 55%, #fdf2f8 100%)',
    bannerBorder: 'rgba(190, 18, 60, 0.26)',
    badgeBg: '#9f1239',
    badgeText: '#ffffff',
    titleColor: '#881337',
    subtitleColor: '#9f1239',
    garlandColors: ['#e11d48', '#fb7185', '#be123c', '#fda4af', '#f43f5e'],
    particleColors: ['#e11d48', '#f43f5e', '#fb7185', '#be123c'],
    motionKind: 'rise',
  },
  FESTA_JUNINA: {
    bannerBg: 'linear-gradient(135deg, #fff7ed 0%, #fef3c7 52%, #ecfeff 100%)',
    bannerBorder: 'rgba(194, 65, 12, 0.28)',
    badgeBg: '#9a3412',
    badgeText: '#fff7ed',
    titleColor: '#7c2d12',
    subtitleColor: '#9a3412',
    garlandColors: ['#ea580c', '#eab308', '#dc2626', '#16a34a', '#2563eb'],
    particleColors: ['#f97316', '#facc15', '#ea580c', '#ef4444'],
    motionKind: 'rise',
  },
  DIA_DOS_PAIS: {
    bannerBg: 'linear-gradient(135deg, #eff6ff 0%, #e0f2fe 58%, #fef3c7 100%)',
    bannerBorder: 'rgba(29, 78, 216, 0.24)',
    badgeBg: '#1e40af',
    badgeText: '#ffffff',
    titleColor: '#1e3a8a',
    subtitleColor: '#1e40af',
    garlandColors: ['#1e3a8a', '#2563eb', '#d97706', '#0f766e', '#60a5fa'],
    particleColors: ['#1d4ed8', '#3b82f6', '#d97706', '#0f766e'],
    motionKind: 'twinkle',
  },
  INDEPENDENCIA: {
    bannerBg: 'linear-gradient(135deg, #f0fdf4 0%, #fef9c3 55%, #eff6ff 100%)',
    bannerBorder: 'rgba(21, 128, 61, 0.26)',
    badgeBg: '#166534',
    badgeText: '#ffffff',
    titleColor: '#14532d',
    subtitleColor: '#166534',
    garlandColors: ['#15803d', '#eab308', '#1d4ed8', '#16a34a', '#facc15'],
    particleColors: ['#15803d', '#eab308', '#1d4ed8', '#22c55e'],
    motionKind: 'fall',
  },
  DIA_DAS_CRIANCAS: {
    bannerBg: 'linear-gradient(135deg, #e0f2fe 0%, #fef9c3 48%, #fce7f3 100%)',
    bannerBorder: 'rgba(2, 132, 199, 0.26)',
    badgeBg: '#0369a1',
    badgeText: '#ffffff',
    titleColor: '#0c4a6e',
    subtitleColor: '#0369a1',
    garlandColors: ['#0284c7', '#f97316', '#eab308', '#ec4899', '#22c55e'],
    particleColors: ['#0284c7', '#f97316', '#eab308', '#ec4899', '#22c55e'],
    motionKind: 'rise',
  },
  NATAL: {
    bannerBg: 'linear-gradient(135deg, #fef2f2 0%, #f0fdf4 55%, #fffbeb 100%)',
    bannerBorder: 'rgba(185, 28, 28, 0.26)',
    badgeBg: '#991b1b',
    badgeText: '#ffffff',
    titleColor: '#7f1d1d',
    subtitleColor: '#14532d',
    garlandColors: ['#dc2626', '#15803d', '#d97706', '#2563eb', '#dc2626'],
    particleColors: ['#dc2626', '#15803d', '#d97706', '#94a3b8'],
    motionKind: 'fall',
  },
};

const PREVIEW_PARTICLES = [
  { left: '8%', top: '26%', sway: '12px', duration: '5.5s', delay: '-0.8s' },
  { left: '22%', top: '58%', sway: '-10px', duration: '6.2s', delay: '-2.1s' },
  { left: '39%', top: '22%', sway: '14px', duration: '5.8s', delay: '-3.4s' },
  { left: '56%', top: '64%', sway: '-12px', duration: '6.6s', delay: '-1.5s' },
  { left: '74%', top: '30%', sway: '11px', duration: '5.2s', delay: '-4.0s' },
  { left: '89%', top: '52%', sway: '-13px', duration: '6.1s', delay: '-2.7s' },
] as const;

export function SeasonalThemePreview({
  holiday,
  animationsEnabled,
  customMessage,
  note,
}: {
  holiday: SeasonalHolidayTheme | null;
  animationsEnabled: boolean;
  customMessage: string | null;
  note?: string | null;
}) {
  if (!holiday) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-muted/30 p-5 text-sm text-muted-foreground">
        <p className="font-semibold text-admin-deep">Home das empresas sem enfeites</p>
        <p className="mt-1">
          A central operacional das empresas permanece com o visual padrão, sem banner ou
          animações sazonais.
        </p>
      </div>
    );
  }

  const meta = SEASONAL_HOLIDAY_METADATA[holiday];
  const palette = PREVIEW_PALETTES[holiday];
  const message = customMessage?.trim() || meta.defaultMessage;
  const positions = [36, 98, 160, 222, 284, 346, 408, 470, 532, 594, 656, 718, 780, 842, 904];
  const particleClass =
    palette.motionKind === 'rise'
      ? estilos['particleRise']
      : palette.motionKind === 'twinkle'
        ? estilos['particleTwinkle']
        : estilos['particleFall'];

  return (
    <div className="space-y-2">
      {note && <p className="text-xs font-medium text-muted-foreground">{note}</p>}
      <div
        role="region"
        aria-label={`Prévia do tema ${meta.name}`}
        className={`${estilos['banner']} relative overflow-hidden rounded-2xl border shadow-xs`}
        style={{ background: palette.bannerBg, borderColor: palette.bannerBorder }}
      >
        {animationsEnabled && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            {PREVIEW_PARTICLES.map((slot, index) => (
              <span
                key={slot.left}
                className={`absolute size-2.5 rounded-full ${particleClass}`}
                style={
                  {
                    left: slot.left,
                    top: palette.motionKind === 'twinkle' ? slot.top : '0%',
                    backgroundColor:
                      palette.particleColors[index % palette.particleColors.length] ??
                      meta.accentHex,
                    animationDelay: slot.delay,
                    ['--particle-duration']: slot.duration,
                    ['--particle-sway']: slot.sway,
                  } as CSSProperties
                }
              />
            ))}
          </div>
        )}

        <div className="relative z-10">
          <svg
            viewBox="0 0 940 30"
            preserveAspectRatio="none"
            aria-hidden="true"
            className={`pointer-events-none block h-6 w-full ${animationsEnabled ? estilos['garland'] : ''}`}
          >
            <path
              d="M0 4 Q 117 14, 235 5 T 470 5 T 705 5 T 940 4"
              fill="none"
              stroke="rgba(16, 37, 47, 0.2)"
              strokeWidth="1.4"
            />
            {positions.map((x, index) => {
              const color = palette.garlandColors[index % palette.garlandColors.length] ?? meta.accentHex;
              if (holiday === 'NATAL' || holiday === 'ANO_NOVO') {
                return (
                  <circle
                    key={x}
                    cx={x}
                    cy={16}
                    r={5.5}
                    fill={color}
                    className={animationsEnabled ? estilos['garlandLight'] : undefined}
                    style={{ animationDelay: `${(index % 5) * 0.35}s` }}
                  />
                );
              }
              return (
                <polygon
                  key={x}
                  points={`${x - 13},7 ${x + 13},7 ${x},25`}
                  fill={color}
                  opacity="0.9"
                />
              );
            })}
          </svg>

          <div className="flex flex-col gap-1 px-4 pt-1 pb-4 sm:px-5">
            <span
              className="w-fit rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide uppercase"
              style={{ backgroundColor: palette.badgeBg, color: palette.badgeText }}
            >
              {meta.badge}
            </span>
            <p className="text-base font-bold sm:text-lg" style={{ color: palette.titleColor }}>
              {meta.defaultTitle}
            </p>
            <p className="text-xs leading-relaxed sm:text-sm" style={{ color: palette.subtitleColor }}>
              {message}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
