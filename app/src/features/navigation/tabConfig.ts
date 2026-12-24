/**
 * 底栏配置 —— **四格的唯一定义处**（宪法 4.1 / 4.9，v1.6）
 *
 * 2026-12-24 所有者裁决（仿 X）：四个导航格、只有图标、选中变实心；
 * 发布不再占格，改为广场右下角的黄色悬浮钮（`features/publish/PublishFab.tsx`，全 App 唯一发布入口）。
 * ⛔ 不自绘 Tab 栏（4.3）：仍交原生容器，这里只给图标与词条。
 */

import type { MessageKey } from '@/i18n';

export type TabKey = 'square' | 'tools' | 'mailbox' | 'me';

export type TabDefinition = {
  key: TabKey;
  /** expo-router 的 Trigger name（= `src/app/(tabs)/` 下的文件名） */
  route: string;
  /** 深链 path 段（宪法 4.8.2） */
  path: string;
  titleKey: MessageKey;
  /** 读屏标签：图标下不画字，读屏仍要能读出格名 */
  a11yLabelKey: MessageKey;
  /** 线框 = 未选中，实心 = 选中；颜色由原生容器染 */
  icon: { default: number; selected: number };
};

export const TAB_DEFINITIONS: readonly TabDefinition[] = [
  {
    key: 'square',
    route: 'index',
    path: '/',
    titleKey: 'tab.square',
    a11yLabelKey: 'tab.square',
    icon: {
      default: require('../../../assets/tabbar/square.png'),
      selected: require('../../../assets/tabbar/square-selected.png'),
    },
  },
  {
    key: 'tools',
    route: 'tools',
    path: '/tools',
    titleKey: 'tab.tools',
    a11yLabelKey: 'tab.tools',
    icon: {
      default: require('../../../assets/tabbar/tools.png'),
      selected: require('../../../assets/tabbar/tools-selected.png'),
    },
  },
  {
    key: 'mailbox',
    route: 'mailbox',
    path: '/mailbox',
    titleKey: 'tab.messages',
    a11yLabelKey: 'tab.messages',
    icon: {
      default: require('../../../assets/tabbar/mailbox.png'),
      selected: require('../../../assets/tabbar/mailbox-selected.png'),
    },
  },
  {
    key: 'me',
    route: 'me',
    path: '/me',
    titleKey: 'tab.me',
    a11yLabelKey: 'tab.me',
    icon: {
      default: require('../../../assets/tabbar/me.png'),
      selected: require('../../../assets/tabbar/me-selected.png'),
    },
  },
];

export const PUBLISH_CENTER_ROUTE = '/publish-center';
export const MAILBOX_ROUTE = '/mailbox';

/** 底栏高度（不含 insets）—— 【提案】，须真机校准；S5 靠它而不是靠 insets.bottom */
export const TAB_BAR_HEIGHT = 56;

/** 格数硬上限（宪法 4.9.4） */
export const MAX_TAB_SLOTS = 5;

export function getTabDefinition(key: TabKey): TabDefinition | undefined {
  return TAB_DEFINITIONS.find((tab) => tab.key === key);
}

/** 按深链 path 找一级格（深链进来时用于校正栈底，宪法 4.4.1） */
export function getTabByPath(path: string): TabDefinition | undefined {
  return TAB_DEFINITIONS.find((tab) => tab.path === path) ??
    (path === '/campus' || path.startsWith('/campus/') ? getTabDefinition('square') : undefined);
}
