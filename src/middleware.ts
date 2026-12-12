import { defineMiddleware } from 'astro:middleware';

export const onRequest = defineMiddleware(async (_context, next) => {
  const response = await next();

  // HTTP Security Headers
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.headers.set(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      // Vercel Blob CDN untuk gambar yang diupload
      "img-src 'self' https://*.public.blob.vercel-storage.com data: blob:",
      // Script: self + inline (diperlukan Astro is:inline)
      "script-src 'self' 'unsafe-inline'",
      // Style: self + inline (Tailwind)
      "style-src 'self' 'unsafe-inline'",
      // Font dari self
      "font-src 'self'",
      // Koneksi ke Neon DB (via API route server-side, tidak dari browser) & Gemini API
      "connect-src 'self'",
      // Frame: tidak diizinkan
      "frame-ancestors 'none'",
      // Object: tidak diizinkan
      "object-src 'none'",
      // Base URI: hanya self
      "base-uri 'self'",
      // Form action: hanya self
      "form-action 'self'",
    ].join('; ')
  );

  return response;
});
