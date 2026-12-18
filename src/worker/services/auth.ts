import type { Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Env } from '../types';

export const SESSION_COOKIE_NAME = 'cnp_admin_session';
const SESSION_TTL_SEC = 60 * 60 * 24 * 30; // 30 dni

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hmacSha256Hex(secret: string, payload: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return toHex(sig);
}

/** Porównanie w stałym czasie, odporne na timing attacks */
export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const va = new Uint8Array(ha);
  const vb = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < va.length; i++) {
    diff |= va[i] ^ vb[i];
  }
  return diff === 0 && a.length === b.length;
}

function getSessionSecret(env: Env): string {
  return env.SESSION_SECRET || env.ADMIN_PASSWORD || 'dev-insecure-fallback-secret-change-me';
}

export function getExpectedAdminPassword(env: Env): string {
  return env.ADMIN_PASSWORD || 'admin1234';
}

export async function verifyAdminPassword(env: Env, password: string): Promise<boolean> {
  const expected = getExpectedAdminPassword(env);
  return constantTimeEqual(password, expected);
}

export async function createSessionToken(env: Env, nowMs: number = Date.now()): Promise<string> {
  const exp = Math.floor(nowMs / 1000) + SESSION_TTL_SEC;
  const nonceBytes = new Uint8Array(8);
  crypto.getRandomValues(nonceBytes);
  const nonce = toHex(nonceBytes.buffer);
  const payload = `admin.${exp}.${nonce}`;
  const sig = await hmacSha256Hex(getSessionSecret(env), payload);
  return `${payload}.${sig}`;
}

export async function verifySessionToken(
  env: Env,
  token: string | undefined,
  nowMs: number = Date.now(),
): Promise<boolean> {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 4) return false;
  const [role, expStr, nonce, sig] = parts;
  if (role !== 'admin') return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(nowMs / 1000)) return false;
  const payload = `${role}.${expStr}.${nonce}`;
  const expectedSig = await hmacSha256Hex(getSessionSecret(env), payload);
  return constantTimeEqual(sig, expectedSig);
}

export async function setAdminSessionCookie(c: Context<{ Bindings: Env }>): Promise<void> {
  const token = await createSessionToken(c.env);
  const url = new URL(c.req.url);
  const isSecure = url.protocol === 'https:';
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SEC,
  });
}

export function clearAdminSessionCookie(c: Context<{ Bindings: Env }>): void {
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
}

export async function isAdminAuthenticated(c: Context<{ Bindings: Env }>): Promise<boolean> {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  return verifySessionToken(c.env, token);
}

export function generateCancelToken(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return toHex(bytes.buffer);
}
