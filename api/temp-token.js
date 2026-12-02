import {reserveProviderCall} from '../lib/search-quota.js';
import { issueSignedToken, presignUrl } from '@vercel/blob';

const MAX_BYTES = 20 * 1024 * 1024;

async function authConfig() {
  const hasStaticToken = !!process.env.BLOB_READ_WRITE_TOKEN;
  const hasOidc = !!process.env.VERCEL_OIDC_TOKEN && !!process.env.BLOB_STORE_ID;
  return {
    hasStaticToken,
    hasOidc,
    auth: hasStaticToken
      ? { token: process.env.BLOB_READ_WRITE_TOKEN }
      : hasOidc
        ? { oidcToken: process.env.VERCEL_OIDC_TOKEN, storeId: process.env.BLOB_STORE_ID }
        : null,
  };
}

async function buildSignedUrls({ pathname, contentType, size, ttlMinutes, auth }) {
  const now = Date.now();
  const expiresAt = now + ttlMinutes * 60_000;
  const token = await issueSignedToken({
    ...auth,
    pathname,
    operations: ['put', 'get', 'delete'],
    validUntil: expiresAt + 24 * 60 * 60_000,
    allowedContentTypes: [contentType],
    maximumSizeInBytes: Math.max(size || 0, 1024),
  });
  const upload = await presignUrl(token, {
    pathname,
    operation: 'put',
    access: 'private',
    validUntil: now + 10 * 60_000,
    allowedContentTypes: [contentType],
    maximumSizeInBytes: Math.max(size || 0, 1024),
    addRandomSuffix: false,
    allowOverwrite: true,
  });
  const read = await presignUrl(token, {
    pathname,
    operation: 'get',
    access: 'private',
    validUntil: expiresAt,
    useCache: false,
  });
  const remove = await presignUrl(token, {
    pathname,
    operation: 'delete',
    access: 'private',
    validUntil: expiresAt + 24 * 60 * 60_000,
  });
  return { uploadUrl: upload.presignedUrl, url: read.presignedUrl, deleteUrl: remove.presignedUrl, expiresAt };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const rawTtl = Number(req.query?.ttl ?? 30);
    if (!Number.isFinite(rawTtl) || rawTtl <= 0) return res.status(400).json({ error: 'Invalid TTL' });
    const ttl = Math.min(120, Math.max(5, Math.floor(rawTtl)));
    const size = Number(req.query?.size ?? 0);
    if (!Number.isSafeInteger(size) || size < 0) return res.status(400).json({ error: 'Invalid image size' });
    const contentType = String(req.query?.contentType || 'image/png');
    if (size && size > MAX_BYTES) return res.status(413).json({ error: 'Image exceeds 20 MB limit' });
    if (!contentType.startsWith('image/') || !/^image\/(?:jpeg|png|webp|gif|bmp|avif|tiff|x-icon|vnd\.microsoft\.icon|heic|heif)$/i.test(contentType)) return res.status(415).json({ error: 'Only image uploads are allowed' });

    const cfg = await authConfig();
    if (!cfg.auth) {
      return res.status(503).json({
        code: 'BLOB_NOT_CONFIGURED',
        error: 'Vercel Blob store is not connected to this project',
      });
    }

    let budget;try{budget=await reserveProviderCall('upload',req)}catch{return res.status(503).json({code:'UPLOAD_BUDGET_UNAVAILABLE',error:'Temporary upload budget unavailable'})}
    if(!budget.allowed)return res.status(429).json({code:'UPLOAD_BUDGET_EXHAUSTED',error:'Monthly temporary image budget exhausted; use a public image URL or manual engine upload'})
    const expiresAt = Date.now() + ttl * 60_000;
    const pathname = `temp/${expiresAt}-${crypto.randomUUID()}`;
    const signed = await buildSignedUrls({ pathname, contentType, size: Math.max(size, 1), ttlMinutes: ttl, auth: cfg.auth });

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      provider: 'vercel-blob',
      uploadUrl: signed.uploadUrl,
      url: signed.url,
      deleteUrl: signed.deleteUrl,
      expiresAt: signed.expiresAt,
      pathname,
    });
  } catch (error) {
    return res.status(500).json({ error: 'Unable to create signed Blob URLs' });
  }
}