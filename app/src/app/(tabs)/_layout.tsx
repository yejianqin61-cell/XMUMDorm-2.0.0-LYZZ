/**
 * 底栏布局（四格）—— 一级导航的挂载点。
 *
 * 这里只做两件事：取词、渲染原生底栏。
 * ⛔ 不在这里画任何 Tab 视觉（宪法 4.3：底栏交原生容器）。
 */

import * as React from 'react';
import { Platform } from 'react-native';

import { useI18n } from '@/i18n';
import { NativeTabBar } from '@/features/navigation/nativeTabs';
import { useUnread } from '@/features/mailbox/useUnread';
import { TAB_DEFINITIONS, TAB_BAR_HEIGHT, type TabKey } from '@/features/navigation/tabConfig';

/** 底栏高度常量导出给各屏（S5：内容底部留白用它，**不叠加** insets.bottom） */
/** Android 原生底栏不盖内容，再留高度会多出一条空白；iOS 底栏盖在内容上，要让出 */
export const TAB_BAR_CLEARANCE = Platform.OS === 'android' ? 0 : TAB_BAR_HEIGHT;

export default function TabsLayout(): React.ReactElement {
  const { t } = useI18n();
  const { total } = useUnread();

  const labels = React.useMemo(() => {
    const out = {} as Record<TabKey, string>;
    for (const tab of TAB_DEFINITIONS) {
      out[tab.key] = t(tab.a11yLabelKey);
    }
    return out;
  }, [t]);

  return <NativeTabBar labels={labels} unreadCount={total ?? 0} />;
}
