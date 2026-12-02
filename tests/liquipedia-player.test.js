import assert from 'node:assert/strict';
import test from 'node:test';
import { createLiquipediaPlayerLookup, parsePlayerRecordUrl } from '../server/modules/games/liquipedia-player.js';
import { publicIdentity } from '../server/modules/profiles/identity-claims.js';

const source = { wiki: 'rocketleague', page: 'Player_(RL)' };
const playerPage = 'https://liquipedia.net/rocketleague/Player_(RL)';

test('player record URLs are canonicalized and constrained to public Liquipedia page names', () => {
  assert.deepEqual(parsePlayerRecordUrl(playerPage), source);
  for (const invalid of ['https://example.test/rocketleague/Player', 'https://liquipedia.net/rocketleague/A%5D', 'https://liquipedia.net/rocketleague/A%2FB', playerPage + '?edit=1', playerPage + '#history']) {
    assert.equal(parsePlayerRecordUrl(invalid), null);
  }
});

test('player and direct placements are attributed, filtered and reused while the cached record is fresh', async () => {
  const calls = [];
  let time = Date.UTC(2026, 11, 1);
  let available = true;
  const lookup = createLiquipediaPlayerLookup({
    apiKey: 'fixture', now: () => time, reserve: async () => available,
    fetchImpl: async (url, options) => {
      assert.equal(options.headers.Authorization, 'Apikey fixture');
      calls.push(url.pathname);
      assert.equal(url.searchParams.get('wiki'), 'rocketleague');
      return Response.json({ result: url.pathname.endsWith('/player')
        ? [{ pagename: 'Different_Player', id: 'Other' }, { pagename: 'Player_(RL)', id: 'Player' }]
        : [{ pagename: 'Riyadh_Cup', participant: 'Player_(RL)', placement: '1', date: '2026-11-26' },
          { pagename: 'Other_Event', participant: 'Another_Player', placement: '2' }] });
    },
  });
  const result = await lookup(source);
  assert.equal(result.status, 'ok');
  assert.equal(result.record.name, 'Player');
  assert.equal(result.record.url, 'https://liquipedia.net/rocketleague/Player_(RL)');
  assert.deepEqual(result.record.achievements, [{ date: '2026-11-26', title: 'Riyadh Cup', placement: '1', url: 'https://liquipedia.net/rocketleague/Riyadh_Cup' }]);
  assert.deepEqual(await lookup(source), result);
  assert.equal(calls.length, 2);
  time += 3600001;
  available = false;
  assert.equal((await lookup(source)).stale, true);
});

test('unavailable placements are differentiated from a verified player with no matching placements', async () => {
  const lookup = createLiquipediaPlayerLookup({
    apiKey: 'fixture', reserve: async () => true,
    fetchImpl: async url => url.pathname.endsWith('/player')
      ? Response.json({ result: [{ pagename: source.page }] }) : new Response('', { status: 503 }),
  });
  const result = await lookup(source);
  assert.equal(result.status, 'ok');
  assert.equal(result.record.achievementsAvailable, false);
  assert.deepEqual(result.record.achievements, []);
});

test('public identity contains only owner-selected fields from an approved claim', () => {
  const claim = { status: 'pending', showPlayer: true, showAchievements: false, evidence: 'private', note: 'private',
    record: { name: 'Player', url: playerPage, fetchedAt: '2026-12-01', achievements: [{ title: 'Private choice' }] } };
  assert.equal(publicIdentity(claim), null);
  assert.deepEqual(publicIdentity({ ...claim, status: 'approved' }), {
    provider: 'Liquipedia', sourceUrl: playerPage, fetchedAt: '2026-12-01', name: 'Player',
  });
  assert.equal(publicIdentity({ ...claim, status: 'withdrawn' }), null);
});
