import type { APIRoute } from 'astro';
import { getPublishedArticles } from '../lib/articles';

export const prerender = false;

export const GET: APIRoute = async ({ site, url }) => {
  const origin = site ? site.toString().replace(/\/$/, '') : url.origin;

  const staticRoutes = ['/', '/articles', '/review', '/perspektif', '/about', '/privacy-policy'];
  let articles: { slug: string; updated_at?: string; published_at?: string }[] = [];

  try {
    articles = await getPublishedArticles();
  } catch (err) {
    console.error('[Sitemap] Failed to load articles:', err);
  }

  const urls = [
    ...staticRoutes.map(
      (route) => `
  <url>
    <loc>${origin}${route}</loc>
    <changefreq>${route === '/privacy-policy' ? 'monthly' : 'weekly'}</changefreq>
    <priority>${route === '/' ? '1.0' : '0.8'}</priority>
  </url>`
    ),
    ...articles.map((a) => {
      const lastMod = new Date(a.updated_at || a.published_at || Date.now()).toISOString();
      return `
  <url>
    <loc>${origin}/articles/${encodeURIComponent(a.slug)}</loc>
    <lastmod>${lastMod}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
  </url>`;
    }),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}
</urlset>`;

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
