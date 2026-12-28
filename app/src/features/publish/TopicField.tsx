/**
 * 话题：底部一行，点开是下拉面板（搜索 + 勾选，最多 3 个）。
 * 新建话题的中英文名称放在面板里的第二页（线框 2026-12-25）。
 */
import * as React from 'react';
import { Modal, ScrollView, View } from 'react-native';
import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import ChevronDown from 'lucide-react-native/icons/chevron-down';

import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { ListItem } from '@/components/ui/ListItem';
import { Pressable } from '@/components/ui/Pressable';
import { SearchField } from '@/components/ui/SearchField';
import { Text } from '@/components/ui/Text';
import { useScreenInsets } from '@/components/ui/Screen';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';

export type TopicOption = { value: string; label: string };
export type TopicFieldProps = {
  value: readonly string[];
  onChange: (next: string[]) => void;
  /** 当前搜索结果 */
  options: readonly TopicOption[];
  /** 已选过的话题在换了搜索词之后仍要能显示名字 */
  selectedOptions?: readonly TopicOption[];
  onSearch: (term: string) => void;
  createTopic: (input: { name_zh: string; name_en: string }) => Promise<TopicOption>;
  disabled?: boolean;
  testID?: string;
};

export const MAX_TOPICS = 3;

export function TopicField({ value, onChange, options, selectedOptions = [], onSearch, createTopic, disabled = false, testID = 'topic-field' }: TopicFieldProps): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const insets = useScreenInsets().insets;
  const [view, setView] = React.useState<'closed' | 'list' | 'create'>('closed');
  const [term, setTerm] = React.useState('');
  const [nameZh, setNameZh] = React.useState('');
  const [nameEn, setNameEn] = React.useState('');
  const [creating, setCreating] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const creatingRef = React.useRef(false);

  React.useEffect(() => {
    const timeout = setTimeout(() => onSearch(term.trim()), 300);
    return () => clearTimeout(timeout);
  }, [onSearch, term]);

  const known = new Map([...selectedOptions, ...options].map((option) => [option.value, option.label]));
  const chosen = value.map((id) => known.get(id)).filter(Boolean).join('、');
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((item) => item !== id) : value.length < MAX_TOPICS ? [...value, id] : [...value]);

  const create = async () => {
    const name_zh = nameZh.trim();
    const name_en = nameEn.trim();
    if (creatingRef.current || !name_zh || !name_en) return;
    creatingRef.current = true;
    setCreating(true);
    setFailed(false);
    try {
      const created = await createTopic({ name_zh, name_en });
      if (!value.includes(created.value) && value.length < MAX_TOPICS) onChange([...value, created.value]);
      setNameZh('');
      setNameEn('');
      setView('list');
    } catch {
      setFailed(true);
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  };

  const pad = { paddingHorizontal: theme.space('space_4') };
  return (
    <>
      <Pressable testID={testID} disabled={disabled} onPress={() => setView('list')} accessibilityRole="button" accessibilityLabel={`${t('publish.bing.tags')} ${chosen}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_2'), minHeight: theme.touchTarget, ...pad }}>
        <Text role="body">{t('publish.bing.tags')}</Text>
        <Text testID={`${testID}-chosen`} role="body" colorToken="text-muted" numberOfLines={1} style={{ flex: 1, textAlign: 'right' }}>{chosen}</Text>
        <Icon source={ChevronDown} size="body" tint="secondary" />
      </Pressable>
      <Modal visible={view !== 'closed'} transparent animationType="slide" onRequestClose={() => setView(view === 'create' ? 'list' : 'closed')}>
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <View style={{ maxHeight: '80%', gap: theme.space('space_2'), paddingTop: theme.space('space_3'), paddingBottom: insets.bottom + theme.space('space_3'),
            borderTopLeftRadius: theme.radius('radius_large'), borderTopRightRadius: theme.radius('radius_large'),
            borderTopWidth: theme.borderWidth('border_width_hairline'), borderColor: theme.color['border-strong'].value, backgroundColor: theme.color['bg-surface'].value }}>
            {view === 'create' ? (
              <View testID={`${testID}-create-page`} style={{ gap: theme.space('space_3'), ...pad }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <IconButton testID={`${testID}-create-back`} Icon={ArrowLeft} accessibilityLabel={t('action.back')} onPress={() => setView('list')} />
                  <Text role="headline" emphasis="strong">{t('publish.bing.tags.create')}</Text>
                </View>
                <Input testID={`${testID}-name-zh`} label={t('publish.bing.tags.nameZh')} value={nameZh} onChangeText={setNameZh} maxLength={64} />
                <Input testID={`${testID}-name-en`} label={t('publish.bing.tags.nameEn')} value={nameEn} onChangeText={setNameEn} maxLength={64} />
                {failed ? <Text testID={`${testID}-create-error`} role="caption" colorToken="text-danger">{t('publish.bing.tags.createFailed')}</Text> : null}
                <Button testID={`${testID}-create`} fullWidth loading={creating} disabled={!nameZh.trim() || !nameEn.trim()} label={t('publish.topics.createSelect')} onPress={() => void create()} />
              </View>
            ) : (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', ...pad }}>
                  <Text role="headline" emphasis="strong">{t('publish.bing.tags')}</Text>
                  <Button testID={`${testID}-done`} variant="link" label={t('publish.topics.done')} onPress={() => setView('closed')} />
                </View>
                <View style={pad}>
                  <SearchField testID={`${testID}-search`} value={term} onChangeText={setTerm} placeholder={t('publish.bing.tags.search')} clearLabel={t('action.clear')} />
                </View>
                <ScrollView keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }} contentContainerStyle={pad}>
                  {options.map((option) => (
                    <Checkbox key={option.value} testID={`${testID}-option-${option.value}`} label={option.label} state={value.includes(option.value) ? 'checked' : 'unchecked'}
                      onPress={() => toggle(option.value)} />
                  ))}
                </ScrollView>
                {/* 固定在面板底部：话题多时不用滚到底才找得到 */}
                <ListItem testID={`${testID}-new`} title={t('publish.bing.tags.create')} onPress={() => setView('create')} />
              </>
            )}
          </View>
        </View>
      </Modal>
    </>
  );
}
