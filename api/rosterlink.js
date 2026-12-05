import { readConfig } from '../server/config.js';
import { connectDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';
import { Game } from '../server/modules/games/model.js';
import { liquipediaGames, syncLiquipediaGames } from '../server/modules/games/liquipedia-catalog.js';
import mongoose from 'mongoose';

let pending;
async function initialize() {
  const config = readConfig();
  if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error('Private Blob store required');
  await connectDatabase(config.mongoUri);
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  const existingWikis = new Set(await Game.distinct('liquipediaWiki'));
  const missing = liquipediaGames.filter(([, , wiki]) => !existingWikis.has(wiki));
  if (missing.length) await syncLiquipediaGames(missing);
  return createApp({ ...config, production:true, trustProxy:true });
}
export default async function handler(req,res) {
  // Vercel forwards rewrite and share-link parameters to Express routes.
  const url = new URL(req.url, 'https://localhost');
  url.searchParams.delete('path');
  url.searchParams.delete('_vercel_share');
  req.url = url.pathname + url.search;
  if (Object.hasOwn(req, 'query')) delete req.query;
  let app;
  try {
    pending ??= initialize();
    app = await pending;
  } catch {
    pending = undefined;
    return res.status(503).json({ message:'Service initialization unavailable.' });
  }
  return app(req,res);
}
