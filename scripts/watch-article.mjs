#!/usr/bin/env node
/**
 * Background Watcher (macOS launchd) untuk memantau Clipboard + folder ~/Downloads/draft-artikel.
 * Begitu JSON artikel baru di-copy dari Gemini for Mac, script otomatis:
 * 1. Mengupload gambar dari ~/Downloads/draft-artikel ke /api/upload
 * 2. Mengirim artikel sebagai draft ke /api/articles
 * 3. Menampilkan notifikasi macOS & membuka /admin
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const POLL_INTERVAL_MS = 2000;
const STATE_FILE = path.join(os.tmpdir(), 'mahardhika-article-watcher.hash');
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

function notifyMac(message, subtitle = 'Artikel Otomatis') {
  try {
    const safeMsg = String(message).replace(/"/g, '\\"');
    const safeSub = String(subtitle).replace(/"/g, '\\"');
    execFileSync('osascript', [
      '-e',
      `display notification "${safeMsg}" with title "Mahardhika Portfolio" subtitle "${safeSub}"`,
    ]);
  } catch {
    // Abaikan jika osascript gagal
  }
}

function tryParseArticleJson(rawText) {
  const text = String(rawText || '').trim();
  if (!text || text.length < 40) return null;

  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;

  const candidate = text.slice(firstBrace, lastBrace + 1);
  if (!candidate.includes('"title"') || !candidate.includes('"content"')) return null;

  try {
    const parsed = JSON.parse(candidate);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.title === 'string' &&
      typeof parsed.content === 'string' &&
      parsed.title.trim().length > 0 &&
      parsed.content.trim().length > 0 &&
      (parsed.excerpt || parsed.category || parsed.slug)
    ) {
      return { parsed, normalized: candidate };
    }
  } catch {
    return null;
  }
  return null;
}

async function resolveCanonicalSiteUrl(siteUrl) {
  try {
    const res = await fetch(siteUrl, { method: 'HEAD', redirect: 'follow' });
    const finalOrigin = new URL(res.url).origin;
    if (finalOrigin && finalOrigin !== siteUrl) {
      console.log(`[Watcher] ↪️  Redirect terdeteksi: menggunakan ${finalOrigin}`);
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

function getLastHash() {
  try {
    return fs.existsSync(STATE_FILE) ? fs.readFileSync(STATE_FILE, 'utf-8').trim() : '';
  } catch {
    return '';
  }
}

function saveLastHash(hash) {
  try {
    fs.writeFileSync(STATE_FILE, hash);
  } catch {
    // Abaikan jika gagal menulis state
  }
}

async function processArticle(article, siteUrl, token, imagesDir) {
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
      console.log(`[Watcher] Upload gambar: ${path.basename(imgPath)}`);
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
    status: 'draft',
  };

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
    throw new Error(result.error || `HTTP ${res.status}`);
  }

  if (uploadedFiles.length > 0) {
    const archiveDir = path.join(imagesDir, 'uploaded');
    fs.mkdirSync(archiveDir, { recursive: true });
    for (const imgPath of uploadedFiles) {
      fs.renameSync(imgPath, path.join(archiveDir, `${Date.now()}-${path.basename(imgPath)}`));
    }
  }

  console.log(`[Watcher] ✅ Tersimpan sebagai draft: ${payload.title}`);
  notifyMac(`"${payload.title}" masuk sebagai Draft. Membuka /admin...`, 'Siap Publish');
  execFileSync('open', [`${siteUrl}/admin`]);
}

async function main() {
  const localEnv = loadLocalEnv();
  const rawSiteUrl = (process.env.SITE_URL || localEnv.SITE_URL || 'https://mahardhikaadiningrat.my.id').replace(/\/$/, '');
  const siteUrl = await resolveCanonicalSiteUrl(rawSiteUrl);
  const token = process.env.ADMIN_API_TOKEN || localEnv.ADMIN_API_TOKEN || '';
  const imagesDir =
    process.env.ARTICLE_IMAGES_DIR ||
    localEnv.ARTICLE_IMAGES_DIR ||
    path.join(os.homedir(), 'Downloads', 'draft-artikel');

  if (!token) {
    console.error('[Watcher] ❌ ADMIN_API_TOKEN belum diatur di .env.local');
    process.exit(1);
  }

  // Simpan hash clipboard awal agar item lama di clipboard tidak langsung terkirim saat watcher baru nyala
  try {
    const initialClip = execFileSync('pbpaste', { encoding: 'utf-8' });
    const initialParsed = tryParseArticleJson(initialClip);
    if (initialParsed && !getLastHash()) {
      const initHash = crypto.createHash('sha256').update(initialParsed.normalized).digest('hex');
      saveLastHash(initHash);
    }
  } catch {
    // Abaikan
  }

  console.log(`[Watcher] Aktif memantau clipboard & ${imagesDir} -> ${siteUrl}`);
  let busy = false;
  let lastFailedHash = '';

  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const clip = execFileSync('pbpaste', { encoding: 'utf-8' });
      const found = tryParseArticleJson(clip);
      if (!found) {
        lastFailedHash = '';
        return;
      }

      const hash = crypto.createHash('sha256').update(found.normalized).digest('hex');
      if (hash === getLastHash() || hash === lastFailedHash) return;

      console.log(`[Watcher] Mendeteksi JSON artikel baru: "${found.parsed.title}"`);
      await processArticle(found.parsed, siteUrl, token, imagesDir);
      saveLastHash(hash);
      lastFailedHash = '';
    } catch (err) {
      const clip = (() => {
        try {
          return execFileSync('pbpaste', { encoding: 'utf-8' });
        } catch {
          return '';
        }
      })();
      const found = tryParseArticleJson(clip);
      if (found) {
        lastFailedHash = crypto.createHash('sha256').update(found.normalized).digest('hex');
      }
      console.error('[Watcher] ❌ Gagal memproses:', err.message);
      notifyMac(err.message, 'Gagal Upload Artikel');
    } finally {
      busy = false;
    }
  }, POLL_INTERVAL_MS);
}

main();
