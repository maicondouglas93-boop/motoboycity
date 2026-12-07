import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { getAllowedOrigins } from './cors';
import { isSandboxEnvironment, SANDBOX_ENVIRONMENT_HEADER } from './runtime-environment';
import { resolveTrustProxy } from './trust-proxy';

/**
 * Configura os middlewares globais HTTP da API (`trust proxy`, `helmet` e CORS)
 * de forma única para o bootstrap e para testes de integração HTTP.
 */
export function configureApiHttp(app: NestExpressApplication): void {
  app.set('trust proxy', resolveTrustProxy());
  app.use(helmet());
  app.enableCors({ origin: getAllowedOrigins() });
  if (isSandboxEnvironment()) {
    app.use((_req: Request, res: Response, next: NextFunction) => {
      res.setHeader(SANDBOX_ENVIRONMENT_HEADER, 'sandbox');
      next();
    });
  }
}
