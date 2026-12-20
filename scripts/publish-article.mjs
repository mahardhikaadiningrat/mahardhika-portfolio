#!/usr/bin/env node
/**
 * Mac Bridge: Otomatisasi upload gambar + kirim draft artikel dari Clipboard (Gemini for Mac)
 * ke endpoint /api/upload dan /api/articles.
 *
 * Penggunaan:
 *   node scripts/publish-article.mjs
 *   node scripts/publish-article.mjs --publish
 *   node scripts/publish-article.mjs --file ./draft.json --images-dir ~/Downloads/draft-artikel
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif']);
const MIME_MAP = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
};

function loadLocalEnv() {
  const env = {};
  for (const filename of ['.env.local', '.env']) {
    const filePath = path.resolve(process.cwd(), filename);
    if (!fs.existsSync(filePath)) continue;
    for (const line of fs.readFileSync(filePath, 'utf-8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      if (!(key in env)) env[key] = val;
    }
  }
  return env;
}

function parseArgs(argv) {
  const opts = {
    file: '',
    imagesDir: '',
    publish: false,
    openBrowser: true,
    archiveImages: true,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--file' && argv[i + 1]) opts.file = argv[++i];
    else if (arg === '--images-dir' && argv[i + 1]) opts.imagesDir = argv[++i];
    else if (arg === '--publish') opts.publish = true;
    else if (arg === '--no-open') opts.openBrowser = false;
    else if (arg === '--keep-images') opts.archiveImages = false;
  }
  return opts;
}

function extractArticleJson(rawText) {
  let text = String(rawText || '').trim();
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    text = text.slice(firstBrace, lastBrace + 1);
  }
  return JSON.parse(text);
}

async function resolveCanonicalSiteUrl(siteUrl) {
  try {
    const res = await fetch(siteUrl, { method: 'HEAD', redirect: 'follow' });
    const finalOrigin = new URL(res.url).origin;
    if (finalOrigin && finalOrigin !== siteUrl) {
      console.log(`↪️  Redirect terdeteksi: menggunakan ${finalOrigin}`);
      return finalOrigin;
    }
  } catch {
    // Abaikan jika gagal cek redirect
  }
  return siteUrl;
}

async function uploadImage(siteUrl, token, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_MAP[ext] || 'image/png';
  const buffer = fs.readFileSync(filePath);
  const blob = new Blob([buffer], { type: mime });
  const formData = new FormData();
  formData.append('file', blob, path.basename(filePath));

  const res = await fetch(`${siteUrl}/api/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.url) {
    throw new Error(data.error || `Gagal upload ${path.basename(filePath)} (HTTP ${res.status})`);
  }
  return data.url;
}

async function main() {
  const localEnv = loadLocalEnv();
  const opts = parseArgs(process.argv.slice(2));

  const rawSiteUrl = (process.env.SITE_URL || localEnv.SITE_URL || 'http://localhost:4321').replace(/\/$/, '');
  const siteUrl = await resolveCanonicalSiteUrl(rawSiteUrl);
  const token = process.env.ADMIN_API_TOKEN || localEnv.ADMIN_API_TOKEN || '';
  const defaultImagesDir = path.join(os.homedir(), 'Downloads', 'draft-artikel');
  const imagesDir = opts.imagesDir || process.env.ARTICLE_IMAGES_DIR || localEnv.ARTICLE_IMAGES_DIR || defaultImagesDir;

  if (!token) {
    console.error('❌ ADMIN_API_TOKEN belum diatur di .env.local atau environment variable.');
    process.exit(1);
  }

  const rawInput = opts.file
    ? fs.readFileSync(path.resolve(opts.file), 'utf-8')
    : execFileSync('pbpaste', { encoding: 'utf-8' });

  if (!rawInput.trim()) {
    console.error('❌ Clipboard / file JSON kosong.');
    process.exit(1);
  }

  const article = extractArticleJson(rawInput);
  if (!article.title || !article.content) {
    console.error('❌ JSON harus memiliki minimal "title" dan "content".');
    process.exit(1);
  }

  const slug =
    String(article.slug || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/(^-|-$)/g, '') ||
    String(article.title)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

  let coverImage = article.cover_image || null;
  const galleryImages = Array.isArray(article.gallery_images) ? [...article.gallery_images] : [];
  const uploadedFiles = [];

  if (fs.existsSync(imagesDir)) {
    const entries = fs
      .readdirSync(imagesDir, { withFileTypes: true })
      .filter((d) => d.isFile() && IMAGE_EXTENSIONS.has(path.extname(d.name).toLowerCase()))
      .map((d) => path.join(imagesDir, d.name))
      .sort((a, b) => {
        const aIsCover = path.basename(a).toLowerCase().startsWith('cover');
        const bIsCover = path.basename(b).toLowerCase().startsWith('cover');
        if (aIsCover !== bIsCover) return aIsCover ? -1 : 1;
        return fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs;
      });

    for (const imgPath of entries) {
      console.log(`⬆️  Mengupload gambar: ${path.basename(imgPath)}...`);
      const url = await uploadImage(siteUrl, token, imgPath);
      uploadedFiles.push(imgPath);
      if (!coverImage) {
        coverImage = url;
      } else {
        galleryImages.push(url);
      }
    }
  }

  const payload = {
    slug,
    title: String(article.title).trim(),
    excerpt: String(article.excerpt || '').trim() || String(article.title).trim(),
    content: String(article.content),
    category: article.category || 'AI',
    tags: Array.isArray(article.tags)
      ? article.tags
      : String(article.tags || '')
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
    cover_image: coverImage,
    gallery_images: galleryImages,
    is_featured: Boolean(article.is_featured),
    status: opts.publish ? 'published' : 'draft',
  };

  console.log(`📝 Mengirim artikel "${payload.title}" (${payload.status}) ke ${siteUrl}...`);
  const res = await fetch(`${siteUrl}/api/articles`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  const result = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`❌ Gagal menyimpan artikel (HTTP ${res.status}):`, result.error || result);
    process.exit(1);
  }

  if (opts.archiveImages && uploadedFiles.length > 0) {
    const archiveDir = path.join(imagesDir, 'uploaded');
    fs.mkdirSync(archiveDir, { recursive: true });
    for (const imgPath of uploadedFiles) {
      const dest = path.join(archiveDir, `${Date.now()}-${path.basename(imgPath)}`);
      fs.renameSync(imgPath, dest);
    }
    console.log(`📦 ${uploadedFiles.length} gambar dipindahkan ke ${archiveDir}`);
  }

  console.log(`✅ Berhasil! Artikel tersimpan sebagai "${payload.status}".`);
  if (opts.openBrowser) {
    const targetUrl = opts.publish ? `${siteUrl}/articles/${slug}` : `${siteUrl}/admin`;
    execFileSync('open', [targetUrl]);
  }
}

main().catch((err) => {
  console.error('❌ Error:', err.message);
  process.exit(1);
});
