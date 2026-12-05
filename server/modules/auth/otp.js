import { createHmac, randomInt, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { HttpError } from '../../lib/errors.js';

const challengeSchema = new mongoose.Schema({
  _id: String, sessionId: String, purpose: String, email: String, passwordHash: String,
  userId: mongoose.Schema.Types.ObjectId, version: Number, digest: String,
  nonce: String, sentAt: Date, expiresAt: { type: Date, expires: 0 }, remaining: Number,
});
const Challenge = mongoose.model('EmailChallenge', challengeSchema);
const unavailable = () => new HttpError(503, 'Verification email is unavailable. Please try again shortly.');
const invalid = () => new HttpError(400, 'Invalid or expired code. Check the latest email or request a new code.');
const digest = (secret, nonce, code) => createHmac('sha256', secret).update(nonce + code).digest('hex');

export async function sendChallenge(req, pending, mailer, secret) {
  if (!mailer) throw unavailable();
  const now = Date.now();
  const id = pending.purpose + '/' + pending.email;
  const code = String(randomInt(1000000)).padStart(6, '0');
  const nonce = randomUUID();
  try {
    await Challenge.findOneAndUpdate({ _id: id, sentAt: { $lt: new Date(now - 60000) } }, {
      $set: { ...pending, sessionId: req.sessionID, nonce, digest: digest(secret, nonce, code),
        remaining: 5, sentAt: new Date(now), expiresAt: new Date(now + 600000) },
    }, { upsert: true });
  } catch (error) {
    if (error.code === 11000) throw new HttpError(429, 'Wait one minute before requesting another code.');
    throw error;
  }
  try {
    await mailer({ email: pending.email, code, language: req.acceptsLanguages('en', 'ar') || 'en' });
  } catch {
    await Challenge.deleteOne({ _id: id, nonce });
    throw unavailable();
  }
}

export async function consumeChallenge(req, { email, purpose, code }, secret) {
  const filter = { _id: purpose + '/' + email, sessionId: req.sessionID, remaining: { $gt: 0 }, expiresAt: { $gt: new Date() } };
  const current = await Challenge.findOne(filter).select('nonce');
  if (!current) throw invalid();
  const expected = digest(secret, current.nonce, code);
  const scoped = { ...filter, nonce: current.nonce };
  const verified = await Challenge.findOneAndDelete({ ...scoped, digest: expected });
  if (verified) return verified;
  await Challenge.updateOne({ ...scoped, digest: { $ne: expected } }, { $inc: { remaining: -1 } });
  throw invalid();
}

export async function pendingChallenge(req, purpose) {
  return Challenge.findOne({ sessionId: req.sessionID, purpose, expiresAt: { $gt: new Date() } }).sort({ sentAt: -1 });
}
