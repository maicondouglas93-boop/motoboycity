import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { getAllowedOrigins } from './common/cors';
import { resolveTrustProxy } from './common/trust-proxy';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.set('trust proxy', resolveTrustProxy());
  app.use(helmet());
  app.enableCors({ origin: getAllowedOrigins() });
  const port = process.env['API_PORT'] ?? process.env['PORT'] ?? 3333;
  await app.listen(port);
}

void bootstrap();
