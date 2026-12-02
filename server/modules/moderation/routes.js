import { Router } from 'express';
import { z } from 'zod';
import { requireUser } from '../auth/routes.js';
import { PlayerGame, PlayerProfile } from '../profiles/model.js';
import { Organization } from '../recruitment/models.js';
import { Post } from '../posts/models.js';
import { authorScope } from '../posts/routes.js';
import { resolvePrivacy } from '../../../shared/profile-privacy.js';
import { HttpError, parse } from '../../lib/errors.js';
import { achievementKey } from './claims.js';
import { ModerationReport, reportKinds, reportOutcomes } from './model.js';

const id = z.string().regex(/^[a-f\d]{24}$/i);
const reason = z.string().trim().min(3).max(500);
const reportInput = z.strictObject({
  kind: z.enum(reportKinds), subject: id, reason,
  gameId: id.optional(), claim: z.string().regex(/^[a-f\d]{64}$/).optional(),
}).refine(value => value.kind === 'achievement'
  ? Boolean(value.gameId && value.claim) : !value.gameId && !value.claim,
{ message: 'Select a valid report target.' });

const notFound = () => new HttpError(404, 'This report target is no longer available.');

async function targetFor(input) {
  const { kind, subject } = input;
  if (kind === 'organization') {
    const org = await Organization.findById(subject);
    if (!org) throw notFound();
    return { targetLabel: org.name, targetPath: `/organizations/${org.id}` };
  }
  if (kind === 'post') {
    const post = await Post.findOne({ _id: subject, deletedAt: null });
    if (!post) throw notFound();
    const { author } = await authorScope(post.authorKind, post.authorId, null);
    return { targetLabel: post.body?.slice(0, 300) || author.name, targetPath: `${author.url}#post-${post.id}` };
  }
  const profile = await PlayerProfile.findById(subject);
  if (!profile) throw notFound();
  const path = `/p/${profile.id}`;
  if (kind === 'profile') return { targetLabel: profile.displayName, targetPath: path };
  if (!resolvePrivacy(profile).publicFields.tournamentExperience) throw notFound();
  const game = await PlayerGame.findOne({ profile: profile._id, game: input.gameId });
  const entry = game?.experience.find(value => achievementKey(value) === input.claim);
  if (!entry) throw notFound();
  const targetLabel = [entry.name, entry.edition, entry.placement].filter(Boolean).join(' · ').slice(0, 320);
  return { targetLabel, targetPath: `${path}#game-${game.game}`, claimKey: `${game.game}:${input.claim}` };
}

function reviewDto(report) {
  const { id, kind, targetLabel, targetPath, reason, status, createdAt, reviewedAt, reviewNote } = report;
  return { id, kind, targetLabel, targetPath, reason, status, createdAt, reviewedAt, reviewNote };
}

export function moderationRoutes(canReview) {
  const router = Router();
  router.use(requireUser);
  router.get('/mine', async (req, res) => {
    const { before } = parse(z.strictObject({ before: id.optional() }), req.query);
    const filter = { reporter: req.user._id, ...(before && { _id: { $lt: before } }) };
    const limit = 20;
    const records = await ModerationReport.find(filter).select('targetLabel status createdAt').sort({ _id: -1 }).limit(limit + 1);
    const reports = records.slice(0, limit);
    res.json({
      reports: reports.map(({ id, targetLabel, status, createdAt }) => ({ id, targetLabel, status, createdAt })),
      next: records.length > limit ? reports.at(-1).id : null,
    });
  });
  router.post('/', async (req, res) => {
    const input = parse(reportInput, req.body);
    const target = await targetFor(input);
    try {
      await ModerationReport.create({
        ...target, reporter: req.user._id, kind: input.kind, subject: input.subject, reason: input.reason,
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      throw new HttpError(409, 'You already reported this item and it is awaiting review.');
    }
    res.status(201).json({ status: 'pending' });
  });

  router.use('/review', (req, res, next) => {
    if (!canReview(req.user)) throw new HttpError(403, 'Only moderation administrators can view reports.');
    next();
  });
  router.get('/review', async (req, res) => {
    const { status, before } = parse(z.strictObject({
      status: z.enum(['pending', ...reportOutcomes]).default('pending'), before: id.optional(),
    }), req.query);
    const filter = before ? { status, _id: { $lt: before } } : { status };
    const limit = 20;
    const records = await ModerationReport.find(filter).sort({ _id: -1 }).limit(limit + 1);
    const reports = records.slice(0, limit);
    res.json({ reports: reports.map(reviewDto), next: records.length > limit ? reports.at(-1).id : null });
  });
  router.patch('/review/:id', async (req, res) => {
    const reportId = parse(id, req.params.id);
    const { status, reviewNote } = parse(z.strictObject({ status: z.enum(reportOutcomes), reviewNote: reason }), req.body);
    const report = await ModerationReport.findOneAndUpdate(
      { _id: reportId, status: 'pending' },
      { $set: { status, reviewNote, reviewer: req.user._id, reviewedAt: new Date() } },
      { returnDocument: 'after', runValidators: true },
    );
    if (report) return res.json({ report: reviewDto(report) });
    if (await ModerationReport.exists({ _id: reportId })) throw new HttpError(409, 'This report has already been reviewed.');
    throw new HttpError(404, 'Report not found.');
  });
  return router;
}
