import net from 'node:net';
import os from 'node:os';

function probeTcpPort(host: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    const socket = net.createConnection({ host, port });
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

/**
 * Procura impressoras térmicas na rede local (sub-redes IPv4 privadas do computador)
 * escutando na porta TCP informada (padrão 9100).
 */
export async function discoverNetworkPrinters(port = 9100, timeoutMs = 450): Promise<string[]> {
  const ifaces = os.networkInterfaces();
  const prefixes = new Set<string>();
  const localIps = new Set<string>();

  for (const entries of Object.values(ifaces)) {
    for (const info of entries ?? []) {
      if (info.family !== 'IPv4' || info.internal) continue;
      localIps.add(info.address);
      const parts = info.address.split('.');
      if (parts.length === 4) {
        prefixes.add(`${parts[0]}.${parts[1]}.${parts[2]}`);
      }
    }
  }

  const candidates: string[] = [];
  for (const prefix of prefixes) {
    for (let host = 1; host <= 254; host += 1) {
      const ip = `${prefix}.${host}`;
      if (!localIps.has(ip)) candidates.push(ip);
    }
  }

  const found: string[] = [];
  const batchSize = 48;
  for (let i = 0; i < candidates.length; i += batchSize) {
    const slice = candidates.slice(i, i + batchSize);
    const results = await Promise.all(
      slice.map(async (ip) => ((await probeTcpPort(ip, port, timeoutMs)) ? ip : null)),
    );
    for (const ip of results) {
      if (ip) found.push(ip);
    }
  }

  return found;
}

/**
 * Envia bytes ESC/POS diretamente para uma impressora térmica de rede (TCP/IP, porta padrão 9100).
 */
export async function sendRawToTcpPrinter(
  host: string,
  port: number,
  data: Buffer,
  timeoutMs = 10_000,
): Promise<void> {
  const cleanHost = host.trim();
  if (!cleanHost) {
    throw new Error('Informe o IP ou hostname da impressora de rede.');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Porta TCP da impressora inválida (use 9100 como padrão).');
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve();
    };

    const socket = net.createConnection({ host: cleanHost, port });
    socket.setTimeout(timeoutMs);

    socket.once('timeout', () => {
      finish(
        new Error(
          `Tempo esgotado ao conectar à impressora de rede ${cleanHost}:${port}. Verifique o cabo/Wi-Fi e o IP.`,
        ),
      );
    });

    socket.once('error', (err) => {
      finish(new Error(`Falha na impressora de rede ${cleanHost}:${port}: ${err.message}`));
    });

    socket.once('connect', () => {
      socket.write(data, (writeErr) => {
        if (writeErr) {
          finish(new Error(`Erro ao enviar comanda para ${cleanHost}:${port}: ${writeErr.message}`));
          return;
        }
        socket.end(() => finish());
      });
    });
  });
}
