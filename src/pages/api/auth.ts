import type { APIRoute } from 'astro';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const prerender = false;

// ─── Rate Limiter sederhana (in-memory, per IP) ───────────────────────────────
const loginAttempts = new Map<string, { count: number; firstAt: number }>();
const MAX_ATTEMPTS = 10;       // maks percobaan gagal
const WINDOW_MS   = 15 * 60 * 1000; // per 15 menit
const LOCKOUT_MS  = 15 * 60 * 1000; // lockout 15 menit

function getClientIp(request: Request): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('cf-connecting-ip') ||
    'unknown'
  );
}

function checkRateLimit(ip: string): { blocked: boolean; remainingMs?: number } {
  const now   = Date.now();
  const entry = loginAttempts.get(ip);

  if (!entry) return { blocked: false };

  // Reset window jika sudah lewat
  if (now - entry.firstAt > WINDOW_MS) {
    loginAttempts.delete(ip);
    return { blocked: false };
  }

  if (entry.count >= MAX_ATTEMPTS) {
    const remainingMs = LOCKOUT_MS - (now - entry.firstAt);
    return { blocked: true, remainingMs: Math.max(0, remainingMs) };
  }

  return { blocked: false };
}

function recordFailedAttempt(ip: string): void {
  const now   = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.firstAt > WINDOW_MS) {
    loginAttempts.set(ip, { count: 1, firstAt: now });
  } else {
    entry.count++;
  }
}

function clearAttempts(ip: string): void {
  loginAttempts.delete(ip);
}
// ─────────────────────────────────────────────────────────────────────────────

function readLocalEnvFile(): Record<string, string> {
  const result: Record<string, string> = {};
  for (const filename of ['.env.local', '.env']) {
    const filePath = path.resolve(process.cwd(), filename);
    if (!fs.existsSync(filePath)) continue;
    const lines = fs.readFileSync(filePath, 'utf-8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      if (!(key in result)) result[key] = val;
    }
  }
  return result;
}

export function getAdminCredentials() {
  const localEnv = readLocalEnvFile();

  const rawUser =
    process.env.ADMIN_USERNAME ||
    import.meta.env.ADMIN_USERNAME ||
    localEnv.ADMIN_USERNAME ||
    'admin';

  const rawPass =
    process.env.ADMIN_PASSWORD ||
    import.meta.env.ADMIN_PASSWORD ||
    localEnv.ADMIN_PASSWORD ||
    '';

  return {
    validUser: String(rawUser).replace(/^["']|["']$/g, '').trim(),
    validPass: String(rawPass).replace(/^["']|["']$/g, '').trim(),
  };
}

export function createSessionToken(username: string, password: string): string {
  return crypto
    .createHmac('sha256', password)
    .update(`portfolio-admin:${username}`)
    .digest('hex');
}

export const POST: APIRoute = async ({ request, cookies }) => {
  const ip = getClientIp(request);

  // Cek rate limit
  const rateCheck = checkRateLimit(ip);
  if (rateCheck.blocked) {
    const minutes = Math.ceil((rateCheck.remainingMs ?? 0) / 60000);
    return new Response(
      JSON.stringify({ error: `Terlalu banyak percobaan. Coba lagi dalam ${minutes} menit.` }),
      { status: 429 }
    );
  }

  try {
    const body = await request.json();
    const inputUser = String(body.username || '').trim();
    const inputPass = String(body.password || '').trim();

    const { validUser, validPass } = getAdminCredentials();

    if (!validPass) {
      return new Response(
        JSON.stringify({ error: 'Konfigurasi server tidak lengkap.' }),
        { status: 500 }
      );
    }

    if (inputUser !== validUser || inputPass !== validPass) {
      recordFailedAttempt(ip);
      return new Response(
        JSON.stringify({ error: 'Username atau password salah.' }),
        { status: 401 }
      );
    }

    // Login berhasil — reset counter
    clearAttempts(ip);

    const token = createSessionToken(validUser, validPass);

    cookies.set('admin_session', token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: import.meta.env.PROD,
      maxAge: 60 * 60 * 24,
    });

    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  } catch {
    return new Response(JSON.stringify({ error: 'Permintaan tidak valid.' }), { status: 400 });
  }
};

export const DELETE: APIRoute = async ({ cookies }) => {
  cookies.delete('admin_session', { path: '/' });
  return new Response(JSON.stringify({ ok: true }), { status: 200 });
};
