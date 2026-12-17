import net from 'node:net';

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
