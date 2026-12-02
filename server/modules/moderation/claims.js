import { createHash } from 'node:crypto';

// Experience entries predate moderation and have no database IDs.
export function achievementKey(entry) {
  const fields = [entry.name, entry.edition, entry.stage || '', entry.placement, entry.result?.kind, entry.result?.value,
    entry.tournament?.id, entry.competition?.leagueId, entry.competition?.seriesId, entry.competition?.stageIds,
    entry.liquipedia?.wiki, entry.liquipedia?.id];
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}
