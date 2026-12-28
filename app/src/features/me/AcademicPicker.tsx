/** 学院 + 专业选择器：选项来自服务端学院目录；换学院即清空专业。 */
import * as React from 'react';
import { View } from 'react-native';

import { Select } from '@/components/ui/Select';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { getAcademicProgrammes } from '../../../../shared/api/users';

export type AcademicValue = { collegeId: string; programmeId: string };
export type AcademicOption = { id: string; name: string; nameEn?: string | null };

export function AcademicPicker({ colleges, value, onChange }: {
  colleges: readonly AcademicOption[];
  value: AcademicValue;
  onChange: (next: AcademicValue) => void;
}): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const [programmes, setProgrammes] = React.useState<readonly AcademicOption[]>([]);

  React.useEffect(() => {
    let alive = true;
    setProgrammes([]);
    if (value.collegeId) {
      void (async () => {
        try {
          const rows = (await getAcademicProgrammes(value.collegeId)) as AcademicOption[];
          if (alive && Array.isArray(rows)) setProgrammes(rows);
        } catch { /* 取不到就只能选学院，专业稍后再补 */ }
      })();
    }
    return () => { alive = false; };
  }, [value.collegeId]);

  const options = (rows: readonly AcademicOption[]) =>
    rows.map(row => ({ value: row.id, label: (locale === 'en' ? row.nameEn : row.name) || row.name }));

  return (
    <View style={{ gap: theme.space('space_4') }}>
      <Select testID="me-edit-college" label={t('me.edit.college')} placeholder={t('me.edit.pick')}
        options={options(colleges)} value={value.collegeId || null}
        onChange={collegeId => onChange({ collegeId, programmeId: collegeId === value.collegeId ? value.programmeId : '' })} />
      <Select testID="me-edit-programme" label={t('me.edit.major')} placeholder={t('me.edit.pick')}
        options={options(programmes)} value={value.programmeId || null} disabled={!value.collegeId}
        onChange={programmeId => onChange({ ...value, programmeId })} />
    </View>
  );
}
