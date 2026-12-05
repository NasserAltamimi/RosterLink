import { otpMailer, verified } from './otp-helper.js';
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { createApp } from '../server/app.js';
import { connectDatabase } from '../server/db.js';
import { User } from '../server/modules/auth/model.js';
import { hashPassword } from '../server/modules/auth/passwords.js';
import { PlayerGame, PlayerProfile } from '../server/modules/profiles/model.js';
import { Organization } from '../server/modules/recruitment/models.js';
import { Post } from '../server/modules/posts/models.js';
import { ModerationReport } from '../server/modules/moderation/model.js';

const password = 'moderation-test-password';
let mongo, app, directory, mod, player, profile, org, gameSection, post;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'rosterlink-moderation-'));
  mongo = await MongoMemoryServer.create({
    binary: { version: '8.0.17', downloadDir: resolve('.local-data/mongodb-binaries') },
    instance: { storageEngine: 'wiredTiger' },
  });
  const mongoUri = mongo.getUri();
  await connectDatabase(mongoUri);
  const passwordHash = await hashPassword(password);
  [mod, player] = await User.create([
    { email: 'reviewer@example.test', passwordHash }, { email: 'player@example.test', passwordHash },
  ]);
  profile = await PlayerProfile.create({ owner: mod._id, displayName: 'Demo Athlete', region: 'Saudi Arabia', languages: ['English'] });
  org = await Organization.create({ name: 'Demo Club', description: 'Moderation test club.', region: 'Saudi Arabia', managers: [mod._id] });
  gameSection = await PlayerGame.create({ profile: profile._id, game: new mongoose.Types.ObjectId(), schemaVersion: 2,
    details: { platform: 'PC' }, experience: [{ name: 'Community Cup', edition: '2026', placement: 'First' }] });
  post = await Post.create({ authorKind: 'player', authorId: profile._id, body: 'Test community post' });
  await ModerationReport.init();
  app = createApp({ otpMailer, mongoUri, sessionSecret: 'test-secret-'.repeat(4), uploadDir: directory, origin: 'http://localhost', moderatorIds: [mod.id] });
});

after(async () => {
  await app?.locals.sessionStore.close();
  await mongoose.disconnect();
  await mongo?.stop();
  if (directory) await rm(directory, { force: true, recursive: true });
});

beforeEach(async () => {
  await ModerationReport.deleteMany({});
});

async function login(account) {
  const agent = request.agent(app);
  const session = await agent.get('/api/auth/session').expect(200);
  const { body } = await verified(agent, session.body.csrfToken, 'login', { email: account.email, password });
  return { agent, user: body.user, token: body.csrfToken };
}

test('only signed-in users can report valid public targets and one pending copy is stored', async () => {
  const guest = request.agent(app);
  const session = await guest.get('/api/auth/session').expect(200);
  await guest.post('/api/reports').set('X-CSRF-Token', session.body.csrfToken).send({}).expect(401);
  const { agent, user, token } = await login(player);
  assert.equal(user.canModerate, undefined);
  const path = '/api/reports';
  const send = body => agent.post(path).set('X-CSRF-Token', token).send(body);
  await agent.post(path).send({}).expect(403);
  const view = await agent.get(`/api/public/profiles/${profile.id}`).expect(200);
  const [{ reportKey }] = view.body.sections[0].experience;
  assert.match(reportKey, /^[a-f\d]{64}$/);
  const achievement = { kind: 'achievement', subject: profile.id, gameId: String(gameSection.game), claim: reportKey };
  const targets = [{ kind: 'profile', subject: profile.id }, { kind: 'organization', subject: org.id },
    { kind: 'post', subject: post.id }, achievement];
  await send({ ...targets[0], reason: '  ' }).expect(400);
  await send({ ...targets[0], reason: 'x'.repeat(501) }).expect(400);
  await send({ ...targets[0], reason: 'Valid reason', status: 'resolved' }).expect(400);
  await send({ ...achievement, claim: 'a'.repeat(64), reason: 'Unknown claim' }).expect(404);
  for (const target of targets) {
    const response = await send({ ...target, reason: '  Please check this content.  ' }).expect(201);
    assert.deepEqual(response.body, { status: 'pending' });
  }
  await send({ ...targets[0], reason: 'Repeated report' }).expect(409);
  assert.equal(await ModerationReport.countDocuments({ reporter: player._id }), 4);
  await PlayerProfile.updateOne({ _id: profile._id }, { $set: { 'publicFields.tournamentExperience': false } });
  await send({ ...achievement, reason: 'Formerly public claim' }).expect(404);
  await Post.updateOne({ _id: post._id }, { $set: { deletedAt: new Date() } });
  await send({ ...targets[2], reason: 'Deleted post' }).expect(404);
});

test('only configured moderators can access the private queue and record an outcome once', async () => {
  const ordinary = await login(player);
  const admin = await login(mod);
  assert.equal(admin.user.canModerate, true);
  await ordinary.agent.get('/api/reports/review').expect(403);
  await ordinary.agent.post('/api/reports').set('X-CSRF-Token', ordinary.token)
    .send({ kind: 'organization', subject: org.id, reason: 'Please check this content.' }).expect(201);
  const list = await admin.agent.get('/api/reports/review').expect(200);
  const report = list.body.reports.find(row => row.kind === 'organization');
  assert.equal(report.reason, 'Please check this content.');
  assert.equal(report.reporter, undefined);
  assert.equal(report.targetPath, `/organizations/${org.id}`);
  const path = `/api/reports/review/${report.id}`;
  const outcome = { status: 'dismissed', reviewNote: 'Reviewed the public organization.' };
  await ordinary.agent.patch(path).set('X-CSRF-Token', ordinary.token).send(outcome).expect(403);
  await admin.agent.patch(path).set('X-CSRF-Token', admin.token).send({ ...outcome, status: 'pending' }).expect(400);
  const responses = await Promise.all([1, 2].map(() => admin.agent.patch(path).set('X-CSRF-Token', admin.token).send(outcome)));
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  const resolved = await admin.agent.get('/api/reports/review?status=dismissed').expect(200);
  assert.equal(resolved.body.reports[0].reviewNote, outcome.reviewNote);
  assert.equal(resolved.body.reports[0].id, report.id);
  const record = await ModerationReport.findById(report.id);
  assert.equal(String(record.reviewer), mod.id);
  assert.ok(record.reviewedAt);
  assert.equal(await Organization.countDocuments({ _id: org._id }), 1);
  const personal = await ordinary.agent.get('/api/reports/mine').expect(200);
  assert.equal(personal.body.reports.length, 1);
  assert.equal(personal.body.reports[0].status, 'dismissed');
  assert.equal(personal.body.reports[0].reviewNote, undefined);
  assert.equal(personal.body.reports[0].reporter, undefined);
  const anotherAccount = await admin.agent.get('/api/reports/mine').expect(200);
  assert.deepEqual(anotherAccount.body.reports, []);
});
