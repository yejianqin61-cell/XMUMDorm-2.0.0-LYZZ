/** 底栏布局 iOS 版：系统原生 Tab 栏（iOS 26 起是液态玻璃，往下滚由系统缩小）。安卓见 `TabsLayout.tsx`。 */
import * as React from 'react';
import { NativeTabs, type NativeTabsTriggerIconProps } from 'expo-router/native-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/design-system/theme';
import { useUnread } from '@/features/mailbox/useUnread';
import { TabBarInset, TabBarScope } from '@/features/navigation/tabBarState.ios';
import { TAB_DEFINITIONS, type TabKey } from '@/features/navigation/tabConfig';
import { useI18n } from '@/i18n';
import { tapFeedback } from '@/shared/haptics';

const SYMBOL: Record<TabKey, Extract<NativeTabsTriggerIconProps, { sf?: unknown }>['sf']> = {
  square: { default: 'square.grid.2x2', selected: 'square.grid.2x2.fill' },
  tools: { default: 'wrench.and.screwdriver', selected: 'wrench.and.screwdriver.fill' },
  mailbox: { default: 'envelope', selected: 'envelope.fill' },
  me: { default: 'person', selected: 'person.fill' },
};

export default function TabsLayout(): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const { total } = useUnread();
  const { bottom } = useSafeAreaInsets();
  const unread = total ?? 0;
  return (
    <TabBarScope.Provider value>
      <TabBarInset.Provider value={bottom}>
        <NativeTabs minimizeBehavior="onScrollDown" tintColor={theme.color['text-primary'].value}
          badgeBackgroundColor={theme.color['state-danger'].value}
          screenListeners={{ tabPress: () => tapFeedback('select') }}>
          {TAB_DEFINITIONS.map((tab) => (
            // 留白统一由 Screen / ListScreen 计算，不让系统再叠一次
            <NativeTabs.Trigger key={tab.key} name={tab.route} disableAutomaticContentInsets>
              <NativeTabs.Trigger.Icon sf={SYMBOL[tab.key]} />
              <NativeTabs.Trigger.Label hidden>{t(tab.a11yLabelKey)}</NativeTabs.Trigger.Label>
              {tab.key === 'mailbox' && unread > 0
                ? <NativeTabs.Trigger.Badge>{unread > 99 ? '99+' : String(unread)}</NativeTabs.Trigger.Badge> : null}
            </NativeTabs.Trigger>
          ))}
        </NativeTabs>
      </TabBarInset.Provider>
    </TabBarScope.Provider>
  );
}
