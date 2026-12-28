/**
 * 我的（`M-01`）—— **仪表盘**（P2C-03）
 *
 * ## 为什么这里没有 `src/proto/P7`
 * 组件定义 §2.7 明写 `P7 仪表盘`**没有独立模块**（它是"页面级组合"）→ 本文件就是那个组合。
 *
 * ## 四块内容与**分区降级**
 * 「当前/下一节课 + 今日待办 + 未读 + 等级进度」。四个数据源各自独立：
 * **哪一块挂了只降级哪一块**（`InlineNotice` + 重试），⛔ 不整屏报错 —— 否则"待办接口抖了一下"
 * 会把整页（包括还好的资料与课表）一起吞掉。
 *
 * ## 跨轨依赖（如实记账）
 * 今日课程用 `features/tools/timetable.ts` 的 `useTimetableWeek` —— 那是**乙的课表缓存**。
 * ⛔ 这里刻意不写第二份缓存（纪律 4：不新建第二套机制）；代价是「我的」依赖乙的模块，
 * 这条依赖是**单向只读**的（不 import 乙的页面，只用它的取数外壳与纯函数）。
 */

import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import PagerView from 'react-native-pager-view';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import Footprints from 'lucide-react-native/icons/footprints';
import Star from 'lucide-react-native/icons/star';
import Tag from 'lucide-react-native/icons/tag';
import TreePine from 'lucide-react-native/icons/tree-pine';
import Settings from 'lucide-react-native/icons/settings';

import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ListItem } from '@/components/ui/ListItem';
import { useSession } from '@/features/auth/session';
import { DATING_ENABLED } from '@/features/date/enabled';
import { ExpBar } from '@/components/ui/ExpBar';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { CollapsingHeader } from '@/components/ui/CollapsingHeader';
import { LevelBadge } from '@/components/ui/LevelBadge';
import { Screen } from '@/components/ui/Screen';
import { Text } from '@/components/ui/Text';
import { TopTabStrip } from '@/components/ui/TopTabStrip';
import { getSecondaryTabs } from '@/features/navigation/secondaryTabs';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { levelNameKey, type MeProfile } from './profile';
import { MeContentPane, type MeContentKey } from './ContentPanes';
import { useMeProfile } from './useMeProfile';

const TAB_ICONS = { posts: TreePine, marketplace: Tag, errands: Footprints, reviews: Star };

const EMPTY_PROFILE: MeProfile = {
  id: null,
  displayName: null,
  avatarUri: null,
  level: 1,
  progress: 0,
  progressText: null,
  college: null,
  grade: null,
  major: null,
};

/** 「我的」：游客看登录入口 + 设置 + 关于；已登录看仪表盘。两者各自持有 hooks，避免条件调用。 */
export function MeScreen(): React.ReactElement {
  const { isSignedIn } = useSession();
  return isSignedIn ? <MemberMeScreen /> : <GuestMeScreen />;
}

function GuestMeScreen(): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  return (
    <Screen testID="screen-me" titleKey="screen.me" bottomMode="tabbar" tabBarHeight={0}>
      <View testID="me-guest" style={{ flex: 1, padding: theme.space('space_4'), gap: theme.space('space_4') }}>
        <Card variant="outlined" padding="space_4">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3') }}>
            <Avatar size="space_12" />
            <Text role="headline" emphasis="strong" colorToken="text-primary" style={{ flex: 1 }}>
              {t('me.guest.title')}
            </Text>
          </View>
          <View style={{ marginTop: theme.space('space_4') }}>
            <Button testID="me-guest-login" label={t('auth.login')} variant="primary" onPress={() => router.push('/login')} />
          </View>
        </Card>
        <View>
          <ListItem testID="me-guest-diary" title={t('diary.title')} variant="nav" onPress={() => router.push('/tools/diary' as never)} />
          <ListItem testID="me-guest-malay" title={t('malay.title')} variant="nav" onPress={() => router.push('/tools/malay' as never)} />
          <ListItem testID="me-guest-contribute" title={t('contribute.title')} variant="nav" onPress={() => router.push('/contribute' as never)} />
          <ListItem testID="me-guest-settings" title={t('me.entry.settings')} variant="nav" onPress={() => router.push('/me/settings')} />
          <ListItem testID="me-guest-about" title={t('me.entry.about')} variant="nav" onPress={() => router.push('/me/legal')} />
        </View>
      </View>
    </Screen>
  );
}

function MemberMeScreen(): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const router = useRouter();

  /**
   * 资料单一取数点（阶段2-02）：会话就绪才取、失败保留旧数据、重试走同一个查询。
   * ⛔ 本页不再自己 `getMe()`（冷启动抢跑 401 的病根就在那）。
   */
  const me = useMeProfile();
  const profile = me.profile ?? EMPTY_PROFILE;

  // 集合来自**唯一真源**（`secondaryTabs.ts`），⛔ 主页不另写一份（P2A-03 扫描盯着）
  const tabs = getSecondaryTabs('me');
  const [selectedKey, setSelectedKey] = React.useState(tabs[0]?.key ?? '');
  const pagerRef = React.useRef<PagerView>(null);

  /**
   * 选中键是**唯一状态源**，Tab 条与 pager 都是它的投影（⛔ 不搞两个 state 互相同步）。
   * 正向：点 Tab → 翻页；反向：横滑翻页 → 回写选中键。
   */
  const selectTab = React.useCallback(
    (key: string) => {
      setSelectedKey(key);
      const index = tabs.findIndex((tab) => tab.key === key);
      if (index >= 0) pagerRef.current?.setPage(index);
    },
    [tabs]
  );

  const onPageSelected = React.useCallback(
    (event: { nativeEvent: { position: number } }) => {
      const next = tabs[event.nativeEvent.position];
      if (next !== undefined) setSelectedKey(next.key);
    },
    [tabs]
  );

  const header = (
    <View style={{ padding: theme.space('space_4'), paddingBottom: theme.space('space_2'), gap: theme.space('space_3') }}>
      {/* 整张资料卡 = 编辑资料入口 */}
      <Card testID="me-edit-entry" variant="interactive" padding="space_3" accessibilityLabel={t('me.edit.entry')} onPress={() => router.push('/me/edit')}>
        <View testID="me-profile" style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3') }}>
          <Avatar size="space_12" uri={profile.avatarUri ?? undefined} fallbackText={profile.displayName ?? undefined} />
          <View style={{ flex: 1, gap: theme.space('space_1') }}>
            <Text role="headline" emphasis="strong" colorToken="text-primary" numberOfLines={1}>
              {profile.displayName ?? t('auth.signedOut')}
            </Text>
            <View style={{ alignSelf: 'flex-start' }}>
              <LevelBadge testID="me-level" level={profile.level} name={t(levelNameKey(profile.level))} variant="iconWithName" />
            </View>
            <ExpBar testID="me-exp" progress={profile.progress} text={profile.progressText ?? undefined} variant="full" />
          </View>
          <Icon source={ChevronRight} size="body" tint="secondary" />
        </View>
      </Card>
      {me.failed ? (
        <InlineNotice testID="me-profile-failed" tone="warning" message={t('me.section.failed')}
          actionLabel={t('action.retry')} onAction={() => void me.refresh()} />
      ) : null}
      <Card variant="outlined" padding="none">
        <ListItem testID="me-diary" title={t('diary.title')} variant="nav" onPress={() => router.push('/tools/diary' as never)} />
        <ListItem testID="me-malay" title={t('malay.title')} variant="nav" onPress={() => router.push('/tools/malay' as never)} />
        {DATING_ENABLED ? <ListItem testID="me-date" title={t('date.title')} variant="nav" onPress={() => router.push('/date' as never)} /> : null}
        <ListItem testID="me-wish" title={t('wish.title')} variant="nav" onPress={() => router.push('/me/wish' as never)} />
        <ListItem testID="me-contribute" title={t('contribute.title')} variant="nav" onPress={() => router.push('/contribute' as never)} />
      </Card>
    </View>
  );

  return (
    <Screen
      testID="screen-me"
      titleKey="screen.me"
      bottomMode="tabbar"
      tabBarHeight={0}
      topBarActions={
        <IconButton testID="me-settings-entry" Icon={Settings} accessibilityLabel={t('me.entry.settings')} onPress={() => router.push('/me/settings')} />
      }
    >
      {/* 页头跟着列表收起，四个标签吸顶（C-05 的四个内容 Tab） */}
      <CollapsingHeader testID="me-collapsing" header={header} activeKey={selectedKey}
        tabs={<TopTabStrip testID="me-content-tabs" icons={TAB_ICONS} tabs={tabs} selectedKey={selectedKey} onSelect={selectTab} />}>
        {(renderPane) => (
          // 四页常驻（pager 的行为），取数由 pane 自己的 `active` 门控制
          <PagerView ref={pagerRef} style={{ flex: 1 }} initialPage={0} onPageSelected={onPageSelected}>
            {tabs.map((tab) => (
              <View key={tab.key} testID={`me-content-page-${tab.key}`} style={{ flex: 1 }}>
                {renderPane(tab.key, <MeContentPane kind={tab.key as MeContentKey} active={selectedKey === tab.key} />)}
              </View>
            ))}
          </PagerView>
        )}
      </CollapsingHeader>
    </Screen>
  );
}
