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
  reel_video_url?: string | null;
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
      reel_video_url TEXT,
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
  await sql`ALTER TABLE articles ADD COLUMN IF NOT EXISTS reel_video_url TEXT`;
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
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1 ↗</a>'
  );
  escaped = escaped.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  escaped = escaped.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>');
  escaped = escaped.replace(/`([^`]+)`/g, '<code>$1</code>');
  return escaped;
}

function formatListItemContent(rawText: string): string {
  return formatInline(rawText);
}

function isImplicitHeading(line: string, nextLine: string | undefined): boolean {
  if (line.length < 8 || line.length > 95) return false;
  if (/[.,;:!]$/.test(line)) return false;
  if (/^https?:\/\//i.test(line)) return false;
  if (line.startsWith('|') || line.startsWith('```') || line.startsWith('>')) return false;
  const words = line.split(/\s+/);
  if (words.length < 2 || words.length > 14) return false;
  // Avoid treating a line with sentence-ending period inside as a heading
  if (/\.\s+/.test(line)) return false;
  // Must have content following it
  if (nextLine === undefined) return false;
  return true;
}

function isTableRow(line: string): boolean {
  return line.startsWith('|') && line.endsWith('|') && line.includes('|');
}

function isTableSeparator(line: string): boolean {
  return /^\|[\s:-]+(\|[\s:-]+)+\|$/.test(line);
}

function parseTableCells(line: string): string[] {
  return line
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.trim());
}

/**
 * Converts plain text / lightweight Markdown into semantic, interactive HTML blocks + TOC headings.
 */
export function renderArticleWithToc(raw: string): { html: string; headings: ArticleHeading[] } {
  const lines = String(raw || '').replace(/\r\n/g, '\n').split('\n');
  const html: string[] = [];
  const headings: ArticleHeading[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let headingIdx = 0;
  let inFaqSection = false;

  const closeList = () => {
    if (listType) {
      html.push(listType === 'ul' ? '</ul>' : '</ol>');
      listType = null;
    }
  };

  const isFaqHeading = (text: string) => /\b(faq|pertanyaan yang sering dicari)\b/i.test(text);

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const line = rawLine.trim();
    const nextLine = i + 1 < lines.length ? lines[i + 1] : undefined;

    // Fenced code blocks
    if (line.startsWith('```')) {
      closeList();
      const langLabel = escapeHtml(line.slice(3).trim() || 'code');
      const codeLines: string[] = [];
      let j = i + 1;
      while (j < lines.length && !lines[j].trim().startsWith('```')) {
        codeLines.push(lines[j]);
        j++;
      }
      i = j;
      const codeText = escapeHtml(codeLines.join('\n'));
      html.push(
        `<div class="code-block-wrapper"><div class="code-block-header"><span>${langLabel}</span><button type="button" class="code-copy-btn">Copy</button></div><pre><code>${codeText}</code></pre></div>`
      );
      continue;
    }

    if (!line) {
      closeList();
      continue;
    }

    // Markdown tables
    if (isTableRow(line) && nextLine !== undefined && isTableSeparator(nextLine.trim())) {
      closeList();
      const headers = parseTableCells(line);
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && isTableRow(lines[j].trim())) {
        rows.push(parseTableCells(lines[j].trim()));
        j++;
      }
      i = j - 1;
      const thead = `<thead><tr>${headers.map((h) => `<th>${formatInline(h)}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${formatInline(c)}</td>`).join('')}</tr>`)
        .join('')}</tbody>`;
      html.push(`<div class="table-wrapper"><table>${thead}${tbody}</table></div>`);
      continue;
    }

    const bulletMatch = line.match(/^[\u2022\u25E6\u25AA\-\*]\s+(.+)$/);
    const orderedMatch = line.match(/^(\d+)[.)]\s+(.+)$/);

    if (line === '---' || line === '***') {
      closeList();
      inFaqSection = false;
      html.push('<hr />');
    } else if (line.startsWith('### ')) {
      closeList();
      headingIdx += 1;
      const text = line.slice(4).trim();
      const id = slugifyHeading(text, headingIdx);
      headings.push({ id, text, level: 3 });
      html.push(`<h3 id="${id}">${formatInline(text)}</h3>`);
    } else if (line.startsWith('## ')) {
      closeList();
      headingIdx += 1;
      const text = line.slice(3).trim();
      inFaqSection = isFaqHeading(text);
      const id = slugifyHeading(text, headingIdx);
      headings.push({ id, text, level: 2 });
      html.push(`<h2 id="${id}">${formatInline(text)}</h2>`);
    } else if (inFaqSection && line.endsWith('?') && line.length <= 140) {
      closeList();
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
        break;
      }
      i = j - 1;
      const answerHtml = answerLines.length
        ? `<div class="faq-answer">${answerLines.map((a) => `<p>${formatInline(a)}</p>`).join('')}</div>`
        : '';
      html.push(
        `<details class="faq-item" open><summary><span>${formatInline(line)}</span><span class="font-mono text-xs text-emerald-600 dark:text-emerald-400 shrink-0">▾</span></summary>${answerHtml}</details>`
      );
    } else if (bulletMatch) {
      if (listType !== 'ul') {
        closeList();
        html.push('<ul>');
        listType = 'ul';
      }
      html.push(`<li>${formatListItemContent(bulletMatch[1])}</li>`);
    } else if (orderedMatch) {
      if (listType !== 'ol') {
        closeList();
        html.push('<ol>');
        listType = 'ol';
      }
      html.push(`<li>${formatListItemContent(orderedMatch[2])}</li>`);
    } else if (line.startsWith('> ')) {
      closeList();
      const quoteBody = line.slice(2).trim();
      const calloutMatch = quoteBody.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING)\]\s*(.*)$/i);
      if (calloutMatch) {
        const label = calloutMatch[1].toUpperCase();
        const rest = calloutMatch[2] || '';
        html.push(
          `<div class="callout-box"><span class="callout-label">${label}</span>${rest ? `<p class="m-0">${formatInline(rest)}</p>` : ''}</div>`
        );
      } else {
        html.push(`<blockquote><p>${formatInline(quoteBody)}</p></blockquote>`);
      }
    } else if (isImplicitHeading(line, nextLine)) {
      closeList();
      inFaqSection = isFaqHeading(line);
      headingIdx += 1;
      const id = slugifyHeading(line, headingIdx);
      headings.push({ id, text: line, level: 2 });
      html.push(`<h2 id="${id}">${formatInline(line)}</h2>`);
    } else {
      closeList();
      html.push(`<p>${formatInline(line)}</p>`);
    }
  }

  closeList();
  return { html: html.join('\n'), headings };
}

export interface ReelEmbedInfo {
  provider: 'instagram' | 'youtube';
  embedUrl: string;
  originalUrl: string;
}

export function parseReelEmbedUrl(rawUrl: string | null | undefined): ReelEmbedInfo | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();

  if (host === 'instagram.com') {
    const match = parsed.pathname.match(/^\/(reel|reels|p)\/([A-Za-z0-9_-]+)/);
    if (!match) return null;
    const type = match[1] === 'p' ? 'p' : 'reel';
    const code = match[2];
    return {
      provider: 'instagram',
      embedUrl: `https://www.instagram.com/${type}/${code}/embed/`,
      originalUrl: trimmed,
    };
  }

  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be') {
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
    } else if (parsed.pathname.startsWith('/shorts/')) {
      videoId = parsed.pathname.split('/')[2] || '';
    } else if (parsed.pathname.startsWith('/embed/')) {
      videoId = parsed.pathname.split('/')[2] || '';
    } else if (parsed.pathname === '/watch') {
      videoId = parsed.searchParams.get('v') || '';
    }

    if (!/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return null;
    return {
      provider: 'youtube',
      embedUrl: `https://www.youtube.com/embed/${videoId}?rel=0`,
      originalUrl: trimmed,
    };
  }

  return null;
}

export function renderArticleContent(raw: string): string {
  return renderArticleWithToc(raw).html;
}
