/**
 * 底栏布局（四格）—— 一级导航的挂载点：取词、挂悬浮胶囊底栏。
 */

import * as React from 'react';
import { Tabs } from 'expo-router/js-tabs';

import { useI18n } from '@/i18n';
import { CapsuleTabBar } from '@/features/navigation/CapsuleTabBar';
import { TabBarScope } from '@/features/navigation/tabBarState';
import { useUnread } from '@/features/mailbox/useUnread';
import { TAB_DEFINITIONS, type TabKey } from '@/features/navigation/tabConfig';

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

  return (
    <TabBarScope.Provider value>
      <Tabs
        screenOptions={{ headerShown: false }}
        tabBar={({ state, navigateToTab, insets }) => (
          <CapsuleTabBar
            activeRoute={state.routes[state.index].name}
            onSelect={(route) => {
              const target = state.routes.find((item) => item.name === route);
              if (target) navigateToTab(target.key);
            }}
            labels={labels}
            unreadCount={total ?? 0}
            insetBottom={insets.bottom}
          />
        )}
      >
        {TAB_DEFINITIONS.map((tab) => <Tabs.Screen key={tab.key} name={tab.route} />)}
      </Tabs>
    </TabBarScope.Provider>
  );
}
