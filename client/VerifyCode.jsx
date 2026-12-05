import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Brand, Field, Notice } from './components.jsx';
import { t } from './i18n.js';
import { useToast } from './Toasts.jsx';

export default function VerifyCode({ mode, onAuthenticated }) {
  const [pending, setPending] = useState(() => history.state?.pending || null), [code, setCode] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const [now, setNow] = useState(Date.now);
  const notify = useToast();
  useEffect(() => {
    let active = true;
    api(`/auth/pending-code?purpose=${mode}`).then(({ pending }) => {
      if (!active) return;
      setPending(pending);
      if (!pending) setError(new Error('Verification expired. Please start again.'));
    }).catch(error => { if (active) setError(error); });
    return () => { active = false; };
  }, [mode]);
  const remaining = Math.max(0, Math.ceil(((pending?.resendAt || 0) - now) / 1000));
  useEffect(() => {
    if (!remaining) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [remaining, now]);
  async function verify(event) {
    event.preventDefault(); setError(null); setBusy(true);
    try {
      const result = await api('/auth/verify-code', { method: 'POST', body: { email: pending.email, purpose: mode, code } });
      onAuthenticated(result.user);
    } catch (error) { setError(error); }
    finally { setBusy(false); }
  }
  async function resend() {
    setError(null); setBusy(true);
    try {
      const { resendAt } = await api('/auth/resend-code', { method: 'POST', body: { purpose: mode }, timeout: 45000 });
      setPending({ ...pending, resendAt }); setNow(Date.now()); setCode('');
      notify('New code sent.');
    } catch (error) { setError(error); }
    finally { setBusy(false); }
  }
  return <section className="otp-page"><Brand /><div className="otp-panel">
    <h1>{t('Check your email')}</h1>
    <Notice error={error} />
    {!pending && !error && <p role="status">{t('Loading verification…')}</p>}
    {pending && <>
      <p>{t('Enter the six-digit code sent to')} <bdi>{pending.email}</bdi>.</p>
      <form onSubmit={verify}>
        <Field autoFocus label={t('Verification code')} autoComplete="one-time-code" inputMode="numeric" dir="ltr" pattern="[0-9]{6}" maxLength={6} required value={code}
          onChange={event => setCode(event.target.value.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15)))} />
        <button className="button primary full" disabled={busy || code.length !== 6}>{t('Verify code')}</button>
      </form>
      <button className="text-button" disabled={busy || remaining > 0} onClick={resend}>{t('Resend code')}{remaining > 0 && ` (${remaining})`}</button>
    </>}
    <a className="text-button" href={'/login' + location.search}>{t('Back to log in')}</a>
  </div></section>;
}
