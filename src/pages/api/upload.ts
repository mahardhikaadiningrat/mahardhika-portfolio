import type { APIRoute } from 'astro';
import { put } from '@vercel/blob';
import { isAdminAuthorized } from '../../lib/auth';

export const prerender = false;

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isAdminAuthorized(request, cookies)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const blobToken = (
    process.env.BLOB_READ_WRITE_TOKEN ||
    import.meta.env.BLOB_READ_WRITE_TOKEN ||
    ''
  )
    .replace(/^["']|["']$/g, '')
    .trim();

  if (!blobToken) {
    return new Response(
      JSON.stringify({
        error: 'BLOB_READ_WRITE_TOKEN belum terpasang di Environment Variables Vercel.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get('file') as File | null;

    if (!file || file.size === 0) {
      return new Response(JSON.stringify({ error: 'File gambar tidak ditemukan' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Validasi tipe MIME di server (tidak bisa di-bypass dari HTML)
    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      return new Response(
        JSON.stringify({
          error: `Tipe file tidak didukung (${file.type}). Hanya JPEG, PNG, WebP, GIF, AVIF.`,
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Batasi ukuran file maks 5 MB
    if (file.size > MAX_FILE_SIZE_BYTES) {
      return new Response(
        JSON.stringify({ error: 'Ukuran file melebihi batas 5 MB.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const blob = await put(`portfolio/${safeName}`, file, {
      access: 'public',
      token: blobToken,
    });

    return new Response(JSON.stringify({ url: blob.url }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    console.error('[API Upload] Error:', err);
    return new Response(
      JSON.stringify({ error: 'Gagal mengunggah gambar.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
