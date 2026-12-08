import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { assertValidRuntimeEnvironment } from '../../common/runtime-environment';

try {
  if (assertValidRuntimeEnvironment() !== 'sandbox') {
    throw new Error('A migration do Sandbox exige APP_ENVIRONMENT=sandbox.');
  }

  const result = spawnSync(
    process.execPath,
    [
      require.resolve('prisma/build/index.js'),
      'migrate',
      'deploy',
      '--schema',
      join(__dirname, '../../../prisma/schema.prisma'),
    ],
    { stdio: 'inherit' },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Falha na migration do Sandbox.');
  process.exitCode = 1;
}
