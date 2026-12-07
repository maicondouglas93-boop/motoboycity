import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApiHttp } from './common/configure-api-http';
import { assertValidRuntimeEnvironment } from './common/runtime-environment';

async function bootstrap(): Promise<void> {
  const appEnvironment = assertValidRuntimeEnvironment();
  if (appEnvironment === 'sandbox') {
    new Logger('Bootstrap').warn(
      'API iniciada em modo SANDBOX (APP_ENVIRONMENT=sandbox): sem Redis externo, sem workers BullMQ/agendadores e com credenciais isoladas (mbc_test_).',
    );
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApiHttp(app);
  const port = process.env['API_PORT'] ?? process.env['PORT'] ?? 3333;
  await app.listen(port);
}

void bootstrap();
