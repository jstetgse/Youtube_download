import { resolve } from 'node:path';
import { tmpdir } from 'node:os';

function positive(name: string, fallback: number, max = Number.MAX_SAFE_INTEGER) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1 || value > max) throw new Error('Invalid ' + name);
  return value;
}

export function config() {
  const origin = new URL(process.env.APP_ORIGIN ?? '');
  const passwordHash = process.env.APP_PASSWORD_HASH ?? '';
  const secret = process.env.SESSION_SECRET ?? '';
  if (origin.origin !== process.env.APP_ORIGIN ||
      (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname))) ||
      !/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(passwordHash) || secret.length < 32) {
    throw new Error('Invalid APP_ORIGIN, APP_PASSWORD_HASH or SESSION_SECRET');
  }
  const maxUpload = positive('MAX_UPLOAD_BYTES', 200_000_000);
  const maxTemp = positive('MAX_TEMP_BYTES', 1_000_000_000);
  if (maxUpload >= maxTemp) throw new Error('MAX_TEMP_BYTES must exceed MAX_UPLOAD_BYTES');
  return {
    origin: origin.origin, secure: origin.protocol === 'https:', passwordHash, secret, maxUpload, maxTemp,
    conversionMs: positive('CONVERSION_TIMEOUT_SECONDS', 900, 86400) * 1000,
    resultMs: positive('RESULT_TTL_SECONDS', 3600, 604800) * 1000,
    root: resolve(process.env.MEDIA_WORK_DIR ?? tmpdir(), 'media-downloader-jobs'),
  };
}

export type Settings = ReturnType<typeof config>;
