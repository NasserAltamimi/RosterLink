import { readConfig } from '../server/config.js';
import { connectDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';
import { Game } from '../server/modules/games/model.js';
import { syncLiquipediaGames } from '../server/modules/games/liquipedia-catalog.js';
import mongoose from 'mongoose';

let pending;
async function initialize() {
  const config = readConfig();
  if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error('Private Blob store required');
  await connectDatabase(config.mongoUri);
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  if (!await Game.exists({ enabled:true })) await syncLiquipediaGames();
  return createApp({ ...config, production:true, trustProxy:true });
}
export default async function handler(req,res) {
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
