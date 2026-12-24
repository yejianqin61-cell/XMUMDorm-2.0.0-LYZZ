import * as React from 'react';
import { usePathname, useRouter } from 'expo-router';

import { useSession } from '@/features/auth/session';
import { claimFirstLaunch } from './firstLaunch';

/** 只在首次启动、游客、停在首页时推出引导（深链进来的不打断；已登录的老用户不再教一遍） */
export function OnboardingHost(): null {
  const { status } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const checked = React.useRef(false);

  React.useEffect(() => {
    if (status === 'restoring' || checked.current) return;
    checked.current = true;
    if (status !== 'signedOut' || pathname !== '/') return;
    void claimFirstLaunch().then((first) => {
      if (first) router.push('/onboarding' as never);
    });
  }, [status, pathname, router]);

  return null;
}
