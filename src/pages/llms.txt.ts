import type { APIRoute } from 'astro';
import { ARTICLE_CATEGORIES, getPublishedArticles } from '../lib/articles';

export const prerender = false;

const SITE_URL = 'https://mahardhikaadiningrat.my.id';

export const GET: APIRoute = async () => {
  let articles: Awaited<ReturnType<typeof getPublishedArticles>> = [];
  try {
    articles = await getPublishedArticles();
  } catch {
    articles = [];
  }

  const lines: string[] = [
    '# Mahardhika Adiningrat',
    '',
    '> Digital publication by Mahardhika Adiningrat covering Digital Marketing, Artificial Intelligence, SEO, Generative Engine Optimization (GEO), and Web Development.',
    '',
    '## Main Pages',
    `- [Home](${SITE_URL}/): Latest articles and editorial feed.`,
    `- [All Articles](${SITE_URL}/articles): Complete archive of published articles.`,
    `- [Review](${SITE_URL}/review): Product, tool, and technology reviews.`,
    `- [Perspektif](${SITE_URL}/perspektif): Opinion pieces and strategic perspectives.`,
    `- [About](${SITE_URL}/about): Author profile, experience, and contact links.`,
    `- [Privacy Policy](${SITE_URL}/privacy-policy): Privacy policy, data deletion, and terms of service.`,
    `- [Sitemap](${SITE_URL}/sitemap.xml): XML sitemap of public URLs.`,
    '',
    '## Categories',
    ...ARTICLE_CATEGORIES.map((category) => {
      const url =
        category === 'Review'
          ? `${SITE_URL}/review`
          : category === 'Perspektif'
            ? `${SITE_URL}/perspektif`
            : `${SITE_URL}/articles?category=${encodeURIComponent(category)}`;
      return `- [${category}](${url})`;
    }),
  ];

  if (articles.length > 0) {
    lines.push('', '## Published Articles');
    for (const article of articles.slice(0, 50)) {
      const url = `${SITE_URL}/articles/${encodeURIComponent(article.slug)}`;
      const excerpt = (article.excerpt || '').replace(/\s+/g, ' ').trim();
      lines.push(excerpt ? `- [${article.title}](${url}): ${excerpt}` : `- [${article.title}](${url})`);
    }
  }

  return new Response(lines.join('\n') + '\n', {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    },
  });
};
