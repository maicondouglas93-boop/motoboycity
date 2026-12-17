import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import koffi from 'koffi';

const execFileAsync = promisify(execFile);

interface WinspoolBindings {
  OpenPrinterW: (printerName: string, outHandle: [unknown], pDefault: null) => boolean;
  StartDocPrinterW: (
    hPrinter: unknown,
    level: number,
    docInfo: { pDocName: string; pOutputFile: string | null; pDatatype: string },
  ) => number;
  StartPagePrinter: (hPrinter: unknown) => boolean;
  WritePrinter: (hPrinter: unknown, data: Uint8Array, size: number, outWritten: [number]) => boolean;
  EndPagePrinter: (hPrinter: unknown) => boolean;
  EndDocPrinter: (hPrinter: unknown) => boolean;
  ClosePrinter: (hPrinter: unknown) => boolean;
  GetLastError: () => number;
}

let cachedBindings: WinspoolBindings | null = null;

function loadWinspool(): WinspoolBindings {
  if (process.platform !== 'win32') {
    throw new Error('Impressão RAW via spooler Windows está disponível apenas no Windows.');
  }
  if (cachedBindings) return cachedBindings;

  const winspool = koffi.load('winspool.drv');
  const kernel32 = koffi.load('kernel32.dll');

  const HANDLE = koffi.pointer('MBC_PRINTER_HANDLE', koffi.opaque());
  const DOC_INFO_1W = koffi.struct('MBC_DOC_INFO_1W', {
    pDocName: 'str16',
    pOutputFile: 'str16',
    pDatatype: 'str16',
  });

  cachedBindings = {
    OpenPrinterW: winspool.func('__stdcall', 'OpenPrinterW', 'bool', [
      'str16',
      koffi.out(koffi.pointer(HANDLE)),
      'void *',
    ]),
    StartDocPrinterW: winspool.func('__stdcall', 'StartDocPrinterW', 'uint32', [
      HANDLE,
      'uint32',
      koffi.pointer(DOC_INFO_1W),
    ]),
    StartPagePrinter: winspool.func('__stdcall', 'StartPagePrinter', 'bool', [HANDLE]),
    WritePrinter: winspool.func('__stdcall', 'WritePrinter', 'bool', [
      HANDLE,
      'uint8 *',
      'uint32',
      koffi.out(koffi.pointer('uint32')),
    ]),
    EndPagePrinter: winspool.func('__stdcall', 'EndPagePrinter', 'bool', [HANDLE]),
    EndDocPrinter: winspool.func('__stdcall', 'EndDocPrinter', 'bool', [HANDLE]),
    ClosePrinter: winspool.func('__stdcall', 'ClosePrinter', 'bool', [HANDLE]),
    GetLastError: kernel32.func('__stdcall', 'GetLastError', 'uint32', []),
  };

  return cachedBindings;
}

/** Lista os nomes das impressoras instaladas no Windows usando múltiplos fallbacks compatíveis. */
export async function listWindowsPrinters(): Promise<string[]> {
  if (process.platform !== 'win32') return [];

  const commands: Array<{ bin: string; args: string[] }> = [
    {
      bin: 'powershell.exe',
      args: [
        '-NoProfile',
        '-NonInteractive',
        '-WindowStyle',
        'Hidden',
        '-Command',
        'Get-CimInstance -ClassName Win32_Printer | Select-Object -ExpandProperty Name',
      ],
    },
    {
      bin: 'powershell.exe',
      args: [
        '-NoProfile',
        '-NonInteractive',
        '-WindowStyle',
        'Hidden',
        '-Command',
        'Get-Printer | Select-Object -ExpandProperty Name',
      ],
    },
    {
      bin: 'wmic.exe',
      args: ['printer', 'get', 'name'],
    },
  ];

  for (const cmd of commands) {
    try {
      const { stdout } = await execFileAsync(cmd.bin, cmd.args, {
        timeout: 12_000,
        windowsHide: true,
      });
      const names = stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => Boolean(line) && line.toLowerCase() !== 'name');
      if (names.length > 0) {
        return [...new Set(names)];
      }
    } catch {
      // Tenta o próximo método
    }
  }

  return [];
}

/**
 * Envia bytes ESC/POS diretamente para a fila RAW do Windows (`winspool.drv`).
 * Funciona com qualquer impressora térmica USB/Serial/Compartilhada instalada no Windows
 * (Elgin i8/i9, Bematech, Epson, Daruma, etc.) sem diálogo e sem distorção de margens.
 */
export function sendRawToWindowsPrinter(
  printerName: string,
  data: Buffer,
  docName = 'MOTOboyCity Comanda',
): void {
  const trimmedName = printerName.trim();
  if (!trimmedName) {
    throw new Error('Selecione uma impressora Windows antes de imprimir.');
  }

  const api = loadWinspool();
  const handleOut: [unknown] = [null];
  const opened = api.OpenPrinterW(trimmedName, handleOut, null);
  if (!opened || !handleOut[0]) {
    const code = api.GetLastError();
    throw new Error(
      `Não foi possível abrir a impressora "${trimmedName}" (erro Win32 ${code}). Confira se ela está instalada e conectada.`,
    );
  }

  const handle = handleOut[0];
  let docStarted = false;
  let pageStarted = false;

  try {
    const jobId = api.StartDocPrinterW(handle, 1, {
      pDocName: docName,
      pOutputFile: null,
      pDatatype: 'RAW',
    });
    if (!jobId) {
      const code = api.GetLastError();
      throw new Error(`Falha ao iniciar documento RAW na impressora "${trimmedName}" (erro Win32 ${code}).`);
    }
    docStarted = true;

    if (!api.StartPagePrinter(handle)) {
      const code = api.GetLastError();
      throw new Error(`Falha ao iniciar página na impressora "${trimmedName}" (erro Win32 ${code}).`);
    }
    pageStarted = true;

    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const writtenOut: [number] = [0];
    if (!api.WritePrinter(handle, bytes, bytes.byteLength, writtenOut)) {
      const code = api.GetLastError();
      throw new Error(`Falha ao gravar bytes na impressora "${trimmedName}" (erro Win32 ${code}).`);
    }
    if (writtenOut[0] !== bytes.byteLength) {
      throw new Error(
        `Impressão incompleta em "${trimmedName}" (${writtenOut[0]} de ${bytes.byteLength} bytes enviados).`,
      );
    }
  } finally {
    if (pageStarted) {
      try {
        api.EndPagePrinter(handle);
      } catch {
        // Ignora erro no fechamento
      }
    }
    if (docStarted) {
      try {
        api.EndDocPrinter(handle);
      } catch {
        // Ignora erro no fechamento
      }
    }
    try {
      api.ClosePrinter(handle);
    } catch {
      // Ignora erro no fechamento
    }
  }
}
