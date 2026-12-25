/**
 * 设置（`M-13`）—— 页面级组合（P2C-05）
 *
 * `M-13` **没有自己的端点**（页面清单：「语言为本地状态；其余为入口聚合」）→ 本页只做两件事：
 *   1. **语言切换**（本地状态，⛔ 不请求后端；切完当前页立即跟着变）；
 *   2. **入口聚合**：指向已经能进去的页面。
 *
 * ⛔ **未上线的入口不显示**（显示成"禁用占位"等于把用户送到一个不存在的页面）。
 * 这条与 `ME_ENTRIES` 的账本同一判据。
 */

import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';

import { Card } from '@/components/ui/Card';
import { ListItem } from '@/components/ui/ListItem';
import { Screen } from '@/components/ui/Screen';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useTheme } from '@/design-system/theme';
import { useI18n, type Locale, type MessageKey } from '@/i18n';
import { SchoolLoginRows } from '@/features/tools/SchoolLoginRows';
import { PushSettingRow } from '@/features/push/PushSetting';
import { PushMuteRows } from '@/features/push/PushMuteRows';
import { pushSupported } from '@/features/push/registration';
import { NotificationSettingsSection } from '@/features/notifications/NotificationSettingsSection';
import { useSession } from '@/features/auth/session';
import { ME_ENTRIES, visibleEntries } from './profile';

const LOCALES: readonly Locale[] = ['zh', 'en'];

export function SettingsScreen(): React.ReactElement {
  const { t, locale, setLocale } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const session = useSession();
  /**
   * 入口来自**同一份**账本（`ME_ENTRIES`）：能进去的才显示，⛔ 不在这里另写一份列表。
   * 2026-10-18 起这份表里只剩「关于与法律」（设置与我的帖子两个入口都已删除：
   * 前者由顶栏齿轮承担，后者提升为主页 Tab）—— 所以这里不再需要过滤。
   */
  const entries = visibleEntries(ME_ENTRIES);
  const group = (title: MessageKey, rows: React.ReactNode) => (
    <View style={{ gap: theme.space('space_2') }}>
      <SectionHeader title={t(title)} />
      <Card variant="outlined" padding="none">{rows}</Card>
    </View>
  );
  return (
    <Screen testID="screen-me-settings" titleKey="me.settings.title" bottomMode="none" scroll>
      <View style={{ padding: theme.space('space_4'), gap: theme.space('space_4') }}>
        {group('me.settings.language', <SegmentedControl
          testID="settings-locale"
          options={LOCALES.map((value) => ({
            value,
            label: t(value === 'zh' ? 'me.settings.language.zh' : 'me.settings.language.en'),
          }))}
          value={locale}
          onChange={(next) => setLocale(next as Locale)}
        />)}

        {/* 通知只有一个总开关；游客或系统不支持推送时，保留本机提醒的授权入口 */}
        {session.isSignedIn && pushSupported()
          ? group('me.settings.notifications', <PushSettingRow>
              <View style={{ paddingHorizontal: theme.space('space_4') }}><PushMuteRows /></View>
            </PushSettingRow>)
          : <NotificationSettingsSection />}

        {group('me.settings.schoolLogins', <SchoolLoginRows />)}

        {session.isSignedIn ? group('me.settings.account', <>
          <ListItem testID="settings-blocks" title={t('me.block.list.title')} variant="nav" onPress={() => router.push('/me/blocks' as never)} />
          <ListItem testID="settings-delete-account" title={t('me.deletion.title')} variant="nav" onPress={() => router.push('/me/delete-account' as never)} />
        </>) : null}

        {entries.length > 0 ? group('me.settings.more', <>
          {entries.map((entry) => (
            <ListItem key={entry.key} testID={`settings-entry-${entry.key}`} title={t(entry.labelKey)}
              variant="nav" onPress={() => router.push(entry.route as never)} />
          ))}
          {session.isSignedIn ? <ListItem testID="settings-logout" title={t('auth.logout')} variant="action" onPress={() => void session.logout()} /> : null}
        </>) : null}
      </View>
    </Screen>
  );
}
