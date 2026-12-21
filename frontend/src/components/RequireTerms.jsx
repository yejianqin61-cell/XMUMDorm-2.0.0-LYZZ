import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContextState';
import { useLanguage } from '../context/LanguageContextState';
import { acceptCurrentTerms, getMyTermsStatus } from '@shared/api/users';
import { getApiErrorMessage } from '@shared/utils/apiError';
import TermsAcceptanceGate from './TermsAcceptanceGate';

/**
 * 发布页门禁：登录用户未接受当前服务条款时，先展示接受界面，接受后才渲染发布表单。
 * 未登录时直接放行，由页面自己处理登录跳转。后端的 requireCurrentTerms 才是真正的拦截点。
 */
export default function RequireTerms({ children }) {
  const { isLoggedIn } = useAuth();
  const { lang } = useLanguage();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isLoggedIn) return undefined;
    let active = true;
    getMyTermsStatus()
      .then((next) => { if (active) setStatus(next); })
      .catch((e) => { if (active) { setStatus(null); setError(getApiErrorMessage(e)); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [isLoggedIn, attempt]);

  const retry = useCallback(() => {
    setLoading(true);
    setError('');
    setAttempt((n) => n + 1);
  }, []);

  const accept = async () => {
    if (!status?.version) return;
    setAccepting(true);
    setError('');
    try {
      setStatus(await acceptCurrentTerms(status.version));
    } catch (e) {
      setError(getApiErrorMessage(e));
    } finally {
      setAccepting(false);
    }
  };

  if (!isLoggedIn || status?.accepted === true) return children;

  return (
    <TermsAcceptanceGate
      isEn={lang === 'en'}
      version={status?.version}
      loading={loading}
      accepting={accepting}
      error={error}
      onAccept={accept}
      onRetry={retry}
    />
  );
}
