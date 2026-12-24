/** 二手详情的卖家卡、点赞、留言（原型 MarketItem，issue 176）。 */
import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import Heart from 'lucide-react-native/icons/heart';

import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { ReportSheet } from '@/components/ui/ReportSheet';
import { Pressable } from '@/components/ui/Pressable';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { useToast } from '@/components/ui/Toast';
import { useTheme } from '@/design-system/theme';
import { classifyAuthFailure, isSessionInvalid } from '@/features/auth/authFailure';
import { useSession } from '@/features/auth/session';
import { useLoginSheet } from '@/features/auth/useLoginSheet';
import { useReport, type ReportReason } from '@/features/reports/useReport';
import { formatMonth } from '@/shared/time';
import { useI18n } from '@/i18n';
import { getUploadUrl } from '../../../../shared/api/config';
import {
  buyerSendMarketplaceMessage, deleteMarketplaceComment, getMarketplaceComments, getMarketplaceItemDetail,
  getMarketplaceMyThreadByItem, postMarketplaceComment, toggleMarketplaceLike,
} from '../../../../shared/api/marketplace';
import { readMarketComments, readMarketSocial, type MarketComment, type MarketSocial } from './social';

const COMMENT_MAX = 500;
const image = (path: string | null) => (path ? getUploadUrl(path) : null);

/** 401 时交给会话层登出；其余只提示失败。 */
function useWriteFailure() {
  const session = useSession();
  const toast = useToast();
  const { t } = useI18n();
  return async (error: unknown) => {
    if (isSessionInvalid(classifyAuthFailure(error))) await session.handleAuthFailure(error);
    else toast.show({ message: t('screen.market.failed'), tone: 'danger' });
  };
}

export function SellerCard({ name, social, onPress }: { name: string; social: MarketSocial; onPress?: () => void }): React.ReactElement {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const meta = [
    social.onSale === null ? '' : t('screen.market.sellerOnSale', { n: social.onSale }),
    social.sold === null ? '' : t('screen.market.sellerSold', { n: social.sold }),
    social.joined === null ? '' : t('screen.market.sellerJoined', { date: formatMonth(social.joined, locale) }),
  ].filter(Boolean).join(' · ');
  const card = <Surface testID="market-seller-card" rounded="radius_large" padding="space_3">
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_3') }}>
      <Avatar size="space_8" uri={image(social.sellerAvatar)} fallbackText={name} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text role="label" emphasis="strong" numberOfLines={1}>{name}</Text>
        {meta ? <Text role="caption" colorToken="text-secondary">{meta}</Text> : null}
      </View>
    </View>
  </Surface>;
  return onPress
    ? <Pressable testID="market-seller-open" accessibilityLabel={name} contentAlign="stretch" onPress={onPress}>{card}</Pressable>
    : card;
}

/** 底部操作栏里的「私信卖家」：返回按钮和写第一句的输入区两块，由页面摆放。 */
export function useSellerContact(itemId: number | null): { button: React.ReactNode; composer: React.ReactNode } {
  const theme = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const session = useSession();
  const login = useLoginSheet();
  const failed = useWriteFailure();
  const [composing, setComposing] = React.useState(false);
  const [draft, setDraft] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const lock = React.useRef(false);
  const openThread = (id: number) => router.push({ pathname: '/me/chat/[threadId]', params: { threadId: String(id) } } as never);
  // 有会话直接进；没有就先写第一句
  const contact = async () => {
    if (lock.current || itemId === null) return;
    lock.current = true; setBusy(true);
    try {
      const thread = (await getMarketplaceMyThreadByItem(itemId)) as { id?: unknown } | null;
      if (typeof thread?.id === 'number') openThread(thread.id); else setComposing(true);
    } catch (error) { await failed(error); }
    finally { lock.current = false; setBusy(false); }
  };
  const send = async () => {
    const content = draft.trim();
    if (!content || lock.current || itemId === null) return;
    lock.current = true; setBusy(true);
    try {
      const result = (await buyerSendMarketplaceMessage(itemId, content)) as { thread_id?: unknown } | null;
      setDraft(''); setComposing(false);
      if (typeof result?.thread_id === 'number') openThread(result.thread_id);
    } catch (error) { await failed(error); }
    finally { lock.current = false; setBusy(false); }
  };
  return {
    button: composing ? null : <Button testID="market-contact" variant="primary" fullWidth loading={busy} label={t('screen.market.chat')}
      onPress={() => { if (session.isSignedIn) void contact(); else login.ask('auth.sheet.chat', () => setComposing(true)); }} />,
    composer: <>
      {login.sheet}
      {composing ? <View style={{ gap: theme.space('space_2') }}>
        <Input testID="market-contact-input" label={t('screen.market.contact')} value={draft} onChangeText={setDraft} maxLength={COMMENT_MAX} />
        <Button testID="market-contact-send" label={t('screen.market.send')} loading={busy} disabled={!draft.trim()} onPress={() => void send()} />
      </View> : null}
    </>,
  };
}

export function MarketLike({ itemId, social }: { itemId: number; social: MarketSocial }): React.ReactElement | null {
  const { t } = useI18n();
  const session = useSession();
  const login = useLoginSheet();
  const failed = useWriteFailure();
  const [state, setState] = React.useState({ liked: social.liked, count: social.likesCount });
  const lock = React.useRef(false);
  const Filled = React.useCallback((props: React.ComponentProps<typeof Heart>) => <Heart {...props} fill={state.liked ? props.color : 'none'} />, [state.liked]);
  // 后端没有点赞表时不画
  if (social.likesCount === null) return null;
  const apply = async () => {
    const result = (await toggleMarketplaceLike(itemId)) as { liked?: unknown; likes_count?: unknown } | null;
    if (typeof result?.liked !== 'boolean') throw new Error('Invalid like response');
    setState({ liked: result.liked, count: typeof result.likes_count === 'number' ? result.likes_count : null });
  };
  const toggle = async () => {
    if (lock.current) return;
    lock.current = true;
    try { await apply(); } catch (error) { await failed(error); }
    finally { lock.current = false; }
  };
  // 接口是开关语义：登录后先按本人身份查一次，没赞过才补
  const likeAfterLogin = async () => {
    try {
      const current = readMarketSocial(await getMarketplaceItemDetail(itemId));
      if (current.liked) setState({ liked: true, count: current.likesCount }); else await apply();
    } catch { /* 按服务端状态显示，用户可再点 */ }
  };
  return <View style={{ flexDirection: 'row', alignItems: 'center' }}>
    {login.sheet}
    <IconButton testID="market-like" Icon={Filled} accessibilityLabel={t('screen.campus.read.like')}
      onPress={() => { if (session.isSignedIn) void toggle(); else login.ask('auth.sheet.like', () => void likeAfterLogin()); }} />
    <Text testID="market-like-count" role="caption" colorToken="text-secondary">{state.count === null ? '' : String(state.count)}</Text>
  </View>;
}

const REASON_KEYS = {
  spam: 'screen.campus.report.spam', fraud: 'screen.campus.report.fraud', abuse: 'screen.campus.report.abuse',
  nsfw: 'screen.campus.report.nsfw', trolling: 'screen.campus.report.trolling', privacy: 'screen.campus.report.privacy',
  illegal_trade: 'screen.campus.report.illegal_trade', other: 'screen.campus.report.other',
} as const;

export function MarketComments({ itemId }: { itemId: number }): React.ReactElement | null {
  const theme = useTheme();
  const { t } = useI18n();
  const toast = useToast();
  const session = useSession();
  const login = useLoginSheet();
  const failed = useWriteFailure();
  const [rows, setRows] = React.useState<readonly MarketComment[] | null>(null);
  const [draft, setDraft] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const lock = React.useRef(false);
  const load = React.useCallback(async () => {
    try { setRows(readMarketComments(await getMarketplaceComments(itemId))); }
    // 旧后端没有这个接口：整块不画
    catch { setRows(null); }
  }, [itemId]);
  React.useEffect(() => { void load(); }, [load, session.isSignedIn]);

  const [reporting, setReporting] = React.useState<number | null>(null);
  const [reason, setReason] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState('');
  const report = useReport(reporting === null ? null : { id: reporting, type: 'marketplace_comment' }, session.isSignedIn, session.handleAuthFailure);
  const closeReport = () => { setReporting(null); setReason(null); setDetail(''); };
  React.useEffect(() => {
    if (report.state !== 'success') return;
    closeReport();
    toast.show({ message: t('screen.campus.report.success'), tone: 'success' });
  }, [report.state, t, toast]);

  if (rows === null) return null;

  const send = async () => {
    const content = draft.trim();
    if (!content || lock.current) return;
    if (!session.isSignedIn) { login.ask('auth.sheet.comment'); return; }
    lock.current = true; setBusy(true);
    try { await postMarketplaceComment(itemId, content); setDraft(''); await load(); }
    catch (error) { await failed(error); }
    finally { lock.current = false; setBusy(false); }
  };
  const remove = async (id: number) => {
    if (lock.current) return;
    lock.current = true;
    try { await deleteMarketplaceComment(id); await load(); }
    catch (error) { await failed(error); }
    finally { lock.current = false; }
  };

  return <View testID="market-comments" style={{ gap: theme.space('space_3') }}>
    {login.sheet}
    <Text role="headline" emphasis="strong">{t('screen.market.comments', { n: rows.length })}</Text>
    {rows.map((comment) => <View key={comment.id} testID={`market-comment-${comment.id}`} style={{ flexDirection: 'row', gap: theme.space('space_2') }}>
      <Avatar size="space_8" uri={image(comment.avatar)} fallbackText={comment.name ?? undefined} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space('space_1') }}>
          <Text role="caption" emphasis="strong">{comment.name ?? t('screen.campus.read.author')}</Text>
          {comment.isSeller ? <Badge text={t('screen.market.seller')} tone="brand" /> : null}
        </View>
        <Text role="body">{comment.content}</Text>
      </View>
      {comment.canDelete
        ? <Button testID={`market-comment-${comment.id}-delete`} variant="link" size="small" label={t('screen.campus.read.delete')} onPress={() => void remove(comment.id)} />
        : <Button testID={`market-comment-${comment.id}-report`} variant="link" size="small" label={t('screen.campus.read.report')}
            onPress={() => { if (session.isSignedIn) setReporting(comment.id); else login.ask('auth.sheet.comment'); }} />}
    </View>)}
    {/* 输入框与发送同一行 */}
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: theme.space('space_2') }}>
      <View style={{ flex: 1 }}>
        <Input testID="market-comment-input" label={t('screen.market.commentPlaceholder')} value={draft} onChangeText={setDraft} maxLength={COMMENT_MAX} />
      </View>
      <Button testID="market-comment-send" variant="secondary" size="small" loading={busy} disabled={!draft.trim()} label={t('screen.market.send')} onPress={() => void send()} />
    </View>
    <ReportSheet maxDetailLength={1000} visible={reporting !== null} reasons={(Object.keys(REASON_KEYS) as (keyof typeof REASON_KEYS)[]).map((value) => ({ value, label: t(REASON_KEYS[value]) }))}
      reason={reason} detail={detail} onReason={setReason} onDetail={setDetail} busy={report.state === 'sending'}
      onSubmit={() => { if (reason) void report.submit(reason as ReportReason, detail); }} onCancel={closeReport}
      message={['failed', 'denied', 'invalid', 'login'].includes(report.state) ? t('screen.campus.report.failed') : undefined}
      labels={{ title: t('screen.campus.read.report'), reason: t('screen.campus.report.reason'), detail: t('screen.campus.report.detail'), submit: t('screen.campus.read.report'), cancel: t('action.cancel') }} />
  </View>;
}
