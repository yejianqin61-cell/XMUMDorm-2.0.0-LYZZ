/**
 * 二手商品编辑屏（阶段B-06，R-11 / 丁 A-3）
 *
 * 只做集成：复用二手发布**同一份字段描述符**（`buildDescriptor('marketplace')`），
 * 初始值来自详情，提交走 `updateMarketplaceItem`。⛔ 不新增图片编辑接口（丁的契约），
 * 本轮只编辑文本/价格/分类/配送/宿舍区；图片保持原样。
 */

import * as React from 'react';
import { useRouter } from 'expo-router';

import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Form, useForm, type FormLabels } from '@/components/ui/Form';
import { LoadingState } from '@/components/ui/LoadingState';
import { Screen } from '@/components/ui/Screen';
import { useToast } from '@/components/ui/Toast';
import type { FormValues } from '@/components/ui/FormField';
import { useI18n } from '@/i18n';
import type { AppError } from '@/i18n/errors';
import { getMarketplaceItemDetail, updateMarketplaceItem } from '../../../../shared/api/marketplace';
import { buildDescriptor } from '@/features/publish/resolveDescriptor';
import { fieldsOf } from '@/features/publish/descriptor';
import { useResolvedDescriptor } from '@/features/publish/resolveDescriptor';
import { readMarketDetail, type MarketDetail } from './model';
import { toMailboxError } from '@/features/mailbox/conversations';

/**
 * 更新只提交这六个字段：图片保持原样（丁的契约），标签本轮不编辑。
 * 描述符是发布/编辑共用的，标签与图片字段带着「必填式」校验，
 * 若整份交给编辑表单，提交会在装配前就被判错 —— 所以在这里收窄。
 */
const UPDATE_FIELD_NAMES: readonly string[] = [
  'title',
  'description',
  'price',
  'category',
  'delivery_method',
  'dorm_area',
];

/** 网络类错误才给「重试」；权限与内容类给「返回」 */
const RETRYABLE_KINDS: readonly string[] = ['offline', 'unreachable', 'timeout'];

/**
 * 与消息侧同一口径（`ChatScreen.chatLoadError`）：401/403 权限、404 内容、
 * 其余交给既有分类器。⛔ 不在这里另造一套错误映射（归口在 W-11）。
 */
function toEditError(error: unknown): AppError {
  const status = (error as { status?: number } | null)?.status;
  if (status === 401 || status === 403) return { kind: 'permission' };
  if (status === 404) return { kind: 'content' };
  return toMailboxError(error);
}

export function MarketEditScreen({ itemId }: { itemId: string }): React.ReactElement {
  const { t } = useI18n();
  const router = useRouter();
  const [detail, setDetail] = React.useState<MarketDetail | null>(null);
  const [error, setError] = React.useState<AppError | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);
  const base = React.useMemo(() => buildDescriptor('marketplace', t), [t]);
  const resolved = useResolvedDescriptor(base!, true);
  const editableSections = React.useMemo(
    () =>
      resolved.descriptor.sections
        .map((section) => ({
          ...section,
          fields: section.fields.filter((field) => UPDATE_FIELD_NAMES.includes(field.name)),
        }))
        .filter((section) => section.fields.length > 0),
    [resolved.descriptor]
  );

  React.useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const raw = await getMarketplaceItemDetail(Number(itemId));
        if (active) setDetail(readMarketDetail(raw));
      } catch (caught) {
        if (active) setError(toEditError(caught));
      }
    })();
    return () => {
      active = false;
    };
  }, [itemId, reloadKey]);

  const onErrorAction = (): void => {
    // 描述符取数失败 → 重取描述符；内容/网络失败 → 网络类重取详情，其余返回。
    if (resolved.error) {
      void resolved.retry();
      return;
    }
    if (error && RETRYABLE_KINDS.includes(error.kind)) {
      setError(null);
      setReloadKey((key) => key + 1);
      return;
    }
    router.back();
  };

  if (resolved.loading || (detail === null && error === null)) {
    return (
      <Screen testID="market-edit" titleKey="screen.market.edit">
        <LoadingState variant="skeleton" />
      </Screen>
    );
  }
  if (error || detail === null || resolved.error) {
    return (
      <Screen testID="market-edit" titleKey="screen.market.edit">
        <ErrorState error={error ?? { kind: 'unknown' }} onAction={onErrorAction} />
      </Screen>
    );
  }
  // 非卖家直达：详情已经明确说不能编辑，就不要把表单摆出来让用户填完再失败。
  // 接口没表态（canEdit 缺省）时不拦，交给保存失败的错误分类兜底。
  if (detail.canEdit === false) {
    return (
      <Screen testID="market-edit" titleKey="screen.market.edit">
        <EmptyState
          testID="market-edit-forbidden"
          kind="broken"
          title={t('screen.market.editForbidden.title')}
          description={t('screen.market.editForbidden.body')}
          actionLabel={t('action.back')}
          onAction={() => router.back()}
        />
      </Screen>
    );
  }
  return <MarketEditForm detail={detail} sections={editableSections} />;
}

function MarketEditForm({ detail, sections }: {
  detail: MarketDetail;
  sections: ReturnType<typeof useResolvedDescriptor>['descriptor']['sections'];
}): React.ReactElement {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const fields = React.useMemo(() => fieldsOf({ id: 'marketplace', semantic: 'update', sections } as never), [sections]);
  const initialValues: FormValues = React.useMemo(
    () => ({
      title: detail.title,
      description: detail.description,
      price: String(detail.price),
      category: detail.category ?? '',
      delivery_method: detail.deliveryMethod ?? '',
      dorm_area: detail.dormArea ?? '',
    }),
    [detail]
  );
  const form = useForm({
    formId: `market-edit-${detail.id}`,
    fields,
    initialValues,
    enableDraft: false,
    skipDraftRestore: true,
    onSubmit: async (values) => {
      try {
        await updateMarketplaceItem(detail.id, {
          title: values.title,
          description: values.description,
          price: Number(values.price),
          category: values.category,
          delivery_method: values.delivery_method,
          dorm_area: values.dorm_area,
        });
      } catch (caught) {
        // 保存失败也要分类：否则表单只能显示「未知」，用户不知道是权限还是网络。
        throw toEditError(caught);
      }
    },
  });
  const labels: FormLabels = {
    submit: t('action.save'),
    cancel: t('action.cancel'),
    errorSummaryTitle: t('form.summary.title'),
    leaveTitle: t('form.leave.title'),
    leaveBody: t('form.leave.body'),
    leaveConfirm: t('form.leave.confirm'),
    leaveCancel: t('form.leave.cancel'),
  };
  return (
    <Form
      testID="market-edit-form"
      titleKey="screen.market.edit"
      form={form}
      sections={sections}
      labels={labels}
      semantic="update"
      onCancel={() => router.back()}
      onSettled={() => {
        toast.show({ message: t('screen.market.edited'), tone: 'success' });
        router.back();
      }}
    />
  );
}
