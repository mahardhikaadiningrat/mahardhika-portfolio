import { sql } from './db';

export const ARTICLE_CATEGORIES = ['Digital Marketing', 'Web Dev', 'SEO', 'GEO', 'AI'] as const;
export type ArticleCategory = (typeof ARTICLE_CATEGORIES)[number];

export interface ArticleRecord {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  category: ArticleCategory;
  tags: string[];
  cover_image: string | null;
  reading_time_min: number;
  is_featured: boolean;
  status: 'draft' | 'published';
  en_data?: {
    title?: string;
    excerpt?: string;
    content?: string;
  } | null;
  published_at: string;
  created_at: string;
  updated_at: string;
}

let tableEnsured = false;

export async function ensureArticlesTable(): Promise<void> {
  if (tableEnsured) return;
  await sql`
    CREATE TABLE IF NOT EXISTS articles (
      id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      excerpt TEXT NOT NULL,
      content TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('Digital Marketing', 'Web Dev', 'SEO', 'GEO', 'AI')),
      tags TEXT[] DEFAULT '{}',
      cover_image TEXT,
      reading_time_min INT DEFAULT 5,
      is_featured BOOLEAN DEFAULT false,
      status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
      en_data JSONB,
      published_at TIMESTAMPTZ DEFAULT NOW(),
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  await sql`ALTER TABLE articles DROP CONSTRAINT IF EXISTS articles_category_check`;
  await sql`
    ALTER TABLE articles ADD CONSTRAINT articles_category_check
    CHECK (category IN ('Digital Marketing', 'Web Dev', 'SEO', 'GEO', 'AI'))
  `;
  tableEnsured = true;
}

export function isValidCategory(value: string): value is ArticleCategory {
  return (ARTICLE_CATEGORIES as readonly string[]).includes(value);
}

export function estimateReadingTime(content: string): number {
  const words = String(content || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}

export async function getPublishedArticles(category?: string): Promise<ArticleRecord[]> {
  await ensureArticlesTable();
  if (category === 'SEO & GEO') {
    const rows = await sql`
      SELECT * FROM articles
      WHERE status = 'published' AND category IN ('SEO', 'GEO')
      ORDER BY published_at DESC, created_at DESC
    `;
    return rows as ArticleRecord[];
  }
  if (category && isValidCategory(category)) {
    const rows = await sql`
      SELECT * FROM articles
      WHERE status = 'published' AND category = ${category}
      ORDER BY published_at DESC, created_at DESC
    `;
    return rows as ArticleRecord[];
  }
  const rows = await sql`
    SELECT * FROM articles
    WHERE status = 'published'
    ORDER BY published_at DESC, created_at DESC
  `;
  return rows as ArticleRecord[];
}

export async function getArticleBySlug(slug: string): Promise<ArticleRecord | null> {
  await ensureArticlesTable();
  const rows = await sql`
    SELECT * FROM articles
    WHERE slug = ${slug} AND status = 'published'
    LIMIT 1
  `;
  return (rows[0] as ArticleRecord) || null;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInline(text: string): string {
  let escaped = escapeHtml(text);
  escaped = escaped.replace(/\*\*(.+?)\*\*/g, '<strong class="font-semibold text-slate-900">$1</strong>');
  escaped = escaped.replace(/`([^`]+)`/g, '<code class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 text-sm font-mono">$1</code>');
  return escaped;
}

/**
 * Converts plain text / lightweight Markdown into semantic HTML blocks.
 */
export function renderArticleContent(raw: string): string {
  const lines = String(raw || '').replace(/\r\n/g, '\n').split('\n');
  const html: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      html.push('</ul>');
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }

    if (line.startsWith('### ')) {
      closeList();
      html.push(`<h3 class="text-xl font-bold text-slate-900 mt-8 mb-3">${formatInline(line.slice(4))}</h3>`);
    } else if (line.startsWith('## ')) {
      closeList();
      html.push(`<h2 class="text-2xl font-bold text-slate-900 mt-10 mb-4 tracking-tight">${formatInline(line.slice(3))}</h2>`);
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      if (!inList) {
        html.push('<ul class="list-disc pl-6 space-y-2 my-4 text-slate-700 leading-relaxed">');
        inList = true;
      }
      html.push(`<li>${formatInline(line.slice(2))}</li>`);
    } else if (line.startsWith('> ')) {
      closeList();
      html.push(
        `<blockquote class="border-l-4 border-emerald-600 pl-4 py-1 my-6 italic text-slate-700 bg-emerald-50/50 rounded-r-lg">${formatInline(line.slice(2))}</blockquote>`
      );
    } else {
      closeList();
      html.push(`<p class="text-slate-700 leading-relaxed my-4">${formatInline(line)}</p>`);
    }
  }

  closeList();
  return html.join('\n');
}
