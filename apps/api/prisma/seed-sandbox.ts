import { PrismaClient } from '@prisma/client';
import {
  assertSafeSandboxSeedEnv,
  runSandboxSeed,
} from '../src/partner-api/sandbox/sandbox-seed';

async function main(): Promise<void> {
  // Falha antes de instanciar PrismaClient caso falte APP_ENVIRONMENT=sandbox
  // ou SANDBOX_SEED_CONFIRM, impedindo qualquer tentativa de conexão acidental.
  assertSafeSandboxSeedEnv(process.env);

  const prisma = new PrismaClient();
  try {
    const result = await runSandboxSeed(prisma, process.env);

    console.log('Seed do Sandbox concluído com sucesso:');
    console.log(`- Empresa: ${result.companyTradeName} (${result.companyId})`);
    console.log(`- Região: ${result.regionId}`);
    console.log(`- Modalidade padrão: ${result.serviceTypeId}`);
    console.log(`- Tabela de preços: ${result.pricingTableId}`);
    console.log(`- Endereço primário de coleta: ${result.primaryAddressId}`);
    console.log(
      `- Credencial (${result.apiKeyAction}): prefixo=${result.keyPrefix}, partnerSystem=${result.partnerSystem}, scopes=${result.scopes.join(', ')}`,
    );

    if (result.rawApiKey) {
      console.log('');
      console.log('=== API KEY SANDBOX (EXIBIDA UMA ÚNICA VEZ) ===');
      console.log(result.rawApiKey);
      console.log('=================================================');
      console.log(
        'Armazene este valor apenas no canal seguro de homologação. Ele NÃO foi gravado em claro no banco nem em arquivos.',
      );
    } else {
      console.log(
        '- Chave ativa existente preservada; segredo não pode ser reexibido (defina SANDBOX_ROTATE_KEY=true para rotacionar).',
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[sandbox-seed] ${message}`);
  process.exitCode = 1;
});
