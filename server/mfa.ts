import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PERIOD_SECONDS = 30;
const DIGITS = 6;

/** Secreto TOTP aleatorio de 160 bits en Base32 (sin relleno). */
export function generateTotpSecret(): string {
  const bytes = randomBytes(20);
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/=+$/g, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error('Secreto TOTP inválido');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function hotp(secret: string, counter: number): string {
  const key = base32Decode(secret);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', key).update(msg).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 10 ** DIGITS).padStart(DIGITS, '0');
}

/** Código de 6 dígitos para el instante indicado (por defecto, ahora). */
export function totpCode(secret: string, nowMs = Date.now()): string {
  return hotp(secret, Math.floor(nowMs / 1000 / PERIOD_SECONDS));
}

/**
 * Verifica un código TOTP de 6 dígitos permitiendo ±1 paso (30 s) de desfase
 * de reloj. Devuelve el paso que coincidió, o null. Si se indica el último
 * paso ya aceptado, rechaza códigos de ese paso o anteriores para impedir
 * la reutilización del mismo código.
 */
export function verifyTotpCode(
  secret: string,
  token: string,
  nowMs = Date.now(),
  lastUsedStep: number | null = null,
): number | null {
  const digits = token.trim();
  if (!/^\d{6}$/.test(digits)) return null;
  const current = Math.floor(nowMs / 1000 / PERIOD_SECONDS);
  let matched: number | null = null;
  for (let delta = -1; delta <= 1; delta++) {
    const step = current + delta;
    if (step < 0) continue;
    if (lastUsedStep !== null && step <= lastUsedStep) continue;
    const expected = hotp(secret, step);
    const a = Buffer.from(digits);
    const b = Buffer.from(expected);
    if (a.length === b.length && timingSafeEqual(a, b)) matched = step;
  }
  return matched;
}

export function buildOtpauthUrl(input: {
  secret: string;
  accountName: string;
  issuer: string;
}): string {
  const issuer = input.issuer || 'IA Local';
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(input.accountName)}`;
  const params = new URLSearchParams({
    secret: input.secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(DIGITS),
    period: String(PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}
