import fs from 'node:fs';
import path from 'node:path';
import type { AgentLocalConfig, ModoImpressora } from '../types';

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

interface PersistedConfigFile {
  apiUrl: string;
  agentKeyEncrypted?: string;
  agentKeyPlain?: string;
  printerMode: ModoImpressora;
  printerName: string;
  networkHost: string;
  networkPort: number;
  autoStart: boolean;
  paused: boolean;
  orderSoundEnabled: boolean;
}

export const DEFAULT_LOCAL_CONFIG: AgentLocalConfig = {
  apiUrl: 'https://motoboycity-api.onrender.com',
  agentKey: '',
  printerMode: 'WINDOWS_RAW',
  printerName: '',
  networkHost: '',
  networkPort: 9100,
  autoStart: true,
  paused: false,
  orderSoundEnabled: true,
};

export class LocalConfigStore {
  private readonly filePath: string;

  constructor(
    userDataDir: string,
    private readonly safeStorage?: SafeStorageLike,
  ) {
    this.filePath = path.join(userDataDir, 'config.json');
  }

  load(): AgentLocalConfig {
    if (!fs.existsSync(this.filePath)) {
      return { ...DEFAULT_LOCAL_CONFIG };
    }
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<PersistedConfigFile>;
      let agentKey = '';
      if (raw.agentKeyEncrypted && this.safeStorage?.isEncryptionAvailable()) {
        try {
          agentKey = this.safeStorage.decryptString(Buffer.from(raw.agentKeyEncrypted, 'base64'));
        } catch {
          agentKey = '';
        }
      } else if (typeof raw.agentKeyPlain === 'string') {
        agentKey = raw.agentKeyPlain;
      }

      const mode: ModoImpressora =
        raw.printerMode === 'WINDOWS_RAW' ||
        raw.printerMode === 'NETWORK_TCP' ||
        raw.printerMode === 'WINDOWS_DRIVER'
          ? raw.printerMode
          : 'WINDOWS_RAW';

      return {
        apiUrl: typeof raw.apiUrl === 'string' ? raw.apiUrl : DEFAULT_LOCAL_CONFIG.apiUrl,
        agentKey,
        printerMode: mode,
        printerName: typeof raw.printerName === 'string' ? raw.printerName : '',
        networkHost: typeof raw.networkHost === 'string' ? raw.networkHost : '',
        networkPort:
          typeof raw.networkPort === 'number' && raw.networkPort > 0 ? raw.networkPort : 9100,
        autoStart: typeof raw.autoStart === 'boolean' ? raw.autoStart : true,
        paused: typeof raw.paused === 'boolean' ? raw.paused : false,
        orderSoundEnabled:
          typeof raw.orderSoundEnabled === 'boolean'
            ? raw.orderSoundEnabled
            : DEFAULT_LOCAL_CONFIG.orderSoundEnabled,
      };
    } catch {
      return { ...DEFAULT_LOCAL_CONFIG };
    }
  }

  save(config: AgentLocalConfig): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const data: PersistedConfigFile = {
      apiUrl: config.apiUrl.trim(),
      printerMode: config.printerMode,
      printerName: config.printerName.trim(),
      networkHost: config.networkHost.trim(),
      networkPort: Number(config.networkPort) || 9100,
      autoStart: Boolean(config.autoStart),
      paused: Boolean(config.paused),
      orderSoundEnabled: config.orderSoundEnabled,
    };

    const trimmedKey = config.agentKey.trim();
    if (trimmedKey) {
      if (this.safeStorage?.isEncryptionAvailable()) {
        data.agentKeyEncrypted = this.safeStorage.encryptString(trimmedKey).toString('base64');
      } else {
        data.agentKeyPlain = trimmedKey;
      }
    }

    fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), 'utf8');
  }
}
