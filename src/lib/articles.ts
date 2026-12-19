import { sql } from './db';

export const WORK_CATEGORIES = ['Digital Marketing', 'Web Dev', 'SEO', 'GEO', 'AI', 'Tech'] as const;
export const PERSONAL_CATEGORIES = ['Review', 'Perspektif'] as const;
export const ARTICLE_CATEGORIES = [...WORK_CATEGORIES, ...PERSONAL_CATEGORIES] as const;
export type ArticleCategory = (typeof ARTICLE_CATEGORIES)[number];

export function getCategoryLabel(category: string, lang: 'id' | 'en'): string {
  if (lang === 'en' && category === 'Perspektif') {
    return 'Perspectives';
  }
  return category;
}

export interface ArticleRecord {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  category: ArticleCategory;
  tags: string[];
  cover_image: string | null;
  gallery_images?: string[];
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
      category TEXT NOT NULL CHECK (category IN ('Digital Marketing', 'Web Dev', 'SEO', 'GEO', 'AI', 'Tech', 'Review', 'Perspektif')),
      tags TEXT[] DEFAULT '{}',
      cover_image TEXT,
      gallery_images TEXT[] DEFAULT '{}',
      reading_time_min INT DEFAULT 5,
      is_featured BOOLEAN DEFAULT false,
      status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
      en_data JSONB,
      published_at TIMESTAMPTZ DEFAULT NOW(),
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  await sql`ALTER TABLE articles ADD COLUMN IF NOT EXISTS gallery_images TEXT[] DEFAULT '{}'`;
  await sql`ALTER TABLE articles DROP CONSTRAINT IF EXISTS articles_category_check`;
  await sql`
    ALTER TABLE articles ADD CONSTRAINT articles_category_check
    CHECK (category IN ('Digital Marketing', 'Web Dev', 'SEO', 'GEO', 'AI', 'Tech', 'Review', 'Perspektif'))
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
  if (category === 'work') {
    const rows = await sql`
      SELECT * FROM articles
      WHERE status = 'published' AND category IN ('Digital Marketing', 'Web Dev', 'SEO', 'GEO', 'AI', 'Tech')
      ORDER BY published_at DESC, created_at DESC
    `;
    return rows as ArticleRecord[];
  }
  if (category === 'beyond') {
    const rows = await sql`
      SELECT * FROM articles
      WHERE status = 'published' AND category IN ('Review', 'Perspektif')
      ORDER BY published_at DESC, created_at DESC
    `;
    return rows as ArticleRecord[];
  }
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

function formatListItemContent(rawText: string): string {
  return `<span class="text-slate-700">${formatInline(rawText)}</span>`;
}

function isImplicitHeading(line: string, nextLine: string | undefined): boolean {
  if (line.length < 8 || line.length > 95) return false;
  if (/[.,;:!]$/.test(line)) return false;
  if (/^https?:\/\//i.test(line)) return false;
  const words = line.split(/\s+/);
  if (words.length < 2 || words.length > 14) return false;
  // Avoid treating a line with sentence-ending period inside as a heading
  if (/\.\s+/.test(line)) return false;
  // Must have content following it
  if (nextLine === undefined) return false;
  return true;
}

/**
 * Converts plain text / lightweight Markdown into semantic, interactive HTML blocks + TOC headings.
 */
export function renderArticleWithToc(raw: string): { html: string; headings: ArticleHeading[] } {
  const lines = String(raw || '').replace(/\r\n/g, '\n').split('\n');
  const html: string[] = [];
  const headings: ArticleHeading[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let olCounter = 0;
  let headingIdx = 0;
  let inFaqSection = false;

  const closeList = () => {
    if (listType) {
      html.push(listType === 'ul' ? '</ul>' : '</ol>');
      listType = null;
      olCounter = 0;
    }
  };

  const isFaqHeading = (text: string) => /\b(faq|pertanyaan yang sering dicari)\b/i.test(text);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const nextLine = i + 1 < lines.length ? lines[i + 1] : undefined;

    if (!line) {
      closeList();
      continue;
    }

    const bulletMatch = line.match(/^[\u2022\u25E6\u25AA\-\*]\s+(.+)$/);
    const orderedMatch = line.match(/^(\d+)[.)]\s+(.+)$/);

    if (line === '---' || line === '***') {
      closeList();
      inFaqSection = false;
      html.push('<hr class="my-8 border-slate-200" />');
    } else if (line.startsWith('### ')) {
      closeList();
      headingIdx += 1;
      const text = line.slice(4).trim();
      const id = slugifyHeading(text, headingIdx);
      headings.push({ id, text, level: 3 });
      html.push(
        `<h3 id="${id}" class="scroll-mt-24 text-lg sm:text-xl font-bold text-slate-900 mt-8 mb-3 flex items-center gap-2.5 tracking-tight"><span class="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span><span>${formatInline(text)}</span></h3>`
      );
    } else if (line.startsWith('## ')) {
      closeList();
      headingIdx += 1;
      const text = line.slice(3).trim();
      inFaqSection = isFaqHeading(text);
      const id = slugifyHeading(text, headingIdx);
      headings.push({ id, text, level: 2 });
      html.push(
        `<h2 id="${id}" class="scroll-mt-24 text-2xl sm:text-3xl font-bold text-slate-900 mt-12 mb-4 pb-3 border-b-2 border-emerald-500/25 tracking-tight leading-snug"><span class="border-l-4 border-emerald-600 pl-3.5 block">${formatInline(text)}</span></h2>`
      );
    } else if (inFaqSection && line.endsWith('?') && line.length <= 140) {
      closeList();
      // Collect following non-empty answer line(s) until next question or heading
      const answerLines: string[] = [];
      let j = i + 1;
      while (j < lines.length) {
        const candidate = lines[j].trim();
        if (!candidate) {
          j++;
          continue;
        }
        if (
          candidate.endsWith('?') ||
          candidate.startsWith('## ') ||
          candidate.startsWith('### ') ||
          isImplicitHeading(candidate, lines[j + 1])
        ) {
          break;
        }
        answerLines.push(candidate);
        j++;
        // Usually 1 paragraph per FAQ answer
        break;
      }
      i = j - 1;
      const answerHtml = answerLines.length
        ? `<div class="px-4 pb-4 pt-2 text-sm sm:text-base text-slate-600 leading-relaxed border-t border-slate-200/70">${answerLines.map((a) => `<p class="my-1">${formatInline(a)}</p>`).join('')}</div>`
        : '';
      html.push(
        `<details class="group rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-emerald-300 transition-colors my-3" open><summary class="px-4 py-3.5 text-base font-normal text-slate-900 cursor-pointer list-none flex items-center justify-between gap-3"><span>${formatInline(line)}</span><span class="text-emerald-600 text-xs shrink-0 group-open:rotate-180 transition-transform">▾</span></summary>${answerHtml}</details>`
      );
    } else if (bulletMatch) {
      if (listType !== 'ul') {
        closeList();
        html.push('<ul class="space-y-3 my-6 list-none pl-0">');
        listType = 'ul';
      }
      html.push(
        `<li class="group rounded-xl border border-slate-200/90 bg-slate-50/70 hover:bg-white hover:border-emerald-300 hover:shadow-xs transition-all px-4 py-3.5 flex items-start gap-3.5 leading-relaxed"><span class="mt-2 w-2 h-2 rounded-full bg-emerald-500 group-hover:scale-125 transition-transform shrink-0"></span><div class="min-w-0 flex-1">${formatListItemContent(bulletMatch[1])}</div></li>`
      );
    } else if (orderedMatch) {
      if (listType !== 'ol') {
        closeList();
        html.push('<ol class="space-y-3 my-6 list-none pl-0">');
        listType = 'ol';
        olCounter = 0;
      }
      olCounter += 1;
      const numLabel = String(olCounter).padStart(2, '0');
      html.push(
        `<li class="group rounded-xl border border-slate-200/90 bg-slate-50/70 hover:bg-white hover:border-emerald-300 hover:shadow-xs transition-all px-4 py-3.5 flex items-start gap-3.5 leading-relaxed"><span class="mt-0.5 w-7 h-7 rounded-lg bg-emerald-600/10 text-emerald-700 group-hover:bg-emerald-600 group-hover:text-white transition-colors text-xs font-normal flex items-center justify-center shrink-0">${numLabel}</span><div class="min-w-0 flex-1">${formatListItemContent(orderedMatch[2])}</div></li>`
      );
    } else if (line.startsWith('> ')) {
      closeList();
      html.push(
        `<blockquote class="border-l-4 border-emerald-600 px-5 py-4 my-6 text-slate-700 bg-emerald-50/70 rounded-r-xl text-[0.98em] leading-relaxed">${formatInline(line.slice(2))}</blockquote>`
      );
    } else if (isImplicitHeading(line, nextLine)) {
      closeList();
      inFaqSection = isFaqHeading(line);
      headingIdx += 1;
      const id = slugifyHeading(line, headingIdx);
      headings.push({ id, text: line, level: 2 });
      html.push(
        `<h2 id="${id}" class="scroll-mt-24 text-2xl sm:text-3xl font-bold text-slate-900 mt-12 mb-4 pb-3 border-b-2 border-emerald-500/25 tracking-tight leading-snug"><span class="border-l-4 border-emerald-600 pl-3.5 block">${formatInline(line)}</span></h2>`
      );
    } else if (line.endsWith(':')) {
      closeList();
      html.push(`<p class="text-slate-700 leading-[1.8] mt-6 mb-2">${formatInline(line)}</p>`);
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
