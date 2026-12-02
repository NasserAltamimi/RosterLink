import { useId, useRef, useState } from 'react';
import { api } from './api.js';
import { Field, Loading, Notice, Submit } from './components.jsx';
import { t } from './i18n.js';
import useResource from './useResource.js';

const endpoint = '/identity-claims';
const statuses = {
  pending: 'Awaiting review', more_information: 'More information requested',
  approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn',
};

function RecordLink({ url }) {
  return <a href={url} target="_blank" rel="noreferrer">{t('Source: Liquipedia')}</a>;
}

export function LiquipediaIdentity({ record }) {
  return <section className="card form-card">
    <h2>{t('Linked Liquipedia record')}</h2>
    {record.name && <p dir="auto">{record.name}</p>}
    {Boolean(record.achievements?.length) && <ul>
      {record.achievements.map(item => <li key={item.url + item.placement}>
        <a href={item.url} target="_blank" rel="noreferrer" dir="auto">{item.title}</a>
        {' · '}<bdi>{item.placement}</bdi>{item.date && <> · <time>{item.date}</time></>}
      </li>)}
    </ul>}
    <p><RecordLink url={record.sourceUrl || record.url} /></p>
    <p className="muted small">{t('Source retrieved')} <time dateTime={record.fetchedAt}>{record.fetchedAt.slice(0, 10)}</time></p>
  </section>;
}

function ClaimForm({ claim, onSave }) {
  const organizations = useResource(endpoint + '/organizations');
  const [url, setUrl] = useState(claim?.sourceUrl || '');
  const [evidence, setEvidence] = useState(claim?.evidence || '');
  const [organization, setOrganization] = useState(claim?.organization || '');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  async function act(action) {
    setBusy(action);
    setError(null);
    try {
      if (action === 'preview') {
        setPreview(await api(endpoint + '/record?' + new URLSearchParams({ url })));
      } else {
        const { claim: saved } = await api(endpoint + '/mine', {
          method: 'PUT', body: { url, evidence, organization, updatedAt: claim?.updatedAt },
        });
        onSave(saved);
      }
    } catch (error) {
      setError(error);
    } finally {
      setBusy(null);
    }
  }

  return <form onSubmit={event => { event.preventDefault(); act('submit'); }}>
    <Notice error={error || organizations.error} />
    <Field type="url" required label={t('Liquipedia player page URL')} maxLength={500}
      value={url} onChange={event => { setUrl(event.target.value); setPreview(null); }} />
    <button className="button secondary" type="button" disabled={!url.trim() || Boolean(busy)} onClick={() => act('preview')}>{t('Preview player record')}</button>
    {preview && <><LiquipediaIdentity record={preview.record} />
      {preview.stale && <p>{t('Showing a previously retrieved record.')}</p>}
      {!preview.record.achievementsAvailable && <p>{t('Achievement data is temporarily unavailable.')}</p>}
    </>}
    <Field as="select" required label={t('Reviewing organization')} value={organization} onChange={event => setOrganization(event.target.value)}>
      <option value="">{t('Choose organization')}</option>
      {organizations.data?.organizations.map(org => <option key={org.id} value={org.id}>{org.name}</option>)}
    </Field>
    <Field as="textarea" required label={t('Evidence for the reviewer')} value={evidence} minLength={10} maxLength={1500}
      onChange={event => setEvidence(event.target.value)} />
    <Submit busy={Boolean(busy)} disabled={Boolean(busy) || !organizations.data?.organizations.length}>{t('Submit identity claim')}</Submit>
  </form>;
}

function ClaimStatus({ claim, onSave }) {
  const withdrawDialog = useRef(null);
  const withdrawTitle = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [showPlayer, setShowPlayer] = useState(claim.showPlayer);
  const [showAchievements, setShowAchievements] = useState(claim.showAchievements);
  async function change(path, method, values = {}) {
    setBusy(true);
    setError(null);
    try {
      const { claim: saved } = await api(endpoint + '/mine/' + path, { method, body: { updatedAt: claim.updatedAt, ...values } });
      onSave(saved);
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  }

  return <>
    <p>{t('Claim status')} · <strong>{t(statuses[claim.status])}</strong></p>
    <p><RecordLink url={claim.sourceUrl} /></p>
    {claim.note && <p dir="auto">{claim.note}</p>}
    <Notice error={error} />
    {claim.status === 'approved' && <form onSubmit={event => {
      event.preventDefault();
      change('visibility', 'PATCH', { showPlayer, showAchievements });
    }}>
      <label><input type="checkbox" checked={showPlayer} onChange={event => setShowPlayer(event.target.checked)} /> {t('Show player name publicly')}</label>
      <br />
      <label><input type="checkbox" checked={showAchievements} disabled={!claim.record?.achievementsAvailable}
        onChange={event => setShowAchievements(event.target.checked)} /> {t('Show imported achievements publicly')}</label>
      <div><Submit busy={busy}>{t('Save visibility')}</Submit></div>
    </form>}
    {['pending', 'approved', 'more_information'].includes(claim.status) && <>
      <button className="button secondary" type="button" disabled={busy} aria-haspopup="dialog"
        onClick={() => withdrawDialog.current.showModal()}>{t('Withdraw identity claim')}</button>
      <dialog className="card report-dialog" ref={withdrawDialog} aria-labelledby={withdrawTitle}
        onCancel={event => { if (busy) event.preventDefault(); }}>
        <h2 id={withdrawTitle}>{t('Confirm claim withdrawal')}</h2>
        <p>{t('Withdrawing clears your public visibility choices and removes any published provider link.')}</p>
        <Notice error={error} />
        <div className="heading-actions">
          <button className="button secondary" disabled={busy} type="button" onClick={() => withdrawDialog.current.close()}>{t('Cancel')}</button>
          <button className="button primary" disabled={busy} type="button" onClick={() => change('withdraw', 'POST')}>{t('Confirm withdrawal')}</button>
        </div>
      </dialog>
    </>}
  </>;
}

export function PlayerIdentity() {
  const resource = useResource(endpoint + '/mine');
  const [updated, setUpdated] = useState(null);
  const claim = updated || resource.data?.claim;
  return <section className="card form-card">
    <h2>{t('Liquipedia identity verification')}</h2>
    {resource.loading && <Loading />}
    <Notice error={resource.error} />
    {resource.error && <button className="button secondary" onClick={resource.reload}>{t('Try again')}</button>}
    {claim && <ClaimStatus key={claim.updatedAt} claim={claim} onSave={setUpdated} />}
    {!resource.loading && !resource.error && (!claim || ['more_information', 'rejected', 'withdrawn'].includes(claim.status)) &&
      <ClaimForm key={claim?.updatedAt || 'new'} claim={claim} onSave={setUpdated} />}
  </section>;
}

function ReviewCard({ claim, organizationId, reload }) {
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('more_information');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function review(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`${endpoint}/organizations/${organizationId}/${claim.id}`, {
        method: 'PATCH', body: { note, status, updatedAt: claim.updatedAt },
      });
      reload();
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  }
  return <article className="card form-card">
    <h2 dir="auto">{claim.playerName}</h2>
    <p>{t(statuses[claim.status])} · <RecordLink url={claim.sourceUrl} /></p>
    <p className="muted preserve-lines" dir="auto">{claim.evidence}</p>
    {claim.status === 'pending' ? <form onSubmit={review}>
      <Notice error={error} />
      <Field as="select" label={t('Review outcome')} value={status} onChange={event => setStatus(event.target.value)}>
        {['more_information', 'approved', 'rejected'].map(value => <option key={value} value={value}>{t(statuses[value])}</option>)}
      </Field>
      <Field as="textarea" required label={t('Review note')} minLength={3} maxLength={500} value={note} onChange={event => setNote(event.target.value)} />
      <Submit busy={busy}>{t('Save review')}</Submit>
    </form> : <p dir="auto">{claim.note}</p>}
  </article>;
}

export function OrganizationIdentityReview({ organizationId }) {
  const [status, setStatus] = useState('pending');
  const [before, setBefore] = useState('');
  const [draftName, setDraftName] = useState('');
  const [name, setName] = useState('');
  const query = new URLSearchParams({ status, ...(before && { before }), ...(name && { name }) });
  const result = useResource(`${endpoint}/organizations/${organizationId}?${query}`);
  return <section>
    <h1>{t('Identity verification queue')}</h1>
    <form onSubmit={event => { event.preventDefault(); setBefore(''); setName(draftName.trim()); }}>
      <Field type="search" maxLength={50} label={t('Find claims by player name')} value={draftName} onChange={event => setDraftName(event.target.value)} />
      <button className="button secondary" type="submit">{t('Search claims')}</button>
      {name && <button className="button secondary" type="button"
        onClick={() => { setDraftName(''); setName(''); setBefore(''); }}>{t('Clear claim search')}</button>}
    </form>
    <Notice error={result.error} />
    {result.error && <button className="button secondary" onClick={result.reload}>{t('Try again')}</button>}
    {result.loading && <Loading />}
    {result.data && <>
      <p dir="auto">{result.data.organization}</p>
      <Field as="select" label={t('Claim status')} value={status} onChange={event => { setStatus(event.target.value); setBefore(''); }}>
        {['pending', 'more_information', 'approved', 'rejected'].map(value => <option key={value} value={value}>{t(statuses[value])}</option>)}
      </Field>
      {result.data.claims.length === 0 && <p>{t('No identity claims in this view.')}</p>}
      {result.data.claims.map(claim => <ReviewCard key={claim.id + claim.updatedAt} claim={claim} organizationId={organizationId} reload={result.reload} />)}
      {before && <button type="button" className="button secondary" onClick={() => setBefore('')}>{t('Newest claims')}</button>}
      {result.data.next && <button type="button" className="button secondary" onClick={() => setBefore(result.data.next)}>{t('Older claims')}</button>}
    </>}
  </section>;
}
