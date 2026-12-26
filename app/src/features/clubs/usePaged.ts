import * as React from 'react';

import { useListPagination } from '@/components/ui/ListScreen';
import { appError } from './shared';

/** 分页列表：`deps` 一变就从第一页重取；迟到的旧响应丢弃。 */
export function usePaged<T extends { id: number }>(
  fetchPage: (page: number) => Promise<{ rows: readonly T[]; hasMore: boolean }>,
  keyOf: (row: T) => string = (row) => String(row.id),
) {
  const { pagination, dispatch } = useListPagination({ initial: { hasMore: true } });
  const [rows, setRows] = React.useState<readonly T[]>([]);
  const page = React.useRef(0);
  const pending = React.useRef(false);
  const generation = React.useRef(0);
  const fetchRef = React.useRef(fetchPage);
  fetchRef.current = fetchPage;
  const keyRef = React.useRef(keyOf);
  keyRef.current = keyOf;
  const hasMore = React.useRef(true);
  hasMore.current = pagination.hasMore;

  const load = React.useCallback(async (mode: 'refresh' | 'append') => {
    if (mode === 'append' && (pending.current || !hasMore.current)) return;
    const issue = ++generation.current;
    pending.current = true;
    const nextPage = mode === 'refresh' ? 1 : page.current + 1;
    dispatch({ type: mode === 'refresh' ? 'refresh:start' : 'append:start' });
    try {
      const data = await fetchRef.current(nextPage);
      if (issue !== generation.current) return;
      page.current = nextPage;
      setRows((current) => (mode === 'refresh' ? data.rows : [...new Map([...current, ...data.rows].map((row) => [keyRef.current(row), row])).values()]));
      dispatch({ type: mode === 'refresh' ? 'refresh:success' : 'append:success', hasMore: data.hasMore });
    } catch (error) {
      if (issue === generation.current) dispatch({ type: mode === 'refresh' ? 'refresh:failure' : 'append:failure', error: appError(error) });
    } finally {
      if (issue === generation.current) pending.current = false;
    }
  }, [dispatch]);

  return {
    rows,
    pagination,
    refresh: React.useCallback(() => void load('refresh'), [load]),
    append: React.useCallback(() => void load('append'), [load]),
  };
}
