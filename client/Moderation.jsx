import { useId, useRef, useState } from 'react';
import { api } from './api.js';
import { Field, Loading, Notice, Submit } from './components.jsx';
import { t } from './i18n.js';
import { displayDate } from './presentation.js';
import useResource from './useResource.js';

const labels = {
  profile: 'Report profile', organization: 'Report organization', achievement: 'Report achievement',
  post: 'Report post', pending: 'Awaiting review', resolved: 'Resolved', dismissed: 'Dismissed',
};

export function ReportAction({ kind, subject, gameId, claim }) {
  const dialog = useRef(null);
  const titleId = useId();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [submitted, setSubmitted] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api('/reports', { method: 'POST', body: { kind, subject, gameId, claim, reason } });
      setSubmitted(true);
      setReason('');
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return <div className="report-action">
    <button className="button secondary compact" type="button" aria-haspopup="dialog"
      onClick={() => dialog.current.showModal()}>{t(labels[kind])}</button>
    <dialog className="card report-dialog" ref={dialog} aria-labelledby={titleId}>
      <div className="section-heading">
        <h2 id={titleId}>{t(labels[kind])}</h2>
        <button className="button secondary compact" type="button"
          onClick={() => dialog.current.close()}>{t('Close report')}</button>
      </div>
      {submitted ? <><Notice>{t('Report submitted for review.')}</Notice>
        <p><a href="/my-reports">{t('My reports')}</a></p></> : <form onSubmit={submit}>
        <Notice error={error} />
        <Field label={t('Reason for reporting')} as="textarea" required minLength={3} maxLength={500}
          value={reason} onChange={event => setReason(event.target.value)} error={error?.fields?.reason} dir="auto" />
        <Submit busy={busy}>{t('Submit report')}</Submit>
      </form>}
    </dialog>
  </div>;
}

export function MyReports() {
  const [cursor, setCursor] = useState('');
  const result = useResource('/reports/mine' + (cursor ? '?before=' + cursor : ''));
  return <section className="moderation-queue">
    <h1>{t('My reports')}</h1>
    <Notice error={result.error} />
    {result.error && <button className="button secondary" onClick={result.reload}>{t('Try again')}</button>}
    {result.loading && <Loading />}
    {result.data && <>
      {result.data.reports.length === 0 && <p>{t('You have not submitted any reports.')}</p>}
      {result.data.reports.map(report => <article className="card form-card" key={report.id}>
        <h2 dir="auto">{report.targetLabel}</h2>
        <p><span className="badge">{t(labels[report.status])}</span> <time dateTime={report.createdAt}>{displayDate(report.createdAt)}</time></p>
      </article>)}
      {cursor && <button className="button secondary" type="button" onClick={() => setCursor('')}>{t('Newest reports')}</button>}
      {result.data.next && <button className="button secondary" type="button" onClick={() => setCursor(result.data.next)}>{t('Older reports')}</button>}
    </>}
  </section>;
}

function ReviewCard({ report, onReview }) {
  const [status, setStatus] = useState('resolved');
  const [reviewNote, setReviewNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/reports/review/${report.id}`, { method: 'PATCH', body: { status, reviewNote } });
      onReview();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return <article className="card form-card">
    <div className="section-heading">
      <h2 dir="auto"><a href={report.targetPath}>{report.targetLabel}</a></h2>
      <span className="badge">{t(labels[report.status])}</span>
    </div>
    <p className="muted small">{t(labels[report.kind])} · <time dateTime={report.createdAt}>{displayDate(report.createdAt)}</time></p>
    <p className="preserve-lines" dir="auto">{report.reason}</p>
    {report.status === 'pending' ? <form onSubmit={submit}>
      <Notice error={error} />
      {error?.status === 409 && <button className="button secondary compact" type="button" onClick={onReview}>{t('Refresh reports')}</button>}
      <Field label={t('Review outcome')} as="select" value={status} onChange={event => setStatus(event.target.value)}>
        <option value="resolved">{t(labels.resolved)}</option><option value="dismissed">{t(labels.dismissed)}</option>
      </Field>
      <Field label={t('Review note')} as="textarea" required minLength={3} maxLength={500}
        value={reviewNote} onChange={event => setReviewNote(event.target.value)} error={error?.fields?.reviewNote} dir="auto" />
      <Submit busy={busy}>{t('Save review')}</Submit>
    </form> : <p className="preserve-lines" dir="auto">{report.reviewNote}</p>}
  </article>;
}

export default function Moderation() {
  const [status, setStatus] = useState('pending');
  const [cursor, setCursor] = useState('');
  const [saved, setSaved] = useState(false);
  const result = useResource(`/reports/review?status=${status}${cursor ? '&before=' + cursor : ''}`);

  function reviewed() {
    setSaved(true);
    result.reload();
  }

  return <section className="moderation-queue">
    <header className="page-heading"><h1>{t('Moderation reports')}</h1></header>
    {saved && <Notice>{t('Report queue refreshed.')}</Notice>}
    {result.error?.status !== 403 && <Field label={t('Report status')} as="select" value={status}
      onChange={event => { setCursor(''); setStatus(event.target.value); setSaved(false); }}>
      {['pending', 'resolved', 'dismissed'].map(value => <option value={value} key={value}>{t(labels[value])}</option>)}
    </Field>}
    {result.loading ? <Loading /> : result.error ? <>
      <Notice error={result.error} />
      {result.error.status !== 403 && <button className="button secondary" onClick={result.reload}>{t('Try again')}</button>}
    </> : <>
      {result.data.reports.length === 0 && <p className="card empty-state">{t('No reports in this view.')}</p>}
      <div className="recruitment-list">{result.data.reports.map(report => <ReviewCard key={report.id} report={report} onReview={reviewed} />)}</div>
      <div className="heading-actions">
        {cursor && <button type="button" className="button secondary" onClick={() => setCursor('')}>{t('Newest reports')}</button>}
        {result.data.next && <button type="button" className="button secondary" onClick={() => setCursor(result.data.next)}>{t('Older reports')}</button>}
      </div>
    </>}
  </section>;
}
