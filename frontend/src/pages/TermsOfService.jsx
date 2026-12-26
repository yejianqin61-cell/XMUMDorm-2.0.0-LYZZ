import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContextState';
import { LEGAL_TEXT } from '@shared/constants/legalText';

export default function TermsOfService() {
  const { lang } = useLanguage();
  const content = LEGAL_TEXT.terms[lang === 'en' ? 'en' : 'zh'];
  const back = lang === 'en' ? '← Back Home' : '← 返回首页';

  return (
    <div style={{
      fontFamily: 'var(--post-ios-font)',
      background: 'var(--post-ios-bg-grouped, #f2f2f7)',
      minHeight: '100dvh',
      padding: 'calc(env(safe-area-inset-top, 0px) + 24px) 20px calc(env(safe-area-inset-bottom, 0px) + 40px)',
      color: 'var(--post-ios-label, rgba(0,0,0,0.88))',
      lineHeight: 1.8,
      maxWidth: 720,
      margin: '0 auto',
    }}>
      <Link to="/" style={{ display: 'inline-block', marginBottom: 24, color: 'var(--accent)', textDecoration: 'none', fontSize: 15 }}>
        {back}
      </Link>

      <h1 style={{ fontSize: 28, fontWeight: 700, marginBottom: 8 }}>{content.title}</h1>
      <p style={{ color: 'var(--post-ios-secondary-label)', fontSize: 14, marginBottom: 32 }}>
        {content.updated}
      </p>

      {content.sections.map((section) => (
        <section key={section.title} style={{ marginBottom: 28 }}>
          <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>{section.title}</h2>
          {section.paragraphs?.map((paragraph) => (
            <p key={paragraph} style={{ marginBottom: 8 }}>{paragraph}</p>
          ))}
          {section.bullets?.length ? (
            <ul style={{ paddingLeft: 20, marginTop: 8 }}>
              {section.bullets.map((bullet) => (
                <li key={bullet}>{bullet}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}

      <hr style={{ border: 'none', borderTop: '1px solid var(--post-ios-separator)', margin: '32px 0' }} />

      <Link to="/" style={{ display: 'inline-block', color: 'var(--accent)', textDecoration: 'none', fontSize: 15, marginBottom: 40 }}>
        {back}
      </Link>
    </div>
  );
}
