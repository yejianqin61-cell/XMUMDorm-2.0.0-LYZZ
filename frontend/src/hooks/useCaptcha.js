import { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getCaptchaSiteKey } from '@shared/api/auth';

/** 人机验证的状态。`ready` 为 false 时不能发码；每次发码后要 `reset`，一个 token 只能用一次。 */
export function useCaptcha() {
  const { data: siteKey } = useQuery({ queryKey: ['captcha'], queryFn: getCaptchaSiteKey, staleTime: 5 * 60 * 1000, retry: 1 });
  const [token, setToken] = useState('');
  const [round, setRound] = useState(0);
  const reset = useCallback(() => {
    setToken('');
    setRound((n) => n + 1);
  }, []);
  return { siteKey: siteKey || null, token, setToken, round, reset, ready: !siteKey || Boolean(token) };
}
