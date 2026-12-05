import { Router } from 'express';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { User } from './model.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { HttpError, parse } from '../../lib/errors.js';
import { passwordResetRoutes } from './reset.js';
import { sendChallenge, consumeChallenge, pendingChallenge } from './otp.js';

export const credentials = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(254),
  password: z.string().min(12, 'Use at least 12 characters.').max(128, 'Use at most 128 characters.'),
}).strict();
const loginCredentials = credentials.extend({ password: z.string().min(1, 'Enter your password.').max(128) });
const saveSession = req => new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
const regenerate = req => new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
function csrfToken(req) { return req.session.csrfToken ??= randomBytes(32).toString('hex'); }

export function csrfProtection(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const expected = req.session.csrfToken;
  const supplied = req.get('X-CSRF-Token');
  if (!expected || !supplied || Buffer.byteLength(expected) !== Buffer.byteLength(supplied)
    || !timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))) {
    return next(new HttpError(403, 'Your session changed. Refresh the page and try again.'));
  }
  next();
}

export async function sessionUser(req) {
  if (!req.session.userId || !req.session.emailVerifiedAt) return null;
  const user = await User.findOne({ _id: req.session.userId, status: 'active' });
  return user && (req.session.sessionVersion ?? 0) === user.sessionVersion ? user : null;
}

export async function requireUser(req, res, next) {
  const user = await sessionUser(req);
  if (!user) throw new HttpError(401, 'Please log in to continue.');
  req.user = user;
  next();
}

export function authRoutes({ secureCookies = false, origin, resetMailer, otpMailer, sessionSecret, canReview = () => false } = {}) {
  const router = Router();
  const safeUser = user => ({ id: user.id, email: user.email, ...(canReview(user) && { canModerate: true }) });
  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { message: 'Too many attempts. Please try again in 15 minutes.' } });
  router.get('/session', async (req, res) => {
    const user = await sessionUser(req);
    const token = csrfToken(req);
    await saveSession(req);
    res.json({ user: user ? safeUser(user) : null, csrfToken: token });
  });
  const authenticate = async (req, user, res, status = 200) => {
    await regenerate(req);
    req.session.userId = user.id;
    req.session.emailVerifiedAt = Date.now();
    req.session.sessionVersion = user.sessionVersion;
    const token = csrfToken(req);
    await saveSession(req);
    res.status(status).json({ user: safeUser(user), csrfToken: token });
  };
  async function beginVerification(req, res, pending) {
    if (req.session.userId) {
      await regenerate(req);
      csrfToken(req);
      await saveSession(req);
    }
    await sendChallenge(req, pending, otpMailer, sessionSecret);
    res.status(202).json({ verificationRequired: true, csrfToken: csrfToken(req), email: pending.email, resendAt: Date.now() + 60000 });
  }
  router.post('/register', limiter, async (req, res) => {
    const { email, password } = parse(credentials, req.body);
    if (await User.exists({ email })) throw new HttpError(409, 'An account with this email already exists.');
    await beginVerification(req, res, { email, purpose: 'register', passwordHash: await hashPassword(password) });
  });
  // A dummy hash keeps nonexistent-account failures on the same expensive verification path.
  const dummyHash = hashPassword(randomBytes(24).toString('hex'));
  router.post('/login', limiter, async (req, res) => {
    const { email, password } = parse(loginCredentials, req.body);
    const user = await User.findOne({ email }).select('+passwordHash');
    const valid = await verifyPassword(password, user?.passwordHash || await dummyHash);
    if (!valid || !user || user.status !== 'active') throw new HttpError(401, 'Email or password is incorrect.');
    await beginVerification(req, res, { email, purpose: 'login', userId: user._id, version: user.sessionVersion });
  });
  const pendingRequest = z.object({ purpose: z.enum(['login', 'register']) }).strict();
  router.get('/pending-code', async (req, res) => {
    const { purpose } = parse(pendingRequest, req.query);
    const challenge = await pendingChallenge(req, purpose);
    res.json({ pending: challenge ? { email: challenge.email, resendAt: challenge.sentAt.getTime() + 60000 } : null });
  });
  router.post('/resend-code', limiter, async (req, res) => {
    const { purpose } = parse(pendingRequest, req.body);
    const challenge = await pendingChallenge(req, purpose);
    if (!challenge) throw new HttpError(410, 'Verification expired. Please start again.');
    const { email, passwordHash, userId, version } = challenge;
    await sendChallenge(req, { purpose, email, passwordHash, userId, version }, otpMailer, sessionSecret);
    res.status(202).json({ resendAt: Date.now() + 60000 });
  });
  router.post('/verify-code', async (req, res) => {
    const input = parse(credentials.pick({ email: true }).extend({
      purpose: z.enum(['login', 'register']), code: z.string().regex(/^\d{6}$/),
    }), req.body);
    const pending = await consumeChallenge(req, input, sessionSecret);
    if (pending.purpose === 'register') {
      const user = await User.create({ email: pending.email, passwordHash: pending.passwordHash });
      return authenticate(req, user, res, 201);
    }
    const user = await User.findOne({ _id: pending.userId, status: 'active' });
    if (!user || user.sessionVersion !== pending.version) throw new HttpError(401, 'Please log in again.');
    await authenticate(req, user, res);
  });
  router.post('/logout', async (req, res) => {
    await new Promise((resolve, reject) => req.session.destroy(error => error ? reject(error) : resolve()));
    res.clearCookie('rosterlink.sid', { path: '/', httpOnly: true, sameSite: 'lax', secure: secureCookies });
    res.status(204).end();
  });
  router.use(passwordResetRoutes({ origin, resetMailer, credentials }));
  return router;
}
