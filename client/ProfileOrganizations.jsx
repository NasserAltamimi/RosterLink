import { isolate, t } from './i18n.js';
import { useState } from 'react';
import { api } from './api.js';
import { Notice } from './components.jsx';
import useResource from './useResource.js';
import { useToast } from './Toasts.jsx';
import IdentityMark from './IdentityMark.jsx';

export default function ProfileOrganizations({ profileId }) {
  const path = `/profiles/${profileId}/affiliations`;
  const result = useResource(path);
  const [busy, setBusy] = useState(null), [error, setError] = useState(null);
  const [changes, setChanges] = useState({});
  const notify = useToast();
  async function publish(item, published) {
    setBusy(item.key); setError(null);
    setChanges(previous => ({ ...previous, [item.key]: published }));
    try {
      await api(path, { method: 'PATCH', body: { key: item.key, published } });
      notify(published ? 'Affiliation visible on your public profile.' : 'Affiliation hidden from your public profile.');
    } catch (error) {
      setChanges(previous => ({ ...previous, [item.key]: !published }));
      setError(error);
    }
    finally { setBusy(null); }
  }
  if (!result.error && !result.data?.affiliations?.length) return null;
  return <section className="card form-card profile-organizations">
    <h2>{t("Organizations")}</h2>
    <Notice error={error || result.error} />
    {result.error ? <button className="button secondary" onClick={result.reload}>{t("Try again")}</button> : <ul className="affiliation-list">{result.data.affiliations.map(item => {
          const href = item.role === 'Player' ? `/teams/${item.teamId}` : `/manage/organizations/${item.organizationId}${item.teamId ? '/teams/' + item.teamId : ''}`;
          return <li key={item.key}>
            <div className="affiliation-identity"><IdentityMark className="org-mark" name={item.organization} src={item.logoUrl} />
              <div><a className="affiliation-name" href={href} dir="auto">{item.team || item.organization}</a>
                <p className="muted small" dir="auto"><span className="badge">{t(item.role)}</span>{item.team && <> · <bdi>{item.organization}</bdi></>}</p></div></div>
            <label className="affiliation-toggle"><input type="checkbox" checked={changes[item.key] ?? item.published} disabled={Boolean(busy)} onChange={event => publish(item, event.target.checked)} /><span>{t("Show on public profile")}<span className="sr-only"> {t("for {name}", { name: isolate(item.team || item.organization) })}</span></span></label>
          </li>;
        })}</ul>}
  </section>;
}
