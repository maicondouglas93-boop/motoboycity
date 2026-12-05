import * as fs from 'node:fs';
import * as path from 'node:path';
import { getAbsoluteFSPath } from 'swagger-ui-dist';

export const ALLOWED_SWAGGER_UI_ASSETS: ReadonlyMap<string, string> = new Map([
  ['swagger-ui.css', 'text/css; charset=utf-8'],
  ['swagger-ui-bundle.js', 'application/javascript; charset=utf-8'],
  ['favicon-32x32.png', 'image/png'],
  ['favicon-16x16.png', 'image/png'],
]);

export interface CachedSwaggerAsset {
  readonly contentType: string;
  readonly content: Buffer;
}

const OPENAPI_RELATIVE_PATH = path.join('docs', 'openapi', 'partner-api.yaml');

let cachedOpenApiYaml: string | null = null;
let openApiYamlInFlight: Promise<string> | null = null;
const cachedSwaggerAssets = new Map<string, CachedSwaggerAsset>();
const swaggerAssetInFlight = new Map<string, Promise<CachedSwaggerAsset | null>>();

/**
 * Limpa explicitamente o cache em memória da documentação OpenAPI e dos
 * assets estáticos do Swagger UI (útil para invalidação controlada e testes).
 */
export function clearPartnerDocsCache(): void {
  cachedOpenApiYaml = null;
  openApiYamlInFlight = null;
  cachedSwaggerAssets.clear();
  swaggerAssetInFlight.clear();
}

/**
 * Localiza o contrato único `docs/openapi/partner-api.yaml` tanto em execução
 * a partir de `apps/api/src` (dev/Jest) quanto de `apps/api/dist` (build).
 */
export function resolvePartnerOpenApiPath(): string {
  const candidates = [
    path.resolve(__dirname, '../../../../..', OPENAPI_RELATIVE_PATH),
    path.resolve(__dirname, '../../../../../..', OPENAPI_RELATIVE_PATH),
    path.resolve(__dirname, '../../../..', OPENAPI_RELATIVE_PATH),
    path.resolve(process.cwd(), OPENAPI_RELATIVE_PATH),
    path.resolve(process.cwd(), '../..', OPENAPI_RELATIVE_PATH),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }

  throw new Error(
    `Arquivo OpenAPI da Partner API não encontrado (${OPENAPI_RELATIVE_PATH}).`,
  );
}

export async function loadPartnerOpenApiYaml(): Promise<string> {
  if (cachedOpenApiYaml !== null) {
    return cachedOpenApiYaml;
  }

  if (openApiYamlInFlight !== null) {
    return openApiYamlInFlight;
  }

  openApiYamlInFlight = (async () => {
    const filePath = resolvePartnerOpenApiPath();
    const content = await fs.promises.readFile(filePath, 'utf8');
    cachedOpenApiYaml = content;
    return content;
  })().finally(() => {
    openApiYamlInFlight = null;
  });

  return openApiYamlInFlight;
}

export async function readSwaggerUiAsset(
  fileName: string,
): Promise<CachedSwaggerAsset | null> {
  const contentType = ALLOWED_SWAGGER_UI_ASSETS.get(fileName);
  if (!contentType) {
    return null;
  }

  const cached = cachedSwaggerAssets.get(fileName);
  if (cached) {
    return cached;
  }

  const inFlight = swaggerAssetInFlight.get(fileName);
  if (inFlight) {
    return inFlight;
  }

  const pending = (async () => {
    const assetPath = path.join(getAbsoluteFSPath(), fileName);
    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(assetPath);
    } catch {
      return null;
    }
    if (!stat.isFile()) {
      return null;
    }

    const content = await fs.promises.readFile(assetPath);
    const asset: CachedSwaggerAsset = { contentType, content };
    cachedSwaggerAssets.set(fileName, asset);
    return asset;
  })().finally(() => {
    swaggerAssetInFlight.delete(fileName);
  });

  swaggerAssetInFlight.set(fileName, pending);
  return pending;
}
