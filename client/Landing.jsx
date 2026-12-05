import { getLanguage, t } from './i18n.js';

export default function Landing() {
  return (
    <section className="landing-hero">
      <div className="landing-photo" aria-hidden="true" />
      <div className="landing-copy">
        <p className="eyebrow">{t("Esports recruitment")}</p>
        <h1>{getLanguage() === 'ar' ? <>انضم إلى<br />الفريق<span>.</span></> : <>Get on<br />the roster<span>.</span></>}</h1>
        <p className="landing-lede">{t("Build your player profile, find open roles, and connect with esports teams.")}</p>
      </div>
    </section>
  );
}
