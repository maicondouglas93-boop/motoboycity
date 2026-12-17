import { contextBridge, ipcRenderer } from 'electron';
import type { AgentLocalConfig, AgentStatusSnapshot, PrintLogEntry } from './types';

export interface PrintAgentBridge {
  getState(): Promise<{
    config: AgentLocalConfig;
    status: AgentStatusSnapshot;
    logs: PrintLogEntry[];
    printers: string[];
  }>;
  listPrinters(): Promise<string[]>;
  discoverNetworkPrinters(port?: number): Promise<string[]>;
  saveConfig(config: AgentLocalConfig): Promise<{ ok: true }>;
  testConnection(params: { apiUrl: string; agentKey: string }): Promise<{
    ok: boolean;
    storeName?: string;
    keyPrefix?: string;
    error?: string;
  }>;
  testPrint(config?: AgentLocalConfig): Promise<{ ok: boolean; error?: string }>;
  testSound(): Promise<{ ok: boolean }>;
  togglePause(): Promise<{ paused: boolean }>;
  syncNow(): Promise<{ ok: true }>;
  onStatus(listener: (status: AgentStatusSnapshot) => void): () => void;
  onLog(listener: (entry: PrintLogEntry) => void): () => void;
}

const bridge: PrintAgentBridge = {
  getState: () => ipcRenderer.invoke('print-agent:get-state'),
  listPrinters: () => ipcRenderer.invoke('print-agent:list-printers'),
  discoverNetworkPrinters: (port) =>
    ipcRenderer.invoke('print-agent:discover-network-printers', port),
  saveConfig: (config) => ipcRenderer.invoke('print-agent:save-config', config),
  testConnection: (params) => ipcRenderer.invoke('print-agent:test-connection', params),
  testPrint: (config) => ipcRenderer.invoke('print-agent:test-print', config),
  testSound: () => ipcRenderer.invoke('print-agent:test-sound'),
  togglePause: () => ipcRenderer.invoke('print-agent:toggle-pause'),
  syncNow: () => ipcRenderer.invoke('print-agent:sync-now'),
  onStatus: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, status: AgentStatusSnapshot) =>
      listener(status);
    ipcRenderer.on('print-agent:status', handler);
    return () => ipcRenderer.off('print-agent:status', handler);
  },
  onLog: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, entry: PrintLogEntry) => listener(entry);
    ipcRenderer.on('print-agent:log', handler);
    return () => ipcRenderer.off('print-agent:log', handler);
  },
};

contextBridge.exposeInMainWorld('printAgent', bridge);
