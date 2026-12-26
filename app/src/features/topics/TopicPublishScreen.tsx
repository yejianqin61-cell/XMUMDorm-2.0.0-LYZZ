/** 参与热搜讨论：文字必填，图片选填。 */
import * as React from 'react';
import { useRouter } from 'expo-router';

import { Form, useForm } from '@/components/ui/Form';
import type { FormFieldDescriptor } from '@/components/ui/FormField';
import { useToast } from '@/components/ui/Toast';
import { useSession } from '@/features/auth/session';
import { appendPublishImage, isValidPublishImages, type PublishImage } from '@/features/publish/images';
import { PublishMedia } from '@/features/publish/PublishMedia';
import { timetableIdentity } from '@/features/tools/cacheIdentity';
import { useI18n } from '@/i18n';
import { toAppError } from '@/i18n/toAppError';
import { post } from '../../../../shared/api/request';

/** 与后端热搜发帖接口一致（`postImagesUpload`，3 张） */
const MAX_IMAGES = 3;
const MAX_CONTENT = 1000;

export function TopicPublishScreen({ topicId }: { topicId: number }): React.ReactElement {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const session = useSession();
  const fields = React.useMemo<readonly FormFieldDescriptor[]>(() => [
    { name: 'content', kind: 'textarea', labelKey: 'topics.content', tall: true, required: true, maxLength: MAX_CONTENT,
      validate: (value) => (typeof value === 'string' && value.trim() ? undefined : 'form.error.required') },
    { name: 'images', kind: 'custom', labelKey: 'topics.images', neverDraft: true,
      render: ({ value, onChange, disabled }) => <PublishMedia value={value} onChange={onChange as (next: unknown) => void} disabled={disabled ?? false} max={MAX_IMAGES} allowGif={false}
        label={t('topics.images')} pickLabel={t('topics.addImages')} />,
      validate: (value) => (isValidPublishImages(value, MAX_IMAGES, false) ? undefined : 'publish.bing.invalid') },
  ], [t]);
  const form = useForm({ formId: `topic-${topicId}-${timetableIdentity().scope}`, fields, initialValues: { content: '', images: '' },
    onSubmit: async (values) => {
      const body = new FormData();
      body.append('content', String(values.content).trim());
      for (const image of Array.isArray(values.images) ? values.images as unknown as PublishImage[] : []) await appendPublishImage(body, image);
      try {
        await post(`/api/square/trending/${topicId}/posts`, body);
      } catch (error) {
        const known = toAppError(error);
        if (known.kind === 'terms') throw known;
        const auth = await session.handleAuthFailure(error);
        throw auth && auth.kind !== 'unknown' ? auth : known;
      }
      toast.show({ message: t('topics.sent'), tone: 'success' });
    },
  });
  const leave = () => (router.canGoBack() ? router.back() : router.replace(`/topics/${topicId}` as never));
  return <Form testID="topic-form" titleKey="topics.join" guardNavigation form={form}
    sections={[{ title: 'topics.join', fields }]} semantic="create" onSettled={leave} onCancel={leave} onRetrySubmit={() => void form.submit()}
    labels={{ submit: t('publish.submit'), cancel: t('action.cancel'), errorSummaryTitle: t('topics.failed'), leaveTitle: t('form.leave.title'),
      leaveBody: t('form.leave.body'), leaveConfirm: t('form.leave.confirm'), leaveCancel: t('form.leave.cancel') }} />;
}
