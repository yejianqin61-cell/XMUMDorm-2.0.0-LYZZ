/**
 * 常驻的签到页（issue 183）：挂在根布局，路由离开时只移出屏幕，不卸载。
 * 导航仍由 `/system/checkin` 路由负责（它聚焦时显示本层，失焦时收起）。
 */
import * as React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Screen } from '@/components/ui/Screen';
import { useSession } from '@/features/auth/session';
import { useTheme } from '@/design-system/theme';
import { checkinKeepAlive, useCheckinKeepAlive } from './checkinKeepAlive';
import { SchoolSystemWebView } from './SchoolSystemWebView';
import { useSchoolSessions } from './schoolSession';
import { getSchoolSystem } from './schoolSystems';
import { SystemHeader } from './SystemHeader';

function CheckinPage(): React.ReactElement {
  const router = useRouter();
  const sessions = useSchoolSessions();
  const system = getSchoolSystem('checkin')!;
  return (
    <Screen testID="checkin-page" titleKey="screen.tools" bottomMode="own">
      <SystemHeader titleKey={system.titleKey} closeTestID="school-system-close"
        onClose={() => (router.canGoBack() ? router.back() : router.replace('/tools' as never))} />
      <SchoolSystemWebView testID="webview-checkin" system={system}
        onSessionProbe={(probe) => { void sessions.markProbe('checkin', probe); }} />
    </Screen>
  );
}

export function CheckinHost(): React.ReactElement | null {
  const { mounted, visible } = useCheckinKeepAlive();
  const { status } = useSession();
  const theme = useTheme();
  const previous = React.useRef(status);

  // App 账号退出：手机可能换人用，不把上一个人的签到页留着
  React.useEffect(() => {
    if (previous.current === 'signedIn' && status !== 'signedIn') checkinKeepAlive.reset();
    previous.current = status;
  }, [status]);

  if (!mounted) return null;
  return (
    <View
      testID="checkin-host"
      pointerEvents={visible ? 'auto' : 'none'}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
      style={[StyleSheet.absoluteFill, { backgroundColor: theme.color['bg-canvas'].value },
        visible ? null : { opacity: 0, left: '100%', right: '-100%' }]}
    >
      <CheckinPage />
    </View>
  );
}
