import type { APIRoute } from 'astro';
import { sql } from '../../lib/db';
import { isAdminAuthorized } from '../../lib/auth';
import {
  ARTICLE_CATEGORIES,
  ensureArticlesTable,
  estimateReadingTime,
  isValidCategory,
} from '../../lib/articles';

export const prerender = false;

export const GET: APIRoute = async ({ request, cookies, url }) => {
  try {
    await ensureArticlesTable();
    const includeDrafts = url.searchParams.get('all') === '1' && isAdminAuthorized(request, cookies);
    const articles = includeDrafts
      ? await sql`SELECT * FROM articles ORDER BY published_at DESC, created_at DESC`
      : await sql`SELECT * FROM articles WHERE status = 'published' ORDER BY published_at DESC, created_at DESC`;

    return new Response(JSON.stringify(articles), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    console.error('[API Articles] GET Error:', err?.message);
    return new Response(JSON.stringify({ error: 'Gagal memuat artikel.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};

export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isAdminAuthorized(request, cookies)) {
    return new Response(
      JSON.stringify({ error: 'Unauthorized (Sesi login habis, silakan logout lalu login ulang).' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    await ensureArticlesTable();
    const body = await request.json();
    const {
      id,
      slug,
      title,
      excerpt,
      content,
      category,
      tags,
      cover_image,
      gallery_images,
      reel_video_url,
      reading_time_min,
      is_featured,
      status,
    } = body;

    if (!title || !slug || !excerpt || !content) {
      return new Response(
        JSON.stringify({ error: 'Judul, Slug, Ringkasan, dan Konten wajib diisi.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (!isValidCategory(String(category))) {
      return new Response(
        JSON.stringify({ error: `Kategori harus salah satu dari: ${ARTICLE_CATEGORIES.join(', ')}.` }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const cleanTags = Array.isArray(tags)
      ? tags.map((t: unknown) => String(t).trim()).filter(Boolean)
      : [];
    const cleanGalleryImages = Array.isArray(gallery_images)
      ? gallery_images.map((u: unknown) => String(u).trim()).filter(Boolean)
      : [];
    const cleanReelVideoUrl =
      typeof reel_video_url === 'string' && reel_video_url.trim()
        ? reel_video_url.trim()
        : null;
    const cleanStatus = status === 'draft' ? 'draft' : 'published';
    const cleanReadingTime =
      typeof reading_time_min === 'number' && reading_time_min > 0
        ? Math.round(reading_time_min)
        : estimateReadingTime(content);

    if (id) {
      await sql`
        UPDATE articles
        SET
          slug = ${String(slug).trim()},
          title = ${String(title).trim()},
          excerpt = ${String(excerpt).trim()},
          content = ${String(content)},
          category = ${category},
          tags = ${cleanTags},
          cover_image = ${cover_image || null},
          gallery_images = ${cleanGalleryImages},
          reel_video_url = ${cleanReelVideoUrl},
          reading_time_min = ${cleanReadingTime},
          is_featured = ${Boolean(is_featured)},
          status = ${cleanStatus},
          en_data = NULL,
          updated_at = NOW()
        WHERE id = ${id}
      `;
    } else {
      await sql`
        INSERT INTO articles (
          slug,
          title,
          excerpt,
          content,
          category,
          tags,
          cover_image,
          gallery_images,
          reel_video_url,
          reading_time_min,
          is_featured,
          status
        )
        VALUES (
          ${String(slug).trim()},
          ${String(title).trim()},
          ${String(excerpt).trim()},
          ${String(content)},
          ${category},
          ${cleanTags},
          ${cover_image || null},
          ${cleanGalleryImages},
          ${cleanReelVideoUrl},
          ${cleanReadingTime},
          ${Boolean(is_featured)},
          ${cleanStatus}
        )
      `;
    }

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    console.error('[API Articles] POST Error:', err?.message);
    return new Response(JSON.stringify({ error: 'Gagal menyimpan artikel.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};

export const DELETE: APIRoute = async ({ request, cookies, url }) => {
  if (!isAdminAuthorized(request, cookies)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    await ensureArticlesTable();
    const id = url.searchParams.get('id');
    if (!id) {
      return new Response(JSON.stringify({ error: 'ID artikel wajib disertakan.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    await sql`DELETE FROM articles WHERE id = ${id}`;
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    console.error('[API Articles] DELETE Error:', err?.message);
    return new Response(JSON.stringify({ error: 'Gagal menghapus artikel.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
