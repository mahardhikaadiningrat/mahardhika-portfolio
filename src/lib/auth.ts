import type { AstroCookies } from 'astro';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createSessionToken, getAdminCredentials } from '../pages/api/auth';

function readEnvToken(): string {
  const fromEnv = process.env.ADMIN_API_TOKEN || import.meta.env.ADMIN_API_TOKEN;
  if (fromEnv) return String(fromEnv).replace(/^["']|["']$/g, '').trim();

  for (const filename of ['.env.local', '.env']) {
    const filePath = path.resolve(process.cwd(), filename);
    if (!fs.existsSync(filePath)) continue;
    const lines = fs.readFileSync(filePath, 'utf-8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      if (trimmed.slice(0, eqIdx).trim() === 'ADMIN_API_TOKEN') {
        return trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      }
    }
  }
  return '';
}

function safeTokenEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function isAdminAuthorized(request: Request, cookies: AstroCookies): boolean {
  const apiToken = readEnvToken();
  if (apiToken) {
    const authHeader = request.headers.get('authorization') || '';
    const bearer = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const headerToken = bearer || (request.headers.get('x-admin-token') || '').trim();
    if (headerToken && safeTokenEqual(headerToken, apiToken)) {
      return true;
    }
  }

  const { validUser, validPass } = getAdminCredentials();
  if (!validPass) return false;

  const sessionCookie = cookies.get('admin_session')?.value;
  if (sessionCookie && sessionCookie === createSessionToken(validUser, validPass)) {
    return true;
  }

  return false;
}