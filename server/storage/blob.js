import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { get, del } from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { mediaLimits } from '../../shared/post-media.js';
import { HttpError } from '../lib/errors.js';

const types = { 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp', 'video/mp4':'mp4', 'video/webm':'webm' };
export const hostedMedia = () => Boolean(process.env.VERCEL && process.env.BLOB_READ_WRITE_TOKEN);

// Called inside the same authorized mutation route as the final save.
export async function uploadTicket(req, res, allowVideo) {
  if (!hostedMedia() || !req.body?.requestUpload) return false;
  const type = req.body.requestUpload;
  if (!Object.hasOwn(types, type) || (!allowVideo && !type.startsWith('image/'))) throw new HttpError(400, 'Unsupported file type.');
  const pathname = 'staging/' + req.user.id + '/' + randomUUID() + '.' + types[type];
  const token = await generateClientTokenFromReadWriteToken({
    token: process.env.BLOB_READ_WRITE_TOKEN, pathname, allowedContentTypes: [type],
    maximumSizeInBytes: type.startsWith('video/') ? mediaLimits.videoBytes : mediaLimits.photoBytes,
    validUntil: Date.now() + 10 * 60000, addRandomSuffix: false, allowOverwrite: false, ttlDays: 1
  });
  res.json({ token, pathname });
  return true;
}

export async function consumeUpload(req, key, allowVideo) {
  const match = typeof key === 'string' && /^staging\/([a-f0-9]{24})\/[a-f0-9-]{36}\.(jpg|png|webp|mp4|webm)$/.exec(key);
  if (!match || match[1] !== req.user.id) throw new HttpError(400, 'Invalid upload reference.');
  const file = await get(key, { access:'private', useCache:false });
  if (!file?.stream) throw new HttpError(400, 'Upload has expired. Select the file again.');
  try {
    const mimetype = file.blob.contentType;
    const photo = mimetype.startsWith('image/');
    if (types[mimetype] !== match[2] || (!allowVideo && !photo) || file.blob.size > (photo ? mediaLimits.photoBytes : mediaLimits.videoBytes)) throw new HttpError(400, 'Invalid attachment.');
    const buffer = Buffer.from(await new Response(file.stream).arrayBuffer());
    return { buffer, mimetype, size:buffer.length };
  } finally { await del(key); }
}

export async function sendBlob(req, res, path) {
  const file = await get(path, { access:'private', headers:req.headers.range ? { range:req.headers.range } : {} });
  if (!file?.stream) throw new HttpError(404, 'Media not found.');
  for (const header of ['content-type','content-length','content-range','accept-ranges']) {
    if (file.headers.has(header)) res.set(header,file.headers.get(header));
  }
  if (file.headers.has('content-range')) res.status(206);
  await pipeline(Readable.fromWeb(file.stream),res);
}
