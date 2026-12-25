/** TopBar iOS 版：返回与右侧动作是液态玻璃圆钮。参数与安全区约定同 `TopBar.tsx`（安卓）。 */
import * as React from 'react';
import { View } from 'react-native';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import Mail from 'lucide-react-native/icons/mail';

import { useI18n } from '@/i18n';
import { useTheme } from '@/design-system/theme';
import { GlassBarContext } from './Glass.ios';
import { IconButton } from './IconButton';
import { Text } from './Text';
import type { TopBarProps } from './TopBar';

export type { TopBarProps };

export function TopBar({
  titleKey, titleText, headerPaddingTop, showMailbox = false, unreadCount = 0, onMailboxPress, rightActions, onBack,
}: TopBarProps): React.ReactElement {
  const theme = useTheme();
  const { t } = useI18n();
  return (
    <GlassBarContext.Provider value>
      <View style={{ paddingTop: headerPaddingTop, backgroundColor: theme.color['bg-canvas'].value }}>
        <View style={{
          minHeight: theme.space('space_12'), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
          gap: theme.space('space_3'), paddingHorizontal: theme.space('space_4'), paddingBottom: theme.space('space_1'),
        }}>
          {onBack ? <IconButton testID="topbar-back" Icon={ChevronLeft} accessibilityLabel={t('action.back')} onPress={onBack} /> : null}
          <Text role="headline" emphasis="strong" colorToken="text-primary" numberOfLines={1} style={{ flex: 1 }}>
            {titleText ?? t(titleKey)}
          </Text>
          {rightActions}
          {showMailbox ? (
            <IconButton testID="topbar-mailbox" Icon={Mail} badgeCount={unreadCount} onPress={onMailboxPress}
              accessibilityLabel={unreadCount > 0 ? t('topbar.mailboxUnread', { n: unreadCount }) : t('topbar.mailbox')} />
          ) : null}
        </View>
      </View>
    </GlassBarContext.Provider>
  );
}
