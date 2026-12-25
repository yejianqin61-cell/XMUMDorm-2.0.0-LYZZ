/** 许愿池：反馈问题或提建议。文字必填，截图可选；提交后进管理员后台。 */
import * as React from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';

import { Form, useForm } from '@/components/ui/Form';
import type { FormFieldDescriptor } from '@/components/ui/FormField';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useToast } from '@/components/ui/Toast';
import { useSession } from '@/features/auth/session';
import { appendPublishImage, isValidPublishImages, type PublishImage } from '@/features/publish/images';
import { PublishMedia } from '@/features/publish/PublishMedia';
import { timetableIdentity } from '@/features/tools/cacheIdentity';
import { useI18n } from '@/i18n';
import { toAppError } from '@/i18n/toAppError';
import { submitWish } from '../../../../shared/api/wishes';

const MAX_IMAGES = 3;
const MAX_CONTENT = 2000;

/** 查问题要知道是哪个版本：只带系统和 App 版本，不带任何个人信息 */
export function clientLabel(): string {
  return `${Platform.OS} ${Platform.Version} · app ${Constants.expoConfig?.version ?? '?'}`;
}

export function WishScreen(): React.ReactElement {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const session = useSession();
  const fields = React.useMemo<readonly FormFieldDescriptor[]>(() => [
    { name: 'kind', kind: 'custom', labelKey: 'wish.kind', render: ({ value, onChange, disabled }) => (
      <SegmentedControl testID="wish-kind" value={String(value)} onChange={onChange} disabled={disabled}
        options={[{ value: 'bug', label: t('wish.kind.bug') }, { value: 'idea', label: t('wish.kind.idea') }]} />) },
    { name: 'content', kind: 'textarea', labelKey: 'wish.content', placeholderKey: 'wish.content.placeholder', tall: true, required: true, maxLength: MAX_CONTENT,
      validate: (value) => (typeof value === 'string' && value.trim() ? undefined : 'form.error.required') },
    { name: 'images', kind: 'custom', labelKey: 'wish.images', neverDraft: true,
      render: ({ value, onChange, disabled }) => <PublishMedia value={value} onChange={onChange as (next: unknown) => void} disabled={disabled ?? false} max={MAX_IMAGES} allowGif={false}
        label={t('wish.images')} pickLabel={t('wish.images.add')} />,
      validate: (value) => (isValidPublishImages(value, MAX_IMAGES, false) ? undefined : 'publish.bing.invalid') },
  ], [t]);
  const form = useForm({ formId: `wish-${timetableIdentity().scope}`, fields, initialValues: { kind: 'bug', content: '', images: '' },
    onSubmit: async (values) => {
      const body = new FormData();
      body.append('kind', String(values.kind));
      body.append('content', String(values.content).trim());
      body.append('client', clientLabel());
      for (const image of Array.isArray(values.images) ? values.images as unknown as PublishImage[] : []) await appendPublishImage(body, image);
      try {
        await submitWish(body);
      } catch (error) {
        const auth = await session.handleAuthFailure(error);
        throw auth && auth.kind !== 'unknown' ? auth : toAppError(error);
      }
      toast.show({ message: t('wish.sent'), tone: 'success' });
    },
  });
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/me' as never));
  return <Form testID="wish-form" titleKey="wish.title" guardNavigation form={form}
    sections={[{ title: 'wish.title', fields }]} semantic="create" onSettled={leave} onCancel={leave} onRetrySubmit={() => void form.submit()}
    labels={{ submit: t('wish.submit'), cancel: t('action.cancel'), errorSummaryTitle: t('wish.failed'), leaveTitle: t('form.leave.title'),
      leaveBody: t('form.leave.body'), leaveConfirm: t('form.leave.confirm'), leaveCancel: t('form.leave.cancel') }} />;
}
