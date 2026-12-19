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

export interface ArticleHeading {
  id: string;
  text: string;
  level: 2 | 3;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugifyHeading(text: string, index: number): string {
  const base = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
  return base ? `${base}-${index}` : `section-${index}`;
}

function formatInline(text: string): string {
  let escaped = escapeHtml(text);
  escaped = escaped.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer" class="text-emerald-700 font-medium underline decoration-emerald-300 underline-offset-4 hover:text-emerald-800">$1 ↗</a>'
  );
  escaped = escaped.replace(/\*\*(.+?)\*\*/g, '<strong class="font-semibold text-slate-900">$1</strong>');
  escaped = escaped.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em class="italic text-slate-800">$1</em>');
  escaped = escaped.replace(/`([^`]+)`/g, '<code class="px-1.5 py-0.5 rounded bg-slate-100 text-emerald-800 text-[0.9em] font-mono">$1</code>');
  return escaped;
}

/**
 * Converts plain text / lightweight Markdown into semantic, visually distinct HTML blocks + TOC headings.
 */
export function renderArticleWithToc(raw: string): { html: string; headings: ArticleHeading[] } {
  const lines = String(raw || '').replace(/\r\n/g, '\n').split('\n');
  const html: string[] = [];
  const headings: ArticleHeading[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let headingIdx = 0;

  const closeList = () => {
    if (listType) {
      html.push(listType === 'ul' ? '</ul>' : '</ol>');
      listType = null;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }

    if (line === '---' || line === '***') {
      closeList();
      html.push('<hr class="my-8 border-slate-200" />');
    } else if (line.startsWith('### ')) {
      closeList();
      headingIdx += 1;
      const text = line.slice(4).trim();
      const id = slugifyHeading(text, headingIdx);
      headings.push({ id, text, level: 3 });
      html.push(
        `<h3 id="${id}" class="scroll-mt-24 text-lg sm:text-xl font-bold text-slate-800 mt-8 mb-3 flex items-center gap-2.5"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span><span>${formatInline(text)}</span></h3>`
      );
    } else if (line.startsWith('## ')) {
      closeList();
      headingIdx += 1;
      const text = line.slice(3).trim();
      const id = slugifyHeading(text, headingIdx);
      headings.push({ id, text, level: 2 });
      html.push(
        `<h2 id="${id}" class="scroll-mt-24 text-2xl sm:text-[1.65rem] font-bold text-slate-900 mt-12 mb-4 pb-2.5 border-b border-slate-200 tracking-tight leading-snug"><span class="border-l-4 border-emerald-600 pl-3">${formatInline(text)}</span></h2>`
      );
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      if (listType !== 'ul') {
        closeList();
        html.push('<ul class="list-disc pl-6 space-y-2.5 my-5 text-slate-700 leading-relaxed marker:text-emerald-600">');
        listType = 'ul';
      }
      html.push(`<li>${formatInline(line.slice(2))}</li>`);
    } else if (/^\d+\.\s+/.test(line)) {
      if (listType !== 'ol') {
        closeList();
        html.push('<ol class="list-decimal pl-6 space-y-2.5 my-5 text-slate-700 leading-relaxed marker:text-emerald-700 marker:font-semibold">');
        listType = 'ol';
      }
      html.push(`<li>${formatInline(line.replace(/^\d+\.\s+/, ''))}</li>`);
    } else if (line.startsWith('> ')) {
      closeList();
      html.push(
        `<blockquote class="border-l-4 border-emerald-600 px-5 py-3.5 my-6 text-slate-700 bg-emerald-50/70 rounded-r-xl text-[0.98em] leading-relaxed">${formatInline(line.slice(2))}</blockquote>`
      );
    } else {
      closeList();
      html.push(`<p class="text-slate-700 leading-[1.8] my-4">${formatInline(line)}</p>`);
    }
  }

  closeList();
  return { html: html.join('\n'), headings };
}

export function renderArticleContent(raw: string): string {
  return renderArticleWithToc(raw).html;
}
