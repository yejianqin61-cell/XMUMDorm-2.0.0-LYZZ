import * as React from 'react';
import { View } from 'react-native';
import X from 'lucide-react-native/icons/x';

import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n, type MessageKey } from '@/i18n';

/** 校方系统页的标题行：系统名 · 页内动作 · 关闭 */
export function SystemHeader({ titleKey, onClose, closeTestID, children }: {
  titleKey: MessageKey;
  onClose: () => void;
  closeTestID: string;
  children?: React.ReactNode;
}): React.ReactElement {
  const theme = useTheme();
  const { t } = useI18n();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingLeft: theme.space('space_4'), gap: theme.space('space_2') }}>
      <Text role="headline" emphasis="strong" colorToken="text-primary" numberOfLines={1} style={{ flex: 1 }}>
        {t(titleKey)}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2') }}>
        {children}
        <IconButton testID={closeTestID} Icon={X} accessibilityLabel={t('action.close')} onPress={onClose} />
      </View>
    </View>
  );
}
