import type { SeasonalHolidayTheme } from '@motoboycity/types';
import estilos from './seasonal-home.module.css';

export type SeasonalMotionKind = 'fall' | 'rise' | 'twinkle';

export interface SeasonalVisualPalette {
  bannerBg: string;
  bannerBorder: string;
  badgeBg: string;
  badgeText: string;
  titleColor: string;
  subtitleColor: string;
  controlBorder: string;
  controlText: string;
  garlandColors: readonly string[];
  particleColors: readonly string[];
  motionKind: SeasonalMotionKind;
}

export const SEASONAL_VISUAL_PALETTES: Record<SeasonalHolidayTheme, SeasonalVisualPalette> = {
  ANO_NOVO: {
    bannerBg: 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 52%, #e0f2fe 100%)',
    bannerBorder: 'rgba(180, 83, 9, 0.28)',
    badgeBg: '#92400e',
    badgeText: '#fffbeb',
    titleColor: '#78350f',
    subtitleColor: '#713f12',
    controlBorder: 'rgba(180, 83, 9, 0.3)',
    controlText: '#78350f',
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
    controlBorder: 'rgba(124, 58, 237, 0.28)',
    controlText: '#5b21b6',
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
    controlBorder: 'rgba(147, 51, 234, 0.28)',
    controlText: '#6b21a8',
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
    controlBorder: 'rgba(190, 24, 93, 0.28)',
    controlText: '#831843',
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
    controlBorder: 'rgba(190, 18, 60, 0.28)',
    controlText: '#881337',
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
    controlBorder: 'rgba(194, 65, 12, 0.28)',
    controlText: '#7c2d12',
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
    controlBorder: 'rgba(29, 78, 216, 0.26)',
    controlText: '#1e3a8a',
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
    controlBorder: 'rgba(21, 128, 61, 0.28)',
    controlText: '#14532d',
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
    controlBorder: 'rgba(2, 132, 199, 0.28)',
    controlText: '#0c4a6e',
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
    controlBorder: 'rgba(185, 28, 28, 0.28)',
    controlText: '#7f1d1d',
    garlandColors: ['#dc2626', '#15803d', '#d97706', '#2563eb', '#dc2626'],
    particleColors: ['#dc2626', '#15803d', '#d97706', '#94a3b8'],
    motionKind: 'fall',
  },
};

export interface ParticleSlot {
  leftPercent: number;
  topPercent: number;
  size: number;
  durationSec: number;
  delaySec: number;
  swayPx: number;
  opacity: number;
}

export const DETERMINISTIC_PARTICLE_SLOTS: readonly ParticleSlot[] = [
  { leftPercent: 4, topPercent: 18, size: 16, durationSec: 11.5, delaySec: -1.2, swayPx: 18, opacity: 0.55 },
  { leftPercent: 12, topPercent: 62, size: 13, durationSec: 13.8, delaySec: -5.4, swayPx: -16, opacity: 0.48 },
  { leftPercent: 20, topPercent: 30, size: 18, durationSec: 10.2, delaySec: -3.1, swayPx: 20, opacity: 0.52 },
  { leftPercent: 28, topPercent: 74, size: 14, durationSec: 12.6, delaySec: -8.2, swayPx: -14, opacity: 0.46 },
  { leftPercent: 36, topPercent: 22, size: 15, durationSec: 14.2, delaySec: -2.5, swayPx: 15, opacity: 0.44 },
  { leftPercent: 45, topPercent: 48, size: 12, durationSec: 11.8, delaySec: -6.8, swayPx: -18, opacity: 0.42 },
  { leftPercent: 54, topPercent: 16, size: 17, durationSec: 10.8, delaySec: -4.1, swayPx: 22, opacity: 0.48 },
  { leftPercent: 63, topPercent: 66, size: 14, durationSec: 13.1, delaySec: -7.5, swayPx: -16, opacity: 0.45 },
  { leftPercent: 72, topPercent: 28, size: 16, durationSec: 11.2, delaySec: -0.9, swayPx: 18, opacity: 0.54 },
  { leftPercent: 80, topPercent: 58, size: 15, durationSec: 12.9, delaySec: -4.9, swayPx: -20, opacity: 0.5 },
  { leftPercent: 88, topPercent: 20, size: 18, durationSec: 10.5, delaySec: -2.2, swayPx: 16, opacity: 0.55 },
  { leftPercent: 94, topPercent: 70, size: 13, durationSec: 13.6, delaySec: -6.1, swayPx: -15, opacity: 0.46 },
];

export function SeasonalGarland({
  theme,
  animated,
}: {
  theme: SeasonalHolidayTheme;
  animated: boolean;
}) {
  const colors = SEASONAL_VISUAL_PALETTES[theme].garlandColors;
  const positions = [36, 98, 160, 222, 284, 346, 408, 470, 532, 594, 656, 718, 780, 842, 904];
  const colorAt = (index: number) => colors[index % colors.length] ?? '#f59e0b';

  return (
    <svg
      viewBox="0 0 940 34"
      preserveAspectRatio="none"
      aria-hidden="true"
      className={`pointer-events-none block h-7 w-full ${animated ? estilos['garland'] : ''}`}
    >
      <path
        d="M0 5 Q 117 16, 235 6 T 470 6 T 705 6 T 940 5"
        fill="none"
        stroke="rgba(16, 37, 47, 0.22)"
        strokeWidth="1.5"
      />
      {positions.map((x, index) => {
        const color = colorAt(index);
        if (theme === 'FESTA_JUNINA') {
          return (
            <polygon
              key={x}
              points={`${x - 15},8 ${x + 15},8 ${x + 13},29 ${x},22 ${x - 13},29`}
              fill={color}
              opacity="0.92"
            />
          );
        }
        if (theme === 'NATAL') {
          return (
            <g key={x}>
              <rect x={x - 3} y={7} width={6} height={5} rx={1} fill="#334155" />
              <circle
                cx={x}
                cy={18}
                r={6.5}
                fill={color}
                className={animated ? estilos['garlandLight'] : undefined}
                style={{ animationDelay: `${(index % 5) * 0.35}s` }}
              />
              <circle cx={x - 2} cy={16} r={1.8} fill="#ffffff" opacity="0.7" />
            </g>
          );
        }
        if (theme === 'PASCOA') {
          return (
            <g key={x}>
              <line x1={x} y1={6} x2={x} y2={11} stroke="rgba(100,116,139,0.5)" strokeWidth="1.2" />
              <ellipse cx={x} cy={20} rx={8} ry={10.5} fill={color} />
              <path
                d={`M${x - 7} 20 Q ${x} 16, ${x + 7} 20`}
                fill="none"
                stroke="#ffffff"
                strokeWidth="1.6"
                opacity="0.82"
              />
            </g>
          );
        }
        if (theme === 'DIA_DOS_NAMORADOS') {
          return (
            <g key={x}>
              <line x1={x} y1={6} x2={x} y2={12} stroke="rgba(190,18,60,0.35)" strokeWidth="1.1" />
              <path
                d={`M${x} 28 C ${x - 11} 21, ${x - 11} 11, ${x - 4.5} 11 C ${x - 1.5} 11, ${x} 13.5, ${x} 15 C ${x} 13.5, ${x + 1.5} 11, ${x + 4.5} 11 C ${x + 11} 11, ${x + 11} 21, ${x} 28 Z`}
                fill={color}
              />
            </g>
          );
        }
        if (theme === 'DIA_DAS_MAES') {
          return (
            <g key={x} transform={`translate(${x} 18)`}>
              {[0, 72, 144, 216, 288].map((deg) => (
                <ellipse
                  key={deg}
                  cx="0"
                  cy="-5.5"
                  rx="3.8"
                  ry="5.2"
                  fill={color}
                  transform={`rotate(${deg})`}
                  opacity="0.9"
                />
              ))}
              <circle cx="0" cy="0" r="3" fill="#fef08a" />
            </g>
          );
        }
        if (theme === 'ANO_NOVO') {
          return (
            <path
              key={x}
              d={`M${x} 8 L${x + 2.8} 16 L${x + 10.5} 16.5 L${x + 4.4} 21.5 L${x + 6.5} 29.5 L${x} 24.8 L${x - 6.5} 29.5 L${x - 4.4} 21.5 L${x - 10.5} 16.5 L${x - 2.8} 16 Z`}
              fill={color}
              className={animated ? estilos['garlandLight'] : undefined}
              style={{ animationDelay: `${(index % 4) * 0.45}s` }}
            />
          );
        }
        if (theme === 'INDEPENDENCIA') {
          return (
            <polygon
              key={x}
              points={`${x - 14},8 ${x + 14},8 ${x},28`}
              fill={color}
              opacity="0.92"
            />
          );
        }
        if (theme === 'DIA_DOS_PAIS') {
          return (
            <polygon
              key={x}
              points={`${x - 12},8 ${x + 12},8 ${x + 12},22 ${x},30 ${x - 12},22`}
              fill={color}
              opacity="0.9"
            />
          );
        }
        if (theme === 'DIA_DAS_CRIANCAS') {
          return (
            <g key={x}>
              <line x1={x} y1={24} x2={x} y2={32} stroke="rgba(51,65,85,0.4)" strokeWidth="1" />
              <ellipse cx={x} cy={16} rx={7.5} ry={9} fill={color} />
              <circle cx={x - 2.2} cy={13} r={1.8} fill="#ffffff" opacity="0.55" />
            </g>
          );
        }
        // Carnaval
        return (
          <g key={x}>
            <polygon points={`${x - 12},8 ${x + 12},8 ${x},27`} fill={color} opacity="0.9" />
            <circle cx={x + 16} cy={18} r={3} fill={colorAt(index + 2)} />
          </g>
        );
      })}
    </svg>
  );
}

export function SeasonalEmblem({
  theme,
  animated,
}: {
  theme: SeasonalHolidayTheme;
  animated: boolean;
}) {
  const wrapperClass = `flex size-12 shrink-0 items-center justify-center rounded-xl bg-white/80 shadow-xs ring-1 ring-black/5 ${
    animated ? estilos['emblem'] : ''
  }`;

  return (
    <div className={wrapperClass} aria-hidden="true">
      <svg viewBox="0 0 48 48" className="size-9">
        {theme === 'PASCOA' && (
          <>
            <ellipse cx="24" cy="25" rx="13" ry="16" fill="#c084fc" />
            <path d="M12 22 Q 24 16, 36 22" fill="none" stroke="#fef08a" strokeWidth="3" />
            <path d="M12 29 Q 24 35, 36 29" fill="none" stroke="#ffffff" strokeWidth="2.5" />
            <circle cx="19" cy="25.5" r="2" fill="#f472b6" />
            <circle cx="29" cy="25.5" r="2" fill="#34d399" />
          </>
        )}
        {theme === 'DIA_DAS_MAES' && (
          <g transform="translate(24 24)">
            {[0, 60, 120, 180, 240, 300].map((deg) => (
              <ellipse
                key={deg}
                cx="0"
                cy="-9"
                rx="5.5"
                ry="8.5"
                fill="#ec4899"
                transform={`rotate(${deg})`}
                opacity="0.9"
              />
            ))}
            <circle cx="0" cy="0" r="5" fill="#facc15" />
          </g>
        )}
        {theme === 'DIA_DOS_NAMORADOS' && (
          <path
            d="M24 39 C 8 29, 8 13, 17 13 C 21 13, 23 16, 24 18 C 25 16, 27 13, 31 13 C 40 13, 40 29, 24 39 Z"
            fill="#e11d48"
          />
        )}
        {theme === 'NATAL' && (
          <>
            <polygon points="24,8 37,33 11,33" fill="#15803d" />
            <rect x="21" y="33" width="6" height="6" rx="1" fill="#78350f" />
            <circle cx="24" cy="9" r="3.5" fill="#facc15" />
            <circle cx="20" cy="23" r="2.6" fill="#dc2626" />
            <circle cx="28" cy="27" r="2.6" fill="#f59e0b" />
            <circle cx="23" cy="30" r="2.2" fill="#ef4444" />
          </>
        )}
        {theme === 'ANO_NOVO' && (
          <>
            <path
              d="M24 7 L28 19 L40 20 L30.5 27.5 L33.5 39 L24 32.5 L14.5 39 L17.5 27.5 L8 20 L20 19 Z"
              fill="#f59e0b"
            />
            <circle cx="38" cy="11" r="2.5" fill="#0284c7" />
            <circle cx="11" cy="11" r="2" fill="#d97706" />
          </>
        )}
        {theme === 'CARNAVAL' && (
          <>
            <path d="M8 20 Q 16 12, 24 18 Q 32 12, 40 20 Q 38 33, 24 30 Q 10 33, 8 20 Z" fill="#7c3aed" />
            <ellipse cx="17" cy="22" rx="4.2" ry="2.8" fill="#ffffff" />
            <ellipse cx="31" cy="22" rx="4.2" ry="2.8" fill="#ffffff" />
            <circle cx="24" cy="11" r="3" fill="#ec4899" />
            <circle cx="17" cy="13" r="2.2" fill="#f59e0b" />
            <circle cx="31" cy="13" r="2.2" fill="#06b6d4" />
          </>
        )}
        {theme === 'FESTA_JUNINA' && (
          <>
            <ellipse cx="24" cy="22" rx="11" ry="13" fill="#ea580c" />
            <path d="M13 22 Q 24 14, 35 22" fill="none" stroke="#facc15" strokeWidth="3.5" />
            <rect x="20" y="34" width="8" height="4" rx="1" fill="#7c2d12" />
            <path d="M21 38 L19 42 M24 38 L24 43 M27 38 L29 42" stroke="#eab308" strokeWidth="2" />
          </>
        )}
        {theme === 'DIA_DOS_PAIS' && (
          <>
            <polygon points="24,10 31,15 24,20 17,15" fill="#1e3a8a" />
            <polygon points="21,20 27,20 30,36 24,41 18,36" fill="#2563eb" />
            <polygon points="10,12 18,17 10,22" fill="#d97706" />
            <polygon points="38,12 30,17 38,22" fill="#d97706" />
          </>
        )}
        {theme === 'INDEPENDENCIA' && (
          <>
            <rect x="8" y="13" width="32" height="22" rx="3" fill="#15803d" />
            <polygon points="24,16 36,24 24,32 12,24" fill="#eab308" />
            <circle cx="24" cy="24" r="5.5" fill="#1d4ed8" />
            <path d="M19 23 Q 24 22, 29 25" fill="none" stroke="#ffffff" strokeWidth="1.5" />
          </>
        )}
        {theme === 'DIA_DAS_CRIANCAS' && (
          <>
            <ellipse cx="18" cy="19" rx="7.5" ry="9.5" fill="#0284c7" />
            <ellipse cx="30" cy="17" rx="7.5" ry="9.5" fill="#f97316" />
            <ellipse cx="24" cy="24" rx="6.5" ry="8" fill="#ec4899" opacity="0.92" />
            <path d="M18 28 Q 20 35, 24 41 M30 26 Q 28 35, 24 41 M24 32 L24 41" fill="none" stroke="#64748b" strokeWidth="1.4" />
          </>
        )}
      </svg>
    </div>
  );
}

export function SeasonalParticleSvg({
  theme,
  color,
  size,
}: {
  theme: SeasonalHolidayTheme;
  color: string;
  size: number;
}) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      {theme === 'DIA_DOS_NAMORADOS' && (
        <path
          d="M12 20 C 4 15, 4 7, 8.5 7 C 10.5 7, 11.5 8.5, 12 9.5 C 12.5 8.5, 13.5 7, 15.5 7 C 20 7, 20 15, 12 20 Z"
          fill={color}
        />
      )}
      {theme === 'PASCOA' && <ellipse cx="12" cy="12" rx="7" ry="9.5" fill={color} />}
      {theme === 'DIA_DAS_MAES' && (
        <ellipse cx="12" cy="12" rx="5.5" ry="9" transform="rotate(28 12 12)" fill={color} />
      )}
      {theme === 'NATAL' && (
        <g stroke={color} strokeWidth="2" strokeLinecap="round">
          <line x1="12" y1="3" x2="12" y2="21" />
          <line x1="3" y1="12" x2="21" y2="12" />
          <line x1="5.5" y1="5.5" x2="18.5" y2="18.5" />
          <line x1="18.5" y1="5.5" x2="5.5" y2="18.5" />
        </g>
      )}
      {(theme === 'ANO_NOVO' || theme === 'DIA_DOS_PAIS' || theme === 'INDEPENDENCIA') && (
        <path
          d="M12 2 L14.8 9 L22 9.5 L16.4 14 L18.2 21.2 L12 17.3 L5.8 21.2 L7.6 14 L2 9.5 L9.2 9 Z"
          fill={color}
        />
      )}
      {theme === 'FESTA_JUNINA' && (
        <polygon points="12,3 20,12 12,21 4,12" fill={color} />
      )}
      {theme === 'CARNAVAL' && (
        <rect x="4" y="8" width="16" height="8" rx="3" transform="rotate(20 12 12)" fill={color} />
      )}
      {theme === 'DIA_DAS_CRIANCAS' && (
        <>
          <ellipse cx="12" cy="10" rx="6.5" ry="8" fill={color} />
          <line x1="12" y1="18" x2="12" y2="23" stroke={color} strokeWidth="1.4" />
        </>
      )}
    </svg>
  );
}
