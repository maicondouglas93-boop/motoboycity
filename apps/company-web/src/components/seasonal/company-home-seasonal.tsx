'use client';

import { useSyncExternalStore } from 'react';
import { Pause, Play } from 'lucide-react';
import type { CompanySeasonalThemeState } from '@motoboycity/types';
import { SEASONAL_HOLIDAY_METADATA } from '@motoboycity/validation';
import estilos from './seasonal-home.module.css';
import {
  DETERMINISTIC_PARTICLE_SLOTS,
  SEASONAL_VISUAL_PALETTES,
  SeasonalEmblem,
  SeasonalGarland,
  SeasonalParticleSvg,
} from './seasonal-theme-visuals';

const STORAGE_KEY = 'mbc:home:seasonal-animations-paused';
const listeners = new Set<() => void>();

function readPausedLocally(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function subscribePausedLocally(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function setPausedLocally(paused: boolean): void {
  try {
    if (paused) {
      window.sessionStorage.setItem(STORAGE_KEY, '1');
    } else {
      window.sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Sem sessionStorage disponível: mantém apenas o estado padrão.
  }
  for (const listener of listeners) listener();
}

export function CompanyHomeSeasonal({
  theme,
  preview = false,
}: {
  theme?: CompanySeasonalThemeState | null;
  preview?: boolean;
}) {
  const pausedLocally = useSyncExternalStore(
    subscribePausedLocally,
    readPausedLocally,
    () => false,
  );

  const activeTheme = theme?.activeTheme ?? null;
  if (!theme || !activeTheme) return null;

  const meta = SEASONAL_HOLIDAY_METADATA[activeTheme];
  const palette = SEASONAL_VISUAL_PALETTES[activeTheme];
  const effectiveAnimations = theme.animationsEnabled && (preview || !pausedLocally);
  const message = theme.customMessage?.trim() || meta.defaultMessage;
  const particleClass =
    palette.motionKind === 'rise'
      ? preview
        ? estilos['previewRise']
        : estilos['particleRise']
      : palette.motionKind === 'twinkle'
        ? estilos['particleTwinkle']
        : preview
          ? estilos['previewFall']
          : estilos['particleFall'];

  const particles = (
    <div
      data-testid="seasonal-particles"
      aria-hidden="true"
      className={`${estilos['particlesLayer']} ${
        preview ? 'absolute inset-0 overflow-hidden' : 'fixed inset-0 z-30 overflow-hidden'
      }`}
    >
      {DETERMINISTIC_PARTICLE_SLOTS.map((slot, index) => {
        const color = palette.particleColors[index % palette.particleColors.length] ?? meta.accentHex;
        const style = {
          left: `${slot.leftPercent}%`,
          top:
            preview || palette.motionKind === 'twinkle'
              ? `${slot.topPercent}%`
              : palette.motionKind === 'rise'
                ? '0%'
                : '-4%',
          animationDuration: `${preview ? Math.max(4, slot.durationSec * 0.55) : slot.durationSec}s`,
          animationDelay: `${slot.delaySec}s`,
          ['--particle-duration' as string]: `${Math.max(4, slot.durationSec * 0.55)}s`,
          ['--particle-sway' as string]: `${slot.swayPx}px`,
          ['--particle-opacity' as string]: String(slot.opacity),
        } as React.CSSProperties;

        return (
          <span key={index} className={`absolute ${particleClass}`} style={style}>
            <SeasonalParticleSvg
              theme={activeTheme}
              color={color}
              size={preview ? Math.round(slot.size * 0.85) : slot.size}
            />
          </span>
        );
      })}
    </div>
  );

  return (
    <>
      {effectiveAnimations && !preview && particles}

      <section
        role="region"
        aria-label={`Tema comemorativo: ${meta.name}`}
        className={`${estilos['banner']} relative overflow-hidden rounded-2xl border shadow-xs`}
        style={{
          background: palette.bannerBg,
          borderColor: palette.bannerBorder,
        }}
      >
        {effectiveAnimations && preview && particles}

        <div className="relative z-10">
          <SeasonalGarland theme={activeTheme} animated={effectiveAnimations} />

          <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-1 pb-3.5 sm:px-5">
            <div className="flex min-w-0 items-center gap-3.5">
              <SeasonalEmblem theme={activeTheme} animated={effectiveAnimations} />
              <div className="min-w-0 space-y-0.5">
                <span
                  className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide uppercase"
                  style={{
                    backgroundColor: palette.badgeBg,
                    color: palette.badgeText,
                  }}
                >
                  {meta.badge}
                </span>
                <p
                  className="text-base leading-tight font-bold sm:text-lg"
                  style={{ color: palette.titleColor }}
                >
                  {meta.defaultTitle}
                </p>
                <p
                  className="text-xs leading-relaxed text-pretty sm:text-sm"
                  style={{ color: palette.subtitleColor }}
                >
                  {message}
                </p>
              </div>
            </div>

            {!preview && theme.animationsEnabled && (
              <button
                type="button"
                onClick={() => setPausedLocally(!pausedLocally)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border bg-white/80 px-2.5 py-1.5 text-xs font-medium backdrop-blur-xs transition-colors hover:bg-white focus-visible:ring-2 focus-visible:outline-none"
                style={{
                  borderColor: palette.controlBorder,
                  color: palette.controlText,
                }}
              >
                {pausedLocally ? (
                  <>
                    <Play className="size-3.5" aria-hidden="true" />
                    Ativar animações
                  </>
                ) : (
                  <>
                    <Pause className="size-3.5" aria-hidden="true" />
                    Pausar animações
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
