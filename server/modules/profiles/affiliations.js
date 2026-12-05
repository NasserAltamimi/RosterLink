import { Application, Organization, Team, organizationLogo } from '../recruitment/models.js';

export async function profileAffiliations(profile) {
  const [organizations, teams, acceptedTeams] = await Promise.all([
    Organization.find({ managers: profile.owner }).select('name logoImage updatedAt createdBy').sort('name'),
    Team.find({ managers: profile.owner }).select('name organization').populate('organization', 'name logoImage updatedAt').sort('name'),
    Application.distinct('team', { player: profile.owner, status: 'accepted' }),
  ]);
  const playerTeams = acceptedTeams.length ? await Team.find({ _id: { $in: acceptedTeams } }).select('name organization').populate('organization', 'name logoImage updatedAt').sort('name') : [];
  const shared = new Set(profile.sharedAffiliations);
  return [
    ...organizations.map(org => ({ key: `organization:${org.id}`, organizationId: org.id, organization: org.name, logoUrl: organizationLogo(org), role: org.createdBy?.equals(profile.owner) ? 'Owner' : 'Organization manager' })),
    ...teams.filter(team => team.organization).map(team => ({ key: `team:${team.id}`, organizationId: team.organization.id, organization: team.organization.name, logoUrl: organizationLogo(team.organization), teamId: team.id, team: team.name, role: 'Team manager' })),
    ...playerTeams.filter(team => team.organization).map(team => ({ key: `player:${team.id}`, organizationId: team.organization.id, organization: team.organization.name, logoUrl: organizationLogo(team.organization), teamId: team.id, team: team.name, role: 'Player' })),
  ].map(item => ({ ...item, published: shared.has(item.key) }));
}
