import assert from 'node:assert/strict';

const inbox = new Map();
export async function otpMailer({ email, code }) {
  inbox.set(email, code);
}
export async function verified(agent, csrf, purpose, credentials) {
  const email = credentials.email.trim().toLowerCase();
  const begin = await agent.post('/api/auth/' + purpose).set('X-CSRF-Token', csrf).send(credentials).expect(202);
  assert.equal(begin.body.user, undefined);
  const code = inbox.get(email);
  assert.match(code, /^\d{6}$/);
  inbox.delete(email);
  return agent.post('/api/auth/verify-code').set('X-CSRF-Token', csrf).send({ email, purpose, code })
    .expect(purpose === 'register' ? 201 : 200);
}
