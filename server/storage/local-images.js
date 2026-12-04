import { mkdir, writeFile, unlink, access } from 'node:fs/promises';
import { resolve, join, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import multer from 'multer';
import { HttpError } from '../lib/errors.js';

import { put, del } from '@vercel/blob';
import { hostedMedia, consumeUpload, uploadTicket, sendBlob } from './blob.js';

const multipartImage = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 1 } }).single('image');

export async function receiveImage(req,res,next) {
  if (await uploadTicket(req,res,false)) return;
  if (hostedMedia() && req.is('application/json')) {
    req.file = await consumeUpload(req,req.body.image,false);
    return next();
  }
  return multipartImage(req,res,next);
}

export function localImageStorage(directory, prefix = 'images') {
  const root = resolve(directory);
  const pathFor = key => {
    if (basename(key) !== key || !/^[a-f0-9-]+\.webp$/.test(key)) throw new Error('Invalid storage key');
    return join(root, key);
  };
  return {
    async save(file, kind) {
      if (!file) throw new HttpError(400, 'Choose an image to upload.');
      const expectedFormats = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };
      if (!expectedFormats[file.mimetype]) throw new HttpError(400, 'Choose a JPEG, PNG, or WebP image.');
      let buffer;
      try {
        const image = sharp(file.buffer, { limitInputPixels: 20_000_000, animated: false, failOn: 'warning' });
        const metadata = await image.metadata();
        if (metadata.format !== expectedFormats[file.mimetype] || (metadata.pages || 1) > 1) throw new Error('Invalid image format');
        const bound = kind === 'post' ? 2160 : 640;
        buffer = await image.rotate().resize({ width: kind === 'header' ? 1920 : bound, height: kind === 'header' ? 1080 : bound, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
      } catch {
        throw new HttpError(400, 'The image could not be read. Use a valid, non-animated JPEG, PNG, or WebP under 20 megapixels.');
      }
      const key = `${randomUUID()}.webp`;
      if (hostedMedia()) {
        await put(prefix + '/' + key, buffer, {access:'private', contentType:'image/webp'});
        return key;
      }
      await mkdir(root, { recursive: true });
      await writeFile(pathFor(key), buffer, { flag: 'wx' });
      return key;
    },
    async send(req,res,key) {
      if (hostedMedia()) return sendBlob(req,res,prefix + '/' + key);
      let path;
      try { path = await this.path(key); } catch { throw new HttpError(404,'Image not found.'); }
      res.type('webp').sendFile(path, { dotfiles:'allow' });
    },
    async path(key) { const path = pathFor(key); await access(path); return path; },
    async remove(key) {
      if (!key) return;
      if (hostedMedia()) return del(prefix + '/' + key);
      try { await unlink(pathFor(key)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    },
  };
}
