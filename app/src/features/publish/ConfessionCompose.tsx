/**
 * 发树洞（线框 2026-12-25）：整页写字，图片三列格子，话题收在底部。
 * 提交、门禁、草稿、成功后的去向仍走 `usePublishForm`。
 */
import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import X from 'lucide-react-native/icons/x';

import { AlertDialog } from '@/components/ui/AlertDialog';
import { Button } from '@/components/ui/Button';
import { FormNavigationGuard, postSubmitPlan, useFormLeaveGuard } from '@/components/ui/Form';
import { IconButton } from '@/components/ui/IconButton';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { Screen } from '@/components/ui/Screen';
import { TextArea } from '@/components/ui/TextArea';
import { useToast } from '@/components/ui/Toast';
import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { toErrorCopy } from '@/i18n/errors';
import { MAX_POST_IMAGES } from '@/features/campus/postPublishFields';
import { ComposeImages } from './ComposeImages';
import { TERMS_ROUTE } from './complianceGate';
import { fieldsOf, type PublishFormDescriptor } from './descriptor';
import type { PublishImage } from './images';
import { TermsGateNotice } from './PublishFormHost';
import { useGallery } from './useGallery';
import { usePublishForm } from './usePublishForm';

export function ConfessionCompose({ descriptor }: { descriptor: PublishFormDescriptor }): React.ReactElement {
  const { t } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const toast = useToast();
  const gallery = useGallery();
  const host = usePublishForm(descriptor);
  const { form } = host;
  const busy = form.state.status === 'submitting' || form.state.status === 'validating';
  const leave = useFormLeaveGuard({ dirty: form.shouldConfirmLeave, busy, discardDraft: form.discardDraft });

  const settled = React.useRef(false);
  const { onSettled } = host;
  React.useEffect(() => {
    if (form.state.status !== 'success' || settled.current) return;
    settled.current = true;
    leave.complete(() => onSettled(postSubmitPlan(host.semantic)));
  }, [form.state.status, onSettled, host.semantic, leave.complete]);

  if (!host.gate.allowed) return <TermsGateNotice gate={host.gate} />;

  const images = Array.isArray(form.values.images) ? form.values.images as unknown as PublishImage[] : [];
  const setImages = (next: PublishImage[]) => form.setValue('images', next as never);
  const add = async () => {
    try {
      const picked = await gallery.open(MAX_POST_IMAGES - images.length);
      if (picked.images.length) setImages([...images, ...picked.images].slice(0, MAX_POST_IMAGES));
      if (picked.rejected) toast.show({ message: t('publish.gallery.some', { n: picked.rejected }), tone: 'danger' });
    } catch {
      toast.show({ message: t('publish.gallery.failed'), tone: 'danger' });
    }
  };
  const topics = fieldsOf(descriptor).find((field) => field.name === 'tagIds');
  const failure = form.state.formError;
  const copy = failure ? toErrorCopy(failure, t) : null;

  return (
    <Screen testID="publish-form-confession" scroll
      header={<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space('space_3'), paddingVertical: theme.space('space_1') }}>
        <IconButton testID="publish-form-confession-cancel" Icon={X} accessibilityLabel={t('action.cancel')} onPress={() => leave.requestLeave(() => router.back())} />
        <Button testID="publish-form-confession-submit" size="small" variant="primary" loading={busy} label={t('publish.submit')} onPress={() => void form.submit()} />
      </View>}
      footer={topics?.kind === 'custom' && topics.render ? <View>{topics.render({ value: form.values.tagIds, onChange: (next: unknown) => form.setValue('tagIds', next as never), disabled: busy } as never)}</View> : undefined}>
      <FormNavigationGuard prevent={leave.prevent} onBlocked={leave.requestLeave} />
      <View style={{ paddingHorizontal: theme.space('space_4'), paddingVertical: theme.space('space_2'), gap: theme.space('space_3') }}>
        {copy ? <InlineNotice testID="publish-form-confession-summary" tone="warning" message={[copy.perceive, copy.understand, copy.fix].join(' ')}
          {...(failure?.kind === 'terms' ? { actionLabel: t('publish.gate.terms.button'), onAction: () => router.push(TERMS_ROUTE) } : {})} /> : null}
        {form.fieldErrors.length > 0 ? <InlineNotice testID="publish-form-confession-errors" tone="warning" message={form.fieldErrors.map((error) => error.message).join(' ')} /> : null}
        <TextArea testID="publish-form-confession-content" bare tall label={t('publish.bing.content')} placeholder={t('wall.write.placeholder')}
          value={String(form.values.content ?? '')} disabled={busy} onChangeText={(next) => form.setValue('content', next)} />
        <ComposeImages images={images} max={MAX_POST_IMAGES} onChange={setImages} onAdd={() => void add()} disabled={busy} />
      </View>
      {gallery.node}
      <AlertDialog testID="publish-leave" visible={leave.visible} variant="danger" title={host.labels.leaveTitle} body={host.labels.leaveBody}
        confirmLabel={host.labels.leaveConfirm} cancelLabel={host.labels.leaveCancel} onCancel={leave.cancel} onConfirm={() => void leave.confirm()} />
    </Screen>
  );
}
