import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { getAdminWishes, setWishStatus } from '@shared/api/admin';
import { useLanguage } from '../../context/LanguageContextState';
import { Toast } from '../../context/toast';
import Badge from '../../components/ui/Badge';

const PAGE_SIZE = 20;
const STATUS_TABS = [['open', '待处理', 'Open'], ['done', '已处理', 'Done'], ['', '全部', 'All']];
const KIND_TABS = [['', '问题和建议', 'All kinds'], ['bug', '反馈问题', 'Bugs'], ['idea', '提建议', 'Ideas']];

function Tabs({ items, value, onChange, isZh }) {
  return (
    <div className="flex flex-wrap gap-1">
      {items.map(([key, zh, en]) => (
        <button
          key={key || 'all'}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={`rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors ${
            value === key ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          {isZh ? zh : en}
        </button>
      ))}
    </div>
  );
}

/** 许愿池：App 用户提交的问题反馈和功能建议 */
export default function WishList() {
  const { lang } = useLanguage();
  const isZh = lang !== 'en';
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('open');
  const [kind, setKind] = useState('');

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['admin', 'wishes', page, status, kind],
    queryFn: () => getAdminWishes({ page, pageSize: PAGE_SIZE, status, kind }),
    staleTime: 15 * 1000,
    refetchOnWindowFocus: false,
  });
  const mark = useMutation({
    mutationFn: ({ id, next }) => setWishStatus(id, next),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'wishes'] }),
    onError: (failure) => Toast.error(failure?.message || (isZh ? '操作失败' : 'Failed')),
  });

  const list = data?.list || [];
  const pick = (set) => (value) => { set(value); setPage(1); };

  return (
    <div>
      <h1 className="text-[20px] font-bold text-slate-900 mb-5">{isZh ? '许愿池' : 'Wishing pool'}</h1>
      <div className="flex flex-wrap gap-x-6 gap-y-2 mb-4">
        <Tabs items={STATUS_TABS} value={status} onChange={pick(setStatus)} isZh={isZh} />
        <Tabs items={KIND_TABS} value={kind} onChange={pick(setKind)} isZh={isZh} />
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16"><Loader2 className="h-7 w-7 animate-spin text-blue-500" /></div>
      ) : isError ? (
        <div className="flex flex-col items-center justify-center py-16 gap-3" role="alert">
          <AlertTriangle className="h-10 w-10 text-amber-500" />
          <p className="text-slate-600 text-sm">{error?.message || (isZh ? '加载失败' : 'Failed to load')}</p>
        </div>
      ) : (
        <>
          <div className="text-[12px] text-slate-400 mb-2">{isZh ? `共 ${data?.total || 0} 条` : `${data?.total || 0} in total`}</div>
          <ul className="space-y-3">
            {list.map((wish) => (
              <li key={wish.id} className="rounded-2xl bg-white border border-slate-100 p-4">
                <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-400">
                  <Badge tone={wish.kind === 'bug' ? 'pending' : 'processing'} size="xs">
                    {wish.kind === 'bug' ? (isZh ? '问题' : 'Bug') : (isZh ? '建议' : 'Idea')}
                  </Badge>
                  <span className="font-medium text-slate-600">{wish.user_name || `#${wish.user_id}`}</span>
                  <span>{new Date(wish.created_at).toLocaleString(isZh ? 'zh-CN' : 'en-GB')}</span>
                  {wish.client ? <span>{wish.client}</span> : null}
                </div>
                <p className="mt-2 text-[14px] leading-6 text-slate-800 whitespace-pre-wrap break-words">{wish.content}</p>
                {wish.images.length ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {wish.images.map((url, index) => (
                      <a key={url} href={url} target="_blank" rel="noreferrer">
                        <img src={url} alt={isZh ? `截图 ${index + 1}` : `Screenshot ${index + 1}`} loading="lazy" className="h-36 rounded-lg border border-slate-100 object-contain" />
                      </a>
                    ))}
                  </div>
                ) : null}
                <button
                  type="button"
                  disabled={mark.isPending}
                  onClick={() => mark.mutate({ id: wish.id, next: wish.status === 'done' ? 'open' : 'done' })}
                  className="mt-3 rounded-lg border border-slate-200 px-3 py-1.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {wish.status === 'done' ? (isZh ? '重新打开' : 'Reopen') : (isZh ? '标记已处理' : 'Mark as done')}
                </button>
              </li>
            ))}
          </ul>
          {list.length === 0 ? <p className="text-center py-10 text-[13px] text-slate-400">{isZh ? '这里还没有内容' : 'Nothing here yet'}</p> : null}
          {page > 1 || data?.hasMore ? (
            <div className="flex items-center justify-center gap-4 mt-4 text-[13px] text-slate-600">
              <button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} aria-label={isZh ? '上一页' : 'Previous'} className="disabled:opacity-30"><ChevronLeft className="h-5 w-5" /></button>
              <span>{page}</span>
              <button type="button" disabled={!data?.hasMore} onClick={() => setPage((value) => value + 1)} aria-label={isZh ? '下一页' : 'Next'} className="disabled:opacity-30"><ChevronRight className="h-5 w-5" /></button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
