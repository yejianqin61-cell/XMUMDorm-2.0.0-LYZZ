/** 关于里的三页静态说明（issue 231）：等级规则、免责声明、加入我们。内容与网页一致。 */
import * as React from 'react';
import { View } from 'react-native';
import * as Clipboard from 'expo-clipboard';

import { Button } from '@/components/ui/Button';
import { ListItem } from '@/components/ui/ListItem';
import { Screen } from '@/components/ui/Screen';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { useI18n, type MessageKey } from '@/i18n';
import { EXP_RULES, getLevelRows } from '../../../../shared/constants/levelConfig';

/** 全站唯一对外联系方式（所有者 2026-09-27） */
export const WECHAT_ID = 'xmumdorm666';

const DISCLAIMER: readonly MessageKey[] = ['info.disclaimer.1', 'info.disclaimer.2', 'info.disclaimer.3', 'info.disclaimer.4', 'info.disclaimer.5'];

function Page({ titleKey, testID, children }: { titleKey: MessageKey; testID: string; children: React.ReactNode }): React.ReactElement {
  const theme = useTheme();
  return <Screen testID={testID} titleKey={titleKey} bottomMode="own" scroll>
    <View style={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}>{children}</View>
  </Screen>;
}

export function LevelRulesScreen(): React.ReactElement {
  const { t, locale } = useI18n();
  const zh = locale !== 'en';
  return <Page titleKey="info.level.title" testID="screen-level-rules">
    <SectionHeader title={t('info.level.levels')} />
    {getLevelRows(zh).map((row: { level: number; name: string; minExp: number }) => <ListItem key={row.level} testID={`level-${row.level}`} title={`Lv.${row.level} ${row.name}`} meta={t('info.level.from', { n: row.minExp })} />)}
    <SectionHeader title={t('info.level.earn')} />
    {EXP_RULES.map((rule: { key: string; amount: number; dailyCap: number | null; labelZh: string; labelEn: string }) => <ListItem key={rule.key} title={zh ? rule.labelZh : rule.labelEn}
      subtitle={rule.dailyCap == null ? undefined : t('info.level.cap', { n: rule.dailyCap })} meta={`+${rule.amount}`} />)}
  </Page>;
}

export function DisclaimerScreen(): React.ReactElement {
  const { t } = useI18n();
  return <Page titleKey="info.disclaimer.title" testID="screen-disclaimer">
    {DISCLAIMER.map((key) => <Text key={key} role="body">{t(key)}</Text>)}
  </Page>;
}

export function JoinUsScreen(): React.ReactElement {
  const { t } = useI18n();
  const [copied, setCopied] = React.useState(false);
  return <Page titleKey="info.join.title" testID="screen-join">
    <Text role="body">{t('info.join.lead')}</Text>
    <ListItem title={t('info.join.wechat')} meta={WECHAT_ID} />
    <Button testID="join-copy" label={t(copied ? 'date.copied' : 'info.join.copy')} onPress={() => void Clipboard.setStringAsync(WECHAT_ID).then(() => setCopied(true))} />
  </Page>;
}
