import { useState } from 'react';
import { Accounts, Result } from './Connections.jsx';
import { Field } from './components.jsx';
import { t } from './i18n.js';
import { navigate } from './navigation.js';
import useResource from './useResource.js';

const tabs = { all: 'All', player: 'Players', organization: 'Organizations', team: 'Teams', opening: 'Openings' };
function searchUrl(q, kind) {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (kind !== 'all') params.set('kind', kind);
  return params.size ? '/search?' + params : '/search';
}

function OpeningResults({ query }) {
  const result = useResource('/openings?' + new URLSearchParams({ q: query }));
  return <Result resource={result}>{({ openings }) => openings.length
    ? <ul className="recruitment-list">{openings.map(item => <li key={item.id} className="card">
        <a href={'/openings/' + item.id}><strong dir="auto">{item.role}</strong></a>
        <p className="muted small" dir="auto">{[item.teamName, item.organizationName, item.gameName].filter(Boolean).join(' · ')}</p>
      </li>)}</ul>
    : <p className="muted">{t('No matching openings.')}</p>}</Result>;
}

export default function SearchPage({ user }) {
  const params = new URLSearchParams(location.search);
  const query = (params.get('q') || '').trim().slice(0, 100);
  const kind = Object.hasOwn(tabs, params.get('kind')) ? params.get('kind') : 'all';
  const [draft, setDraft] = useState(query);
  const accountParams = new URLSearchParams({ q: query });
  if (kind !== 'all') accountParams.set('kind', kind);
  return <>
    <h1>{t('Search')}</h1>
    <form role="search" className="card form-card" onSubmit={event => { event.preventDefault(); navigate(searchUrl(draft.trim(), kind)); }}>
      <Field label={t('Search players, organizations, teams and openings')} type="search" maxLength={100} value={draft} onChange={event => setDraft(event.target.value)} />
      <button className="button primary">{t('Search')}</button>
    </form>
    <nav className="game-shortcuts" aria-label={t('Search in')}>{Object.entries(tabs).map(([key, label]) =>
      <a key={key} href={searchUrl(draft.trim(), key)} aria-current={kind === key ? 'page' : undefined}>{t(label)}</a>)}</nav>
    {query && kind !== 'opening' && <section><h2>{t(kind === 'all' ? 'Account results' : tabs[kind])}</h2>
      <Accounts path={'/discovery/accounts?' + accountParams} user={user} empty={<p className="muted">{t('No matching accounts')}</p>} />
    </section>}
    {query && (kind === 'all' || kind === 'opening') && <section><h2>{t('Openings')}</h2><OpeningResults query={query} /></section>}
  </>;
}
