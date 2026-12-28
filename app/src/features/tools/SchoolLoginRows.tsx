/** 设置里的「校方系统登录」：只看状态、清除登录。打开系统的入口在工具页（入口唯一）。 */
import * as React from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { SESSION_STATE_SPEC } from '@/components/ui/SchoolSystemCard';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { SCHOOL_SYSTEMS } from './schoolSystems';
import { useSchoolSessions } from './schoolSession';

export function SchoolLoginRows(): React.ReactElement {
  const theme = useTheme();
  const { t } = useI18n();
  const sessions = useSchoolSessions();
  return (
    <View testID="school-logins">
      {SCHOOL_SYSTEMS.map((system) => {
        const state = sessions.states[system.id];
        return (
          <View key={system.id} testID={`school-login-${system.id}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2'), minHeight: theme.touchTarget, paddingHorizontal: theme.space('space_4') }}>
            <View style={{ flex: 1 }}><Text role="body" colorToken="text-primary">{t(system.titleKey)}</Text></View>
            <Text role="caption" colorToken="text-secondary">{t(SESSION_STATE_SPEC[state].labelKey)}</Text>
            {state === 'signedOut' ? null : (
              <Button testID={`school-login-${system.id}-clear`} label={t('tools.session.clear')} variant="link" size="small"
                onPress={() => { void sessions.clear(system.id); }} />
            )}
          </View>
        );
      })}
    </View>
  );
}
