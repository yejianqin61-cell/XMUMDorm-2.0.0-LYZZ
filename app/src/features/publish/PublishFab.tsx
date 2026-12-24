/** 全 App 唯一的发布入口（宪法 4.9）：广场右下角。 */
import * as React from 'react';
import { usePathname, useRouter } from 'expo-router';
import Plus from 'lucide-react-native/icons/plus';

import { Fab } from '@/components/ui/Fab';
import { useTabBar } from '@/features/navigation/tabBarState';
import { PUBLISH_CENTER_ROUTE } from '@/features/navigation/tabConfig';
import {
  INITIAL_PUBLISH_CENTER_STATE,
  closePublishCenter,
  requestOpenPublishCenter,
} from '@/features/navigation/publishCenterGate';
import { useI18n } from '@/i18n';

export function PublishFab(): React.ReactElement {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const gateRef = React.useRef(INITIAL_PUBLISH_CENTER_STATE);
  const { minimized, bottom, clearance } = useTabBar();
  // 底栏展开时停在胶囊上方，缩小后落到同一行
  const offset = clearance === 0 ? undefined : minimized ? bottom + 3 : clearance + 10;

  // 重复点击不叠加（4.4.4）
  const open = () => {
    const { next, shouldOpen } = requestOpenPublishCenter(gateRef.current, { tab: pathname });
    gateRef.current = next;
    if (shouldOpen) router.push(PUBLISH_CENTER_ROUTE);
  };

  React.useEffect(() => {
    if (pathname !== PUBLISH_CENTER_ROUTE && gateRef.current.open) {
      gateRef.current = closePublishCenter(gateRef.current).next;
    }
  }, [pathname]);

  return <Fab testID="publish-fab" Icon={Plus} accessibilityLabel={t('tab.publish')} onPress={open} bottom={offset} />;
}
