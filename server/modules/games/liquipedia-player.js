import { liquipediaPageUrl } from '../../../shared/liquipedia.js';
import { reserveLiquipediaRequest } from './liquipedia.js';

const hour = 3600000;
const pagePattern = /^[\p{L}\p{M}\p{N}_.()'’ -]{1,100}$/u;
const canonical = value => value.replaceAll(' ', '_').toLowerCase();
const safePage = value => typeof value === 'string' && pagePattern.test(value) && !['.', '..'].includes(value);

export function parsePlayerRecordUrl(value) {
  try {
    const url = new URL(value);
    if (url.origin !== 'https://liquipedia.net' || url.username || url.password || url.search || url.hash) return null;
    const parts = url.pathname.split('/');
    const wiki = parts[1];
    const page = decodeURIComponent(parts[2] || '');
    return parts.length === 3 && /^[a-z0-9]+$/.test(wiki) && safePage(page)
      ? { wiki, page: page.replaceAll(' ', '_') } : null;
  } catch {
    return null;
  }
}

export function createLiquipediaPlayerLookup({ apiKey, fetchImpl = fetch, reserve = reserveLiquipediaRequest, now = Date.now } = {}) {
  const cache = new Map();
  const key = apiKey?.trim();
  let pausedUntil = 0;
  async function get(table, wiki, query, conditions, limit) {
    if (now() < pausedUntil || !await reserve()) return null;
    const url = new URL(`https://api.liquipedia.net/api/v3/${table}`);
    url.search = new URLSearchParams({ wiki, query, conditions, limit });
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json', Authorization: `Apikey ${key}` },
      redirect: 'error', signal: AbortSignal.timeout(6000),
    });
    if ([401, 403, 429].includes(response.status)) pausedUntil = now() + hour;
    if (!response.ok) return null;
    const body = await response.json();
    return Array.isArray(body?.result) && !body.error ? body.result : null;
  }

  return async function lookup({ wiki, page }) {
    if (!/^[a-z0-9]+$/.test(wiki) || !safePage(page) || !key) return { status: 'unavailable' };
    const id = `${wiki}/${canonical(page)}`;
    const old = cache.get(id);
    if (old && now() < old.until) return old.result;
    const fallback = () => old?.data?.status === 'ok' && now() < old.freshUntil + 24 * hour
      ? { ...old.data, stale: true } : { status: 'unavailable' };
    const result = (async () => {
      try {
        const rows = await get('player', wiki, 'pagename, id', `[[pagename::${page}]]`, '5');
        if (!rows) return fallback();
        const record = rows.find(row => safePage(row?.pagename) && canonical(row.pagename) === canonical(page));
        if (!record) return { status: 'not_found' };
        const placements = await get('placement', wiki, 'pagename, participant, placement, date', `[[participant::${page}]]`, '30').catch(() => null);
        const achievements = [];
        for (const row of placements || []) {
          if (!safePage(row?.participant) || canonical(row.participant) !== canonical(page)) continue;
          if (typeof row.pagename !== 'string' || row.pagename.length > 200 ||
            typeof row.placement !== 'string' || !row.placement.trim() || row.placement.length > 60) continue;
          const url = liquipediaPageUrl(wiki, row.pagename);
          if (!url || achievements.some(item => item.url === url && item.placement === row.placement)) continue;
          const date = typeof row.date === 'string' ? row.date.slice(0, 10) : '';
          achievements.push({ title: row.pagename.replaceAll('_', ' '), placement: row.placement.trim(), url,
            date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '' });
          if (achievements.length === 10) break;
        }
        return { status: 'ok', record: {
          name: typeof record.id === 'string' && record.id.trim() ? record.id.trim().slice(0, 100) : record.pagename.replaceAll('_', ' '),
          url: liquipediaPageUrl(wiki, record.pagename), fetchedAt: new Date(now()).toISOString(),
          achievements, achievementsAvailable: placements !== null,
        } };
      } catch {
        return fallback();
      }
    })();
    if (cache.size >= 300 && !cache.has(id)) cache.delete(cache.keys().next().value);
    const entry = { until: now() + hour, result, data: old?.data, freshUntil: old?.freshUntil ?? 0 };
    cache.set(id, entry);
    const data = await result;
    if (data.status === 'ok' && !data.stale) {
      entry.data = data;
      entry.freshUntil = now() + hour;
      entry.until = now() + (data.record.achievementsAvailable ? hour : 60000);
    } else {
      entry.until = now() + (data.status === 'not_found' ? hour : 60000);
    }
    return data;
  };
}
