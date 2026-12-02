import { createHmac, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import type { Settings } from './config';

const sessions = new Map<string, number>();
const limits = new Map<string, { count: number; until: number }>();
const lifetime = 86400;

export function limited(key: string, max: number, windowMs: number, increment = true) {
  const now = Date.now();
  for (const [id, entry] of limits) if (entry.until <= now) limits.delete(id);
  const current = limits.get(key) ?? { count: 0, until: now + windowMs };
  if (current.count >= max) return Math.ceil((current.until - now) / 1000);
  if (increment) {
    current.count++;
    limits.set(key, current);
  }
  return 0;
}

function sign(id: string, settings: Settings) {
  return createHmac('sha256', settings.secret).update(id).digest('hex');
}

function equal(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function verifyPassword(password: string, settings: Settings) {
  const [salt, hash] = settings.passwordHash.split(':');
  const digest = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, (error, key) => error ? reject(error) : resolve(key));
  });
  return equal(digest.toString('hex'), hash);
}

function cookie(value: string, seconds: number, settings: Settings) {
  return 'md_session=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
    seconds + (settings.secure ? '; Secure' : '');
}

export function login(settings: Settings) {
  for (const [id, expiry] of sessions) if (expiry <= Date.now()) sessions.delete(id);
  const id = randomUUID();
  sessions.set(id, Date.now() + lifetime * 1000);
  return cookie(id + '.' + sign(id, settings), lifetime, settings);
}

export function session(request: Request, settings: Settings) {
  const token = request.headers.get('cookie')?.match(/(?:^|;\s*)md_session=([^;]+)/)?.[1];
  const [id, signature] = token?.split('.') ?? [];
  return id && signature && (sessions.get(id) ?? 0) > Date.now() && equal(signature, sign(id, settings))
    ? id : null;
}

export function logout(id: string, settings: Settings) {
  sessions.delete(id);
  return cookie('', 0, settings);
}
