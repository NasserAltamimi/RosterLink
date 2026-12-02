import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { requireUser } from '../auth/routes.js';
import { Organization } from '../recruitment/models.js';
import { PlayerProfile } from './model.js';
import { HttpError, parse } from '../../lib/errors.js';
import { parsePlayerRecordUrl } from '../games/liquipedia-player.js';

const states = ['pending', 'more_information', 'approved', 'rejected', 'withdrawn'];
const reviewOptions = ['more_information', 'approved', 'rejected'];
const objectId = mongoose.Schema.Types.ObjectId;
const schema = new mongoose.Schema({
  owner: { type: objectId, required: true, immutable: true, unique: true },
  organization: { type: objectId, required: true },
  playerName: { type: String, required: true, maxlength: 50 },
  sourceUrl: { type: String, required: true },
  recordKey: { type: String, required: true },
  evidence: { type: String, required: true, maxlength: 1500 },
  record: { name: String, url: String, fetchedAt: String, achievementsAvailable: Boolean,
    achievements: [{ _id: false, title: String, placement: String, date: String, url: String }] },
  status: { type: String, enum: states, default: 'pending', required: true },
  note: String,
  reviewer: objectId,
  reviewedAt: Date,
  showPlayer: { type: Boolean, default: false },
  showAchievements: { type: Boolean, default: false },
}, { timestamps: true, strict: 'throw' });
schema.index({ organization: 1, status: 1, updatedAt: -1 });
schema.index({ recordKey: 1 }, { unique: true, partialFilterExpression: { status: 'approved' } });
export const IdentityClaim = mongoose.model('IdentityClaim', schema);

const id = z.string().regex(/^[a-f\d]{24}$/i);
const stamp = z.string().datetime();
const unavailable = () => new HttpError(503, 'Liquipedia is temporarily unavailable. Try again shortly.');
const stale = () => new HttpError(409, 'This claim has changed. Refresh and try again.');
const dto = ({ id, organization, playerName, sourceUrl, evidence, status, note, record, showPlayer, showAchievements, updatedAt }) => ({
  id, organization: String(organization), playerName, sourceUrl, evidence, status, note, record, showPlayer, showAchievements, updatedAt,
});

export function publicIdentity(claim) {
  if (claim?.status !== 'approved' || (!claim.showPlayer && !claim.showAchievements)) return null;
  const { record } = claim;
  return {
    provider: 'Liquipedia', sourceUrl: record.url, fetchedAt: record.fetchedAt,
    ...(claim.showPlayer && { name: record.name }),
    ...(claim.showAchievements && { achievements: record.achievements }),
  };
}

async function reviewerOrganization(id, user) {
  const org = await Organization.findOne({ _id: id, managers: user });
  if (!org) throw new HttpError(403, 'You do not manage this organization.');
  return org;
}

export function identityRoutes(lookup) {
  const router = Router();
  router.use(requireUser);
  router.get('/record', async (req, res) => {
    const { url } = parse(z.strictObject({ url: z.string().trim().max(500) }), req.query);
    const source = parsePlayerRecordUrl(url);
    if (!source) throw new HttpError(400, 'Enter a Liquipedia player page URL.');
    const result = await lookup(source);
    if (result.status === 'unavailable') throw unavailable();
    if (result.status !== 'ok') throw new HttpError(404, 'Liquipedia player record not found.');
    res.json(result);
  });
  router.get('/mine', async (req, res) => {
    const claim = await IdentityClaim.findOne({ owner: req.user._id });
    res.json({ claim: claim ? dto(claim) : null });
  });
  router.put('/mine', async (req, res) => {
    const input = parse(z.strictObject({
      url: z.string().trim().max(500), evidence: z.string().trim().min(10).max(1500),
      organization: id, updatedAt: stamp.optional(),
    }), req.body);
    const source = parsePlayerRecordUrl(input.url);
    if (!source) throw new HttpError(400, 'Enter a Liquipedia player page URL.');
    const [profile, org] = await Promise.all([
      PlayerProfile.findOne({ owner: req.user._id }), Organization.findById(input.organization),
    ]);
    if (!profile) throw new HttpError(403, 'Create a player profile before submitting a claim.');
    if (!org || !org.managers.some(manager => String(manager) !== req.user.id)) {
      throw new HttpError(400, 'Select an organization with an independent reviewer.');
    }
    const result = await lookup(source);
    if (result.status === 'unavailable' || result.stale) throw unavailable();
    if (result.status !== 'ok') throw new HttpError(404, 'Liquipedia player record not found.');
    const values = {
      organization: org._id, playerName: profile.displayName, sourceUrl: result.record.url,
      recordKey: `${source.wiki}/${source.page.toLowerCase()}`,
      evidence: input.evidence, record: result.record, status: 'pending', showPlayer: false, showAchievements: false,
    };
    let claim;
    if (input.updatedAt) {
      claim = await IdentityClaim.findOneAndUpdate(
        { owner: req.user._id, status: { $in: ['more_information', 'rejected', 'withdrawn'] }, updatedAt: new Date(input.updatedAt) },
        { $set: values, $unset: { note: 1, reviewer: 1, reviewedAt: 1 } }, { returnDocument: 'after', runValidators: true });
    } else {
      try {
        claim = await IdentityClaim.create({ owner: req.user._id, ...values });
      } catch (error) {
        if (error.code !== 11000) throw error;
      }
    }
    if (!claim) throw stale();
    res.json({ claim: dto(claim) });
  });
  router.patch('/mine/visibility', async (req, res) => {
    const { updatedAt, ...fields } = parse(z.strictObject({
      updatedAt: stamp, showPlayer: z.boolean(), showAchievements: z.boolean(),
    }), req.body);
    const result = await IdentityClaim.findOneAndUpdate(
      { owner: req.user._id, status: 'approved', updatedAt: new Date(updatedAt) },
      { $set: fields }, { returnDocument: 'after' });
    if (!result) throw stale();
    res.json({ claim: dto(result) });
  });
  router.post('/mine/withdraw', async (req, res) => {
    const { updatedAt } = parse(z.strictObject({ updatedAt: stamp }), req.body);
    const result = await IdentityClaim.findOneAndUpdate(
      { owner: req.user._id, status: { $ne: 'withdrawn' }, updatedAt: new Date(updatedAt) },
      { $set: { status: 'withdrawn', showPlayer: false, showAchievements: false } }, { returnDocument: 'after' });
    if (!result) throw stale();
    res.json({ claim: dto(result) });
  });
  router.get('/organizations', async (req, res) => {
    const list = await Organization.find({ managers: { $elemMatch: { $ne: req.user._id } } }).select('name').sort('name').limit(100);
    res.json({ organizations: list.map(org => ({ id: org.id, name: org.name })) });
  });
  router.get('/organizations/:organization', async (req, res) => {
    const orgId = parse(id, req.params.organization);
    const org = await reviewerOrganization(orgId, req.user._id);
    const { status, before, name } = parse(z.strictObject({
      status: z.enum(['pending', ...reviewOptions]).default('pending'), before: id.optional(),
      name: z.string().trim().max(50).optional(),
    }), req.query);
    const filter = { organization: org._id, status, owner: { $ne: req.user._id }, ...(before && { _id: { $lt: before } }),
      ...(name && { playerName: { $regex: RegExp.escape(name), $options: 'i' } }) };
    const rows = await IdentityClaim.find(filter).sort({ _id: -1 }).limit(21);
    res.json({ organization: org.name, claims: rows.slice(0,20).map(dto), next: rows.length > 20 ? rows[19].id : null });
  });
  router.patch('/organizations/:organization/:claim', async (req, res) => {
    const orgId = parse(id, req.params.organization);
    const claimId = parse(id, req.params.claim);
    const org = await reviewerOrganization(orgId, req.user._id);
    const { status, note, updatedAt } = parse(z.strictObject({
      status: z.enum(reviewOptions), note: z.string().trim().min(3).max(500), updatedAt: stamp,
    }), req.body);
    try {
      const claim = await IdentityClaim.findOneAndUpdate(
        { _id: claimId, organization: org._id, owner: { $ne: req.user._id }, status: 'pending', updatedAt: new Date(updatedAt) },
        { $set: { status, note, reviewer: req.user._id, reviewedAt: new Date() } },
        { returnDocument: 'after', runValidators: true });
      if (!claim) throw stale();
      res.json({ claim: dto(claim) });
    } catch (error) {
      if (error.code === 11000) throw new HttpError(409, 'This Liquipedia record already has an approved claim.');
      throw error;
    }
  });
  return router;
}
