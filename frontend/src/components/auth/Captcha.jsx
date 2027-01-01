import { useEffect, useRef, useState } from 'react';

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading = null;

function loadTurnstile() {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => resolve(window.turnstile);
    script.onerror = () => {
      loading = null; // 下次进页面再试
      script.remove();
      reject(new Error('turnstile'));
    };
    document.head.append(script);
  });
  return loading;
}

/** Cloudflare 验证框；没启用时不显示。`captcha` 来自 `useCaptcha()` */
export default function Captcha({ captcha, isZh }) {
  const { siteKey, setToken, round } = captcha;
  const box = useRef(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!siteKey) return undefined;
    let widget;
    let gone = false;
    loadTurnstile().then((turnstile) => {
      if (gone || !box.current) return;
      setFailed(false);
      widget = turnstile.render(box.current, {
        sitekey: siteKey,
        size: 'flexible',
        theme: 'light',
        language: isZh ? 'zh-cn' : 'en',
        callback: (value) => { setFailed(false); setToken(value); },
        'expired-callback': () => setToken(''),
        'error-callback': () => { setToken(''); setFailed(true); },
      });
    }).catch(() => { if (!gone) setFailed(true); });
    return () => {
      gone = true;
      if (widget !== undefined) window.turnstile?.remove(widget);
    };
  }, [siteKey, round, isZh, setToken]);

  if (!siteKey) return null;
  return (
    <div className="pt-1">
      <div ref={box} data-testid="captcha" />
      {failed ? (
        <p role="alert" className="pl-0.5 text-xs font-medium text-red-700">
          {isZh ? '人机验证没加载出来，请刷新页面再试' : 'The security check did not load. Refresh and try again.'}
        </p>
      ) : null}
    </div>
  );
}
