/** 社团几个页面共用的小件：失败提示、分类文案、id 解析 */
import * as React from 'react';

import { InlineNotice } from '@/components/ui/InlineNotice';
import { useI18n, type MessageKey } from '@/i18n';
import { DetailScreen } from '@/proto/P3';
import { toAppError } from '@/i18n/toAppError';
import type { AppError } from '@/i18n/errors';
import type { ClubCategory } from './model';
import type { ClubFollowState } from './useClubFollow';
import type { ClubLikeState } from './useClubLike';
import type { ClubActivityRegistrationState } from './useClubActivityRegistration';

export function asPositiveId(value: string): number | null {
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}

export const appError = (error: unknown): AppError => toAppError(error);

export type ClubActionNoticeState = ClubFollowState | ClubLikeState | ClubActivityRegistrationState;

export function ClubActionNotice({ state, testID, onLogin }: { state: ClubActionNoticeState; testID: string; onLogin: () => void }): React.ReactElement | null {
  const { t } = useI18n();
  if (state === 'login') {
    return <InlineNotice testID={testID} tone="info" message={t('clubs.notice.login')} actionLabel={t('action.login')} onAction={onLogin} />;
  }
  if (state === 'denied') return <InlineNotice testID={testID} tone="danger" message={t('clubs.notice.denied')} />;
  if (state === 'failed') return <InlineNotice testID={testID} tone="danger" message={t('clubs.notice.failed')} />;
  return null;
}

export const CATEGORY_LABELS: Record<ClubCategory, MessageKey> = {
  music: 'clubs.category.music',
  tech: 'clubs.category.tech',
  culture: 'clubs.category.culture',
  sport: 'clubs.category.sport',
  art: 'clubs.category.art',
};

export function detailLabels(t: ReturnType<typeof useI18n>['t']) {
  return {
    back: t('action.back'),
    like: t('square.guides.like'),
    favorite: t('action.save'),
    comment: t('square.guides.comments'),
    report: t('square.guides.more'),
    countPlaceholder: '—',
    anonymous: t('screen.campus.read.anonymous'),
    comments: {
      anonymous: t('screen.campus.read.anonymous'), deleteLabel: t('square.guides.delete'), replyLabel: t('square.guides.reply'),
      likeLabel: t('square.guides.like'), moreReplies: (count: number) => String(count), collapse: t('square.guides.collapse'),
    },
    commentsEnd: t('screen.list.end'), commentsRetry: t('action.retry'),
  };
}

export function ClubDetailState({
  loading,
  error,
  onRetry,
  onBack,
  testID,
}: {
  loading: boolean;
  error: AppError | null;
  onRetry: () => void;
  onBack: () => void;
  testID: string;
}): React.ReactElement | null {
  const { t } = useI18n();
  return (
    <DetailScreen
      testID={testID}
      title={t('clubs.title')}
      author={{ kind: 'named', name: t('clubs.title') }}
      interactions={{}}
      onBack={onBack}
      onRetry={onRetry}
      state={loading ? 'loading' : error?.kind === 'content' ? 'empty' : 'error'}
      error={error}
      empty={{ kind: 'noResult', title: t('clubs.unavailable'), actionLabel: t('clubs.back'), onAction: onBack }}
      labels={detailLabels(t)}
    />
  );
}
