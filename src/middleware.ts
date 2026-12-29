import { defineMiddleware } from 'astro:middleware';

export const onRequest = defineMiddleware(async (context, next) => {
  const response = await next();

  const pathname = context.url.pathname;
  if (pathname.startsWith('/portfolio') || pathname.startsWith('/admin')) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  // HTTP Security Headers
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.headers.set(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      // Vercel Blob CDN untuk gambar yang diupload + Google Analytics / GTM
      "img-src 'self' https://*.public.blob.vercel-storage.com https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com data: blob:",
      // Script: self + inline (diperlukan Astro is:inline) + Google Tag Manager
      "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com",
      // Style: self + inline (Tailwind) + Google Fonts
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      // Font dari self + Google Fonts
      "font-src 'self' https://fonts.gstatic.com",
      // Koneksi ke Neon DB (via API route server-side, tidak dari browser), Gemini API, & GA4/GTM
      "connect-src 'self' https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com",
      // Iframe embed untuk YouTube Shorts & Instagram Reels
      "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://www.instagram.com",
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
