import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { LocalConfigStore } from '../src/config/store-config';
import { createOrderSound } from '../src/order-sound';

test('toca dois bipes por aviso e executa os avisos em sequência', async () => {
  let beeps = 0;
  const play = createOrderSound(async () => {
    beeps += 1;
  });

  const first = play();
  const second = play();
  await first;
  assert.equal(beeps, 2);
  await second;
  assert.equal(beeps, 4);
});

test('uma falha de áudio deixa o próximo teste de som tocar', async () => {
  let calls = 0;
  const play = createOrderSound(async () => {
    calls += 1;
    if (calls === 1) throw new Error('sem áudio');
  });

  await assert.rejects(play(), /sem áudio/);
  await play();
  assert.equal(calls, 3);
});

test('carrega configurações antigas e persiste o som desligado', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mbc-print-sound-'));
  try {
    writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ printerName: 'Caixa' }));
    const store = new LocalConfigStore(dir);
    const config = store.load();
    assert.equal(config.orderSoundEnabled, true);

    store.save({ ...config, orderSoundEnabled: false });
    assert.equal(store.load().orderSoundEnabled, false);
    assert.equal(store.load().printerName, 'Caixa');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
