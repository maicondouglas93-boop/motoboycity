import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { isSandboxEnvironment } from '../common/runtime-environment';
import type { PartnerQuotePrice } from '../deliveries/deliveries.service';
import { PartnerApiException } from './partner-api.exception';

const VALIDITY_MS = 15 * 60 * 1000;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const TOKEN_PREFIX = 'q1.';
const ALGORITHM = 'aes-256-gcm';

interface QuoteTokenPayload {
  expiresAt: number;
  price: PartnerQuotePrice;
}

@Injectable()
export class PartnerQuoteTokenService {
  private readonly key: Buffer;

  constructor(config: ConfigService) {
    const environment = isSandboxEnvironment() ? 'sandbox' : 'production';
    this.key = createHmac('sha256', config.getOrThrow<string>('JWT_SECRET'))
      .update(`motoboycity:partner-quote:${environment}:v1`)
      .digest();
  }

  issue(price: PartnerQuotePrice, context: string): { quoteToken: string; expiresAt: string } {
    const expiresAt = Date.now() + VALIDITY_MS;
    const payload: QuoteTokenPayload = { expiresAt, price };
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.key, nonce, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(context));
    const encrypted = Buffer.concat([
      cipher.update(JSON.stringify(payload), 'utf8'),
      cipher.final(),
    ]);
    const token = Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64url');
    return { quoteToken: `${TOKEN_PREFIX}${token}`, expiresAt: new Date(expiresAt).toISOString() };
  }

  read(token: string, context: string): PartnerQuotePrice {
    let payload: QuoteTokenPayload;
    try {
      const encoded = token.slice(TOKEN_PREFIX.length);
      const bytes = Buffer.from(encoded, 'base64url');
      if (
        !token.startsWith(TOKEN_PREFIX) ||
        bytes.toString('base64url') !== encoded ||
        bytes.length <= NONCE_BYTES + TAG_BYTES
      ) {
        throw new Error('Formato de cotação inválido.');
      }
      const decipher = createDecipheriv(ALGORITHM, this.key, bytes.subarray(0, NONCE_BYTES), {
        authTagLength: TAG_BYTES,
      });
      decipher.setAAD(Buffer.from(context));
      decipher.setAuthTag(bytes.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES));
      const decoded = Buffer.concat([
        decipher.update(bytes.subarray(NONCE_BYTES + TAG_BYTES)),
        decipher.final(),
      ]);
      payload = JSON.parse(decoded.toString('utf8')) as QuoteTokenPayload;
    } catch {
      throw new PartnerApiException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'INVALID_QUOTE',
        message:
          'A cotação é inválida ou não corresponde aos dados do pedido. Solicite uma nova cotação.',
      });
    }

    if (payload.expiresAt <= Date.now()) {
      throw new PartnerApiException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'QUOTE_EXPIRED',
        message: 'A cotação expirou. Solicite uma nova cotação.',
      });
    }
    return payload.price;
  }
}
