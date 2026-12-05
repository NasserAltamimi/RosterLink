import { otpMailer, verified } from './otp-helper.js';
import { before, after, beforeEach, test } from 'node:test';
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
import { PlayerProfile } from '../server/modules/profiles/model.js';
import { Organization } from '../server/modules/recruitment/models.js';
import { IdentityClaim, publicIdentity } from '../server/modules/profiles/identity-claims.js';

let mongo, app, directory, owner, reviewer, outsider, org;
const password = 'identity-test-password';
const record = { name: 'TestPlayer', url: 'https://liquipedia.net/rocketleague/TestPlayer',
  fetchedAt: '2026-12-02T00:00:00Z', achievementsAvailable: true,
  achievements: [{ title: 'Test Cup', placement: '1st', date: '2026-11-26', url: 'https://liquipedia.net/rocketleague/Test_Cup' }] };
let providerUnavailable = false;
before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'rosterlink-identity-'));
  mongo = await MongoMemoryServer.create({ binary: { version: '8.0.17', downloadDir: resolve('.local-data/mongodb-binaries') } });
  const mongoUri = mongo.getUri(); await connectDatabase(mongoUri);
  const passwordHash = await hashPassword(password);
  [owner, reviewer, outsider] = await User.create(['owner','reviewer','outsider'].map(name => ({ email: `${name}@example.test`, passwordHash })));
  await PlayerProfile.create({ owner: owner._id, displayName: 'Test Player', region: 'Saudi Arabia', languages: ['English'] });
  org = await Organization.create({ name: 'Review Club', description: 'Identity integration test organization.', region: 'Saudi Arabia', managers: [reviewer._id] });
  await IdentityClaim.init();
  app = createApp({ otpMailer, mongoUri, sessionSecret: 'identity-test-'.repeat(4), uploadDir: directory, origin: 'http://localhost',
    identityLookup: async () => providerUnavailable ? { status: 'unavailable' } : { status: 'ok', record } });
});
after(async () => {
  await app?.locals.sessionStore.close(); await mongoose.disconnect(); await mongo?.stop();
  if (directory) await rm(directory, { recursive: true, force: true });
});
beforeEach(async () => { await IdentityClaim.deleteMany({}); providerUnavailable = false; });
async function login(account) {
  const agent = request.agent(app); const s = await agent.get('/api/auth/session');
  const r = await verified(agent, s.body.csrfToken, 'login', { email: account.email, password });
  return { agent, token: r.body.csrfToken };
}
const body = () => ({ url: record.url, evidence: 'Public competitive identity evidence.', organization: org.id });
const submit = s => s.agent.put('/api/identity-claims/mine').set('X-CSRF-Token',s.token).send(body());

test('identity claim persists through information request, resubmission, approval, search, visibility and withdrawal', async () => {
  const player = await login(owner), manager = await login(reviewer);
  const preview = await player.agent.get('/api/identity-claims/record').query({url:record.url}).expect(200);
  assert.equal(preview.body.record.name, record.name);
  let r = await submit(player).expect(200); let claim = r.body.claim;
  assert.equal(claim.status,'pending'); assert.equal(claim.showPlayer,false);
  const review = (input) => manager.agent.patch(`/api/identity-claims/organizations/${org.id}/${claim.id}`).set('X-CSRF-Token',manager.token).send(input);
  r = await review({ status:'more_information', note:'Please add evidence.', updatedAt:claim.updatedAt }).expect(200); claim=r.body.claim;
  r = await player.agent.put('/api/identity-claims/mine').set('X-CSRF-Token',player.token).send({...body(),updatedAt:claim.updatedAt}).expect(200);claim=r.body.claim;
  r=await review({status:'approved',note:'Identity evidence reviewed.',updatedAt:claim.updatedAt}).expect(200);claim=r.body.claim;
  const list=await manager.agent.get(`/api/identity-claims/organizations/${org.id}?status=approved&name=st%20Pl`).expect(200);
  assert.equal(list.body.claims.length,1);
  assert.equal((await manager.agent.get(`/api/identity-claims/organizations/${org.id}?status=approved&name=NoMatch`).expect(200)).body.claims.length,0);
  r=await player.agent.patch('/api/identity-claims/mine/visibility').set('X-CSRF-Token',player.token).send({updatedAt:claim.updatedAt,showPlayer:false,showAchievements:true}).expect(200);claim=r.body.claim;
  const persisted=await IdentityClaim.findById(claim.id);const publicRecord=publicIdentity(persisted);
  assert.equal(publicRecord.name,undefined);assert.equal(publicRecord.achievements.length,1);
  const freshLogin=await login(owner);assert.equal((await freshLogin.agent.get('/api/identity-claims/mine').expect(200)).body.claim.status,'approved');
  await player.agent.post('/api/identity-claims/mine/withdraw').set('X-CSRF-Token',player.token).send({updatedAt:claim.updatedAt}).expect(200);
  const withdrawn=await IdentityClaim.findById(claim.id);assert.equal(withdrawn.status,'withdrawn');assert.equal(publicIdentity(withdrawn),null);assert.equal(withdrawn.showAchievements,false);
});

test('identity review enforces organization access, CSRF, private defaults and one winner for concurrent decisions', async () => {
  const player=await login(owner), manager=await login(reviewer), other=await login(outsider);
  await player.agent.put('/api/identity-claims/mine').send(body()).expect(403);
  const {body:r}=await submit(player).expect(200);const claim=r.claim;
  await submit(player).expect(409);
  await other.agent.get(`/api/identity-claims/organizations/${org.id}`).expect(403);
  assert.equal((await other.agent.get('/api/identity-claims/mine').expect(200)).body.claim,null);
  await player.agent.patch('/api/identity-claims/mine/visibility').set('X-CSRF-Token',player.token).send({updatedAt:claim.updatedAt,showPlayer:true,showAchievements:true}).expect(409);
  const results=await Promise.all(['approved','rejected'].map(status => manager.agent.patch(`/api/identity-claims/organizations/${org.id}/${claim.id}`).set('X-CSRF-Token',manager.token).send({status,note:'Independent reviewer decision.',updatedAt:claim.updatedAt})));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const persisted=await IdentityClaim.findById(claim.id);assert.equal(publicIdentity(persisted),null);
});

test('provider unavailability cannot create an identity claim in the database', async () => {
  const player=await login(owner);providerUnavailable=true;
  await submit(player).expect(503);assert.equal(await IdentityClaim.countDocuments(),0);
});
