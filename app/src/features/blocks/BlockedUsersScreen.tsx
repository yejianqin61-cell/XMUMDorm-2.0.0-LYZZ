/** 已屏蔽用户（issue 211，BL-02）。游标分页；解除失败保留该行。 */
import { formatWhen } from '@/shared/time';
import * as React from 'react';
import { useRouter } from 'expo-router';

import { Button } from '@/components/ui/Button';
import { ListItem } from '@/components/ui/ListItem';
import { ListScreen, useListPagination } from '@/components/ui/ListScreen';
import { Screen } from '@/components/ui/Screen';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n';
import type { AppError } from '@/i18n/errors';
import { useSession } from '@/features/auth/session';
import { getQueryClient } from '@/shared/queryClient';
import { getBlockedUsers, unblockUser } from '../../../../shared/api/users';

type Row = { id: number; nickname: string | null; username: string | null; blocked_at: string };

export function BlockedUsersScreen(): React.ReactElement {
  const { t, locale } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const { isSignedIn, handleAuthFailure } = useSession();
  const [rows, setRows] = React.useState<readonly Row[]>([]);
  const cursor = React.useRef<string | null>(null);
  const pending = React.useRef(new Set<number>());
  const { pagination, dispatch } = useListPagination({ scope: { primaryTab: 'me', secondaryTab: 'blocks' } });

  const load = React.useCallback(
    async (mode: 'refresh' | 'append') => {
      if (mode === 'append' && !cursor.current) return;
      dispatch({ type: mode === 'refresh' ? 'refresh:start' : 'append:start' });
      try {
        const data = await getBlockedUsers(mode === 'append' ? { cursor: cursor.current } : {});
        if (!Array.isArray(data?.list)) throw new Error('Invalid block list');
        cursor.current = data.nextCursor ?? null;
        setRows((previous) => (mode === 'refresh' ? data.list : [...previous, ...data.list]));
        dispatch({ type: mode === 'refresh' ? 'refresh:success' : 'append:success', hasMore: data.hasMore === true });
      } catch (error) {
        const appError: AppError = await handleAuthFailure(error);
        dispatch({ type: mode === 'refresh' ? 'refresh:failure' : 'append:failure', error: appError });
      }
    },
    [dispatch, handleAuthFailure]
  );

  React.useEffect(() => {
    if (isSignedIn) void load('refresh');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSignedIn]);

  const unblock = async (id: number): Promise<void> => {
    if (pending.current.has(id)) return;
    pending.current.add(id);
    try {
      await unblockUser(id);
      getQueryClient().removeQueries();
      setRows((previous) => previous.filter((row) => row.id !== id));
    } catch (error) {
      await handleAuthFailure(error);
      toast.show({ message: t('me.block.unblockFailed'), tone: 'danger' });
    } finally {
      pending.current.delete(id);
    }
  };

  if (!isSignedIn) {
    return (
      <Screen testID="screen-me-blocks" titleKey="me.block.list.title" bottomMode="none">
        <Button testID="blocks-login" label={t('auth.login')} variant="primary" onPress={() => router.push('/login')} />
      </Screen>
    );
  }

  return (
    <Screen testID="screen-me-blocks" titleKey="me.block.list.title" bottomMode="none">
      <ListScreen
        testID="blocks-list"
        data={rows}
        keyExtractor={(row) => String(row.id)}
        pagination={pagination}
        onRefresh={() => void load('refresh')}
        onEndReached={() => void load('append')}
        onRetryRefresh={() => void load('refresh')}
        labels={{
          empty: {
            kind: 'firstRun',
            title: t('me.block.list.empty'),
            description: t('me.block.list.empty.description'),
            actionLabel: t('action.refresh'),
            onAction: () => void load('refresh'),
          },
          errorActionLabel: t('action.retry'),
          retryLabel: t('action.retry'),
          endLabel: t('screen.list.end'),
        }}
        renderItem={(row) => (
          <ListItem
            testID={`block-row-${row.id}`}
            title={row.nickname || row.username || String(row.id)}
            subtitle={t('me.block.list.since', { date: formatWhen(row.blocked_at, locale, { dateOnly: true }) })}
            trailing={<Button testID={`unblock-${row.id}`} label={t('me.block.unblock')} variant="secondary" size="small" onPress={() => void unblock(row.id)} />}
          />
        )}
      />
    </Screen>
  );
}
