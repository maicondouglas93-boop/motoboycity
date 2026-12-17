import { setTimeout as delay } from 'node:timers/promises';
import koffi, { type KoffiFunc } from 'koffi';

const BEEP_FREQUENCY_HZ = 880;
const BEEP_DURATION_MS = 180;
const BEEP_GAP_MS = 160;

let beep: KoffiFunc<(frequency: number, duration: number) => number> | undefined;

function playWindowsBeep(): Promise<void> {
  const play = (beep ??= koffi.load('kernel32.dll').func('__stdcall', 'Beep', 'int', [
    'uint32',
    'uint32',
  ]));

  return new Promise<void>((resolve, reject) => {
    play.async(BEEP_FREQUENCY_HZ, BEEP_DURATION_MS, (error: unknown, played: number) => {
      if (error) reject(error);
      else if (!played) reject(new Error('O Windows não conseguiu tocar o som.'));
      else resolve();
    });
  });
}

export function createOrderSound(playBeep = playWindowsBeep): () => Promise<void> {
  let pending = Promise.resolve();

  return () => {
    const playback = pending.then(async () => {
      await playBeep();
      await delay(BEEP_GAP_MS);
      await playBeep();
    });
    // Dá espaço entre avisos que chegam juntos e permite novas tentativas após erro.
    pending = playback.then(() => delay(BEEP_GAP_MS), () => undefined);
    return playback;
  };
}
