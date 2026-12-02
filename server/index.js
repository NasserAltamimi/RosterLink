import mongoose from 'mongoose';
import { readConfig } from './config.js';
import { connectDatabase } from './db.js';
import { createApp } from './app.js';
import { User } from './modules/auth/model.js';
import { Game } from './modules/games/model.js';
import { PlayerProfile, PlayerGame } from './modules/profiles/model.js';
import { recruitmentModels } from './modules/recruitment/models.js';
import { postModels } from './modules/posts/models.js';
import { ModerationReport } from './modules/moderation/model.js';
import { IdentityClaim } from './modules/profiles/identity-claims.js';

try {
  const config = readConfig();
  await connectDatabase(config.mongoUri);
  await Promise.all([User, Game, PlayerProfile, PlayerGame, ModerationReport, IdentityClaim, ...recruitmentModels, ...postModels].map(model => model.init()));
  const app = createApp(config);
  const server = app.listen(config.port, config.host, () => console.log(`RosterLink HTTP listening on port ${config.port}`));
  const stop = () => server.close(async () => { await app.locals.sessionStore.close(); await mongoose.disconnect(); process.exit(0); });
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} catch (error) {
  console.error(`Unable to start RosterLink (${error.name}). Check .env and start MongoDB.`, error.name === 'Error' ? error.message : '');
  process.exitCode = 1;
  await mongoose.disconnect();
}
