/**
 * 屏蔽确认（issue 211，BL-01 / BL-03）。各内容页共用：`ask()` 打开确认框，`dialog` 放进页面。
 * 成功后清掉列表缓存并回调，让当前内容立即消失。重复屏蔽由服务端幂等处理。
 */
import * as React from 'react';

import { AlertDialog } from '@/components/ui/AlertDialog';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n';
import { useSession } from '@/features/auth/session';
import { getQueryClient } from '@/shared/queryClient';
import { blockUser } from '../../../../shared/api/users';

export function useBlockUser(userId: number | null | undefined, name: string, onBlocked: () => void) {
  const { t } = useI18n();
  const toast = useToast();
  const { handleAuthFailure } = useSession();
  const [open, setOpen] = React.useState(false);
  const busy = React.useRef(false);

  const confirm = async (): Promise<void> => {
    if (!userId || busy.current) return;
    busy.current = true;
    setOpen(false);
    try {
      await blockUser(userId);
      getQueryClient().removeQueries();
      toast.show({ message: t('me.block.done'), tone: 'success' });
      onBlocked();
    } catch (error) {
      const { status, body } = (error ?? {}) as { status?: number; body?: { message?: string } | null };
      if (status === 400 && body?.message) toast.show({ message: body.message, tone: 'danger' });
      else {
        await handleAuthFailure(error);
        toast.show({ message: t('me.block.failed'), tone: 'danger' });
      }
    } finally {
      busy.current = false;
    }
  };

  const dialog = (
    <AlertDialog
      testID="block-dialog"
      visible={open}
      variant="danger"
      title={t('me.block.confirm.title', { name })}
      body={t('me.block.confirm.body')}
      confirmLabel={t('me.block.action')}
      cancelLabel={t('action.cancel')}
      onCancel={() => setOpen(false)}
      onConfirm={() => void confirm()}
    />
  );
  return { ask: () => setOpen(true), dialog };
}
