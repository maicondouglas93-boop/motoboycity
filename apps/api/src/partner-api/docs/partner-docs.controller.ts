import {
  Controller,
  Get,
  HttpStatus,
  NotFoundException,
  Param,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { isSandboxEnvironment } from '../../common/runtime-environment';
import {
  PARTNER_DOCS_CSS,
  renderPartnerDocsHtml,
  renderPartnerDocsInitScript,
} from './partner-docs.assets';
import {
  buildPartnerDocsCsp,
  isPartnerDocsEnabled,
  isPartnerDocsTryItOutEnabled,
} from './partner-docs.config';
import { loadPartnerOpenApiYaml, readSwaggerUiAsset } from './partner-docs.loader';

export const PARTNER_DOCS_THROTTLE = { default: { limit: 60, ttl: 60_000 } };
export const PARTNER_DOCS_ASSETS_THROTTLE = { default: { limit: 180, ttl: 60_000 } };

function assertDocsEnabled(): void {
  if (!isPartnerDocsEnabled()) {
    throw new NotFoundException();
  }
}

@Controller('partner')
@Throttle(PARTNER_DOCS_THROTTLE)
export class PartnerDocsController {
  @Get('docs')
  getDocsHtml(@Res({ passthrough: true }) res: Response): string {
    assertDocsEnabled();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', buildPartnerDocsCsp());
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return renderPartnerDocsHtml({
      tryItOutEnabled: isPartnerDocsTryItOutEnabled(),
      sandbox: isSandboxEnvironment(),
    });
  }

  @Get('openapi.yaml')
  async getOpenApiYaml(@Res({ passthrough: true }) res: Response): Promise<string> {
    assertDocsEnabled();
    res.setHeader('Content-Type', 'application/yaml; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return loadPartnerOpenApiYaml();
  }

  @Get('docs/partner-docs.css')
  getDocsStylesheet(@Res({ passthrough: true }) res: Response): string {
    assertDocsEnabled();
    res.setHeader('Content-Type', 'text/css; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return PARTNER_DOCS_CSS;
  }

  @Get('docs/swagger-init.js')
  getSwaggerInitScript(@Res({ passthrough: true }) res: Response): string {
    assertDocsEnabled();
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return renderPartnerDocsInitScript({
      tryItOutEnabled: isPartnerDocsTryItOutEnabled(),
    });
  }

  @Get('docs/assets/:file')
  @Throttle(PARTNER_DOCS_ASSETS_THROTTLE)
  async getSwaggerAsset(@Param('file') file: string, @Res() res: Response): Promise<void> {
    assertDocsEnabled();
    const asset = await readSwaggerUiAsset(file);
    if (!asset) {
      throw new NotFoundException();
    }
    res.setHeader('Content-Type', asset.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.status(HttpStatus.OK).send(asset.content);
  }
}
