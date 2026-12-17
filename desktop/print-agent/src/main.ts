import path from 'node:path';
import { app, BrowserWindow, ipcMain, Menu, nativeImage, safeStorage, Tray } from 'electron';
import { PrintAgentClient } from './client/print-agent-client';
import { LocalConfigStore } from './config/store-config';
import { createOrderSound } from './order-sound';
import { PrinterDispatcher } from './printers/printer-dispatcher';
import { discoverNetworkPrinters } from './printers/tcp-printer';
import { listWindowsPrinters } from './printers/windows-raw-printer';
import type { AgentLocalConfig, AgentStatusSnapshot, PrintLogEntry } from './types';

const APP_VERSION = app.getVersion();
const playOrderSound = createOrderSound();

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let trayHintShown = false;

let configStore!: LocalConfigStore;
let currentConfig!: AgentLocalConfig;
let dispatcher!: PrinterDispatcher;
let client!: PrintAgentClient;

function assetPath(file: string): string {
  return path.join(__dirname, '..', 'assets', file);
}

/** Impressão silenciosa via driver Windows (fallback para impressoras não-ESC/POS). */
async function printHtmlSilently(params: {
  printerName: string;
  html: string;
  copies: number;
}): Promise<void> {
  const target = params.printerName.trim();
  if (!target) {
    throw new Error('Selecione uma impressora Windows antes de imprimir.');
  }

  const win = new BrowserWindow({
    show: false,
    width: 320,
    height: 600,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
    },
  });

  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(params.html)}`);
    for (let copy = 0; copy < params.copies; copy += 1) {
      await new Promise<void>((resolve, reject) => {
        win.webContents.print(
          {
            silent: true,
            deviceName: target,
            printBackground: true,
            margins: { marginType: 'none' },
          },
          (success, failureReason) => {
            if (success) resolve();
            else reject(new Error(failureReason || 'Falha ao imprimir via driver do Windows.'));
          },
        );
      });
    }
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

function applyAutoStart(enabled: boolean): void {
  if (!app.isPackaged) return;
  try {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      args: ['--minimized'],
    });
  } catch {
    // Ignora caso a política do sistema bloqueie login item
  }
}

function trayIconForStatus(status: AgentStatusSnapshot): Electron.NativeImage {
  const file =
    status.state === 'CONNECTED'
      ? 'tray-online.png'
      : status.state === 'PAUSED' || status.state === 'CONNECTING'
        ? 'tray-paused.png'
        : 'tray-offline.png';
  return nativeImage.createFromPath(assetPath(file));
}

function statusSummary(status: AgentStatusSnapshot): string {
  switch (status.state) {
    case 'CONNECTED':
      return status.storeName
        ? `Conectado — ${status.storeName}`
        : 'Conectado — aguardando pedidos';
    case 'CONNECTING':
      return 'Conectando ao servidor...';
    case 'PAUSED':
      return 'Impressão pausada';
    case 'ERROR':
      return `Erro: ${status.lastError || 'sem conexão'}`;
    default:
      return 'Aguardando configuração';
  }
}

function refreshTray(status: AgentStatusSnapshot): void {
  if (!tray) return;
  tray.setImage(trayIconForStatus(status));
  tray.setToolTip(`MOTOboyCity Impressão\n${statusSummary(status)}`);

  const menu = Menu.buildFromTemplate([
    { label: `MOTOboyCity Impressão v${APP_VERSION}`, enabled: false },
    { label: statusSummary(status), enabled: false },
    { type: 'separator' },
    {
      label: 'Abrir painel',
      click: () => showMainWindow(),
    },
    {
      label: 'Testar impressão',
      click: () => {
        void dispatcher
          .printTest(status.storeName || 'MOTOboyCity', currentConfig)
          .catch(() => showMainWindow());
      },
    },
    {
      label: currentConfig.paused ? 'Retomar impressão automática' : 'Pausar impressão automática',
      click: () => {
        currentConfig = { ...currentConfig, paused: !currentConfig.paused };
        configStore.save(currentConfig);
        void client.start(currentConfig);
      },
    },
    {
      label: 'Iniciar com o Windows',
      type: 'checkbox',
      checked: currentConfig.autoStart,
      click: (item) => {
        currentConfig = { ...currentConfig, autoStart: item.checked };
        configStore.save(currentConfig);
        applyAutoStart(currentConfig.autoStart);
      },
    },
    { type: 'separator' },
    {
      label: 'Sair',
      click: () => {
        isQuitting = true;
        void client.stop().finally(() => app.quit());
      },
    },
  ]);

  tray.setContextMenu(menu);
}

function showMainWindow(): void {
  if (!mainWindow) {
    createMainWindow(true);
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createMainWindow(showImmediately: boolean): void {
  mainWindow = new BrowserWindow({
    width: 640,
    height: 760,
    minWidth: 520,
    minHeight: 620,
    show: showImmediately,
    title: 'MOTOboyCity Impressão',
    icon: assetPath('icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  void mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    mainWindow?.hide();
    if (!trayHintShown && tray && process.platform === 'win32') {
      trayHintShown = true;
      tray.displayBalloon({
        title: 'MOTOboyCity Impressão',
        content: 'O programa continua ativo na bandeja do Windows imprimindo novos pedidos.',
        iconType: 'info',
      });
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/**
 * Lista impressoras instaladas no Windows usando primeiro a API nativa Win32 do Electron
 * (`webContents.getPrintersAsync()`, instantânea e sem PowerShell) e complementa com fallback.
 */
async function listInstalledPrinters(): Promise<string[]> {
  const ordered: string[] = [];
  const seen = new Set<string>();
  const add = (name: string | undefined) => {
    const clean = name?.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    ordered.push(clean);
  };

  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      const nativePrinters = await mainWindow.webContents.getPrintersAsync();
      // Coloca a impressora padrão do Windows primeiro
      const sorted = [...nativePrinters].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
      for (const p of sorted) {
        add(p.name);
      }
    } catch {
      // Continua para fallback do sistema
    }
  }

  if (ordered.length === 0) {
    const fallback = await listWindowsPrinters();
    for (const name of fallback) add(name);
  }

  return ordered;
}

function registerIpcHandlers(): void {
  ipcMain.handle('print-agent:get-state', async () => {
    const printers = await listInstalledPrinters();
    return {
      config: currentConfig,
      status: client.getStatus(),
      logs: client.getLogs(),
      printers,
    };
  });

  ipcMain.handle('print-agent:list-printers', async () => listInstalledPrinters());

  ipcMain.handle('print-agent:discover-network-printers', async (_event, port?: number) => {
    const targetPort = Number(port) > 0 && Number(port) <= 65535 ? Number(port) : 9100;
    return discoverNetworkPrinters(targetPort);
  });

  ipcMain.handle('print-agent:save-config', async (_event, next: AgentLocalConfig) => {
    currentConfig = {
      apiUrl: String(next.apiUrl ?? '').trim(),
      agentKey: String(next.agentKey ?? '').trim(),
      printerMode: next.printerMode,
      printerName: String(next.printerName ?? '').trim(),
      networkHost: String(next.networkHost ?? '').trim(),
      networkPort: Number(next.networkPort) || 9100,
      autoStart: Boolean(next.autoStart),
      paused: Boolean(next.paused),
      orderSoundEnabled: next.orderSoundEnabled === true,
    };
    configStore.save(currentConfig);
    applyAutoStart(currentConfig.autoStart);
    await client.start(currentConfig);
    refreshTray(client.getStatus());
    return { ok: true as const };
  });

  ipcMain.handle(
    'print-agent:test-connection',
    async (_event, params: { apiUrl: string; agentKey: string }) => {
      try {
        const me = await client.testConnection(params.apiUrl, params.agentKey);
        return { ok: true, storeName: me.storeName, keyPrefix: me.keyPrefix };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  );

  ipcMain.handle('print-agent:test-print', async (_event, overrideConfig?: AgentLocalConfig) => {
    try {
      const cfg = overrideConfig ?? currentConfig;
      const storeName = client.getStatus().storeName || 'MOTOboyCity';
      await dispatcher.printTest(storeName, cfg);
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle('print-agent:toggle-pause', async () => {
    currentConfig = { ...currentConfig, paused: !currentConfig.paused };
    configStore.save(currentConfig);
    await client.start(currentConfig);
    refreshTray(client.getStatus());
    return { paused: currentConfig.paused };
  });

  ipcMain.handle('print-agent:test-sound', async () => {
    try {
      await playOrderSound();
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });

  ipcMain.handle('print-agent:sync-now', async () => {
    await client.pollPendingJobs();
    await client.sendHeartbeat();
    return { ok: true as const };
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  void app.whenReady().then(async () => {
    configStore = new LocalConfigStore(app.getPath('userData'), safeStorage);
    currentConfig = configStore.load();
    applyAutoStart(currentConfig.autoStart);

    dispatcher = new PrinterDispatcher({ printHtmlSilently });
    client = new PrintAgentClient({
      appVersion: APP_VERSION,
      dispatcher,
      playOrderSound,
      onStatus: (snapshot: AgentStatusSnapshot) => {
        refreshTray(snapshot);
        mainWindow?.webContents.send('print-agent:status', snapshot);
      },
      onLog: (entry: PrintLogEntry) => {
        mainWindow?.webContents.send('print-agent:log', entry);
      },
    });

    tray = new Tray(trayIconForStatus(client.getStatus()));
    tray.on('double-click', () => showMainWindow());
    refreshTray(client.getStatus());

    registerIpcHandlers();

    const startMinimized =
      process.argv.includes('--minimized') &&
      Boolean(currentConfig.agentKey.trim()) &&
      Boolean(currentConfig.apiUrl.trim());
    createMainWindow(!startMinimized);

    await client.start(currentConfig);
  });

  app.on('window-all-closed', () => {
    // Mantém o programa rodando na bandeja do Windows mesmo sem janelas abertas.
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });
}
