import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { getAllowedOrigins } from './cors';
import { resolveTrustProxy } from './trust-proxy';

/**
 * Configura os middlewares globais HTTP da API (`trust proxy`, `helmet` e CORS)
 * de forma única para o bootstrap e para testes de integração HTTP.
 */
export function configureApiHttp(app: NestExpressApplication): void {
  app.set('trust proxy', resolveTrustProxy());
  app.use(helmet());
  app.enableCors({ origin: getAllowedOrigins() });
}
