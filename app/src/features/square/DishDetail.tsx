/**
 * `S-10` 菜品详情 / Dish（父 `S-09`，原型 `P3`）
 *
 * 页面清单给的接口：`/products/:id`、`/products/:id/reviews`（≤50/页）、`/products/:id/favorite`
 *   ⚠️ 第二个实际是 **`/products/:productId/comments`**（README §7-4）——
 *      而且 **`/products/:id` 本身就返回第一页评论**（`routes/canteen.js:1238`）
 *      → 进详情页**只需一次请求**，翻页才打第二个接口。
 *
 * ⚠️ **评分不是星星**（README §7-13）：评论的 `rating` 是**五档中文枚举**
 *    （`RATING_ENUM`，`routes/canteen.js:37`），权重 `10/7/4/1/−1` 由服务端算综合分。
 *    → 页面**画档位标签**（`Text` + `canteen.rating.*` 词条），⛔ 不用 `StarRating`
 *      （1–5 星在这里没有对应字段，画星星等于**编一个不存在的数据**）。
 *
 * ⚠️ **评论是匿名的**（宪法 4.1.1 匿名投影）：服务端只对**商家回复**回填昵称/头像，
 *    普通评论两者恒为 `null` → 界面显示"匿名"，⛔ 不编昵称、不显示灰头像。
 *
 */

import { useLoginSheet } from '@/features/auth/useLoginSheet';
import MessageCircle from 'lucide-react-native/icons/message-circle';
import * as React from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { useTheme } from '@/design-system/theme';
import { useI18n } from '@/i18n';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingState } from '@/components/ui/LoadingState';
import { mediaGridColumns } from '@/components/ui/MediaGrid';
import { Screen } from '@/components/ui/Screen';
import { useMailboxBadge } from '@/features/mailbox/useUnread';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { getProduct, getProductCommentsRaw } from '../../../../shared/api/canteen';
import {
  commentPageParams,
  mergeCommentPages,
  normalizeCommentPage,
  normalizeProductDetail,
  type CanteenComment,
  type CanteenProductDetail,
} from './canteen';
import { useCanteenResource, toResourceError } from './useCanteenResource';
import type { AppError } from '@/i18n/errors';
import { canteenCacheKey } from './canteen';
import { OfflineBanner } from '@/components/ui/OfflineBanner';
import { canteenRevision } from './canteenCache';
import { CanteenMedia } from './CanteenMedia';
import { sharedFor } from '@/components/ui/SharedImage';
import { ReviewScreen } from './ReviewScreen';
import { ListScreen } from '@/components/ui/ListScreen';
import { DishCommentThread, NO_THREAD, threadsOf } from './DishCommentThread';
import { useSession } from '@/features/auth/session';
import { timetableIdentity } from '@/features/tools/cacheIdentity';
import { DishActions, DishReviewButton } from './DishActions';

/** 翻页追加的评论（首屏那一页由详情接口给） */
type ExtraComments = {
  list: readonly CanteenComment[];
  /** 已取到第几页（首屏是 `comments.page`） */
  page: number;
  hasMore: boolean;
};

const NO_EXTRA: ExtraComments = { list: [], page: 0, hasMore: false };

function DishImages({ images, name, sharedTag }: { images: readonly string[]; name: string; sharedTag: string }): React.ReactElement {
  const theme = useTheme();
  if (images.length === 0) return <CanteenMedia testID="dish-images" uri={null} name={name}
    style={{ width: '100%', height: undefined, aspectRatio: 16 / 9 }} />;
  const columns = mediaGridColumns(images.length);
  const rows = Math.ceil(images.length / columns);
  return <View testID="dish-images" style={{ gap: theme.space('space_1') }}>
    {Array.from({ length: rows }, (_, row) => <View key={row} style={{ flexDirection: 'row', gap: theme.space('space_1') }}>
      {Array.from({ length: columns }, (_, column) => {
        const index = row * columns + column;
        return index < images.length ? <CanteenMedia key={index} uri={images[index]} name={name} sharedTag={index === 0 ? sharedTag : undefined}
          testID={`dish-images-${index}`} style={{ flex: 1, width: undefined, height: undefined, aspectRatio: 1 }} />
          : <View key={index} style={{ flex: 1 }} />;
      })}
    </View>)}
  </View>;
}

export function DishDetail(): React.ReactElement {
  const badge = useMailboxBadge();
  const router = useRouter();
  const session = useSession();
  const login = useLoginSheet();
  const owner = timetableIdentity().epoch;
  const [reply, setReply] = React.useState<{ productId: number; parentId: number; owner: number } | null>(null);
  const params = useLocalSearchParams<{ id?: string }>();
  const { t } = useI18n();
  const theme = useTheme();

  const productId = Number(params.id);
  const validId = Number.isInteger(productId) && productId > 0;

  const detail = useCanteenResource<CanteenProductDetail>(
    () => (validId ? getProduct(productId) : Promise.resolve(null)),
    normalizeProductDetail,
    [productId, validId],
    { key: canteenCacheKey('product', productId), ttlMs: 60000 }
  );

  const [extra, setExtra] = React.useState<ExtraComments>(NO_EXTRA);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [moreError, setMoreError] = React.useState<AppError | null>(null);
  const pagingVersion = React.useRef(0);
  const pagingBusy = React.useRef(false);

  // 换菜品要清掉上一道菜的追加页（否则会把两道菜的评论混在一起）
  React.useEffect(() => {
    pagingVersion.current += 1;
    pagingBusy.current = false;
    setLoadingMore(false);
    setMoreError(null);
    setExtra(NO_EXTRA);
    return () => { pagingVersion.current += 1; pagingBusy.current = false; };
  }, [productId, detail.data]);

  // 数据没到时先用列表带来的图，转场才接得上
  const opened = sharedFor(`dish-${productId}`);
  const heroImages = detail.data?.product.images ?? (detail.loading ? opened.uris : []);
  const firstPage = detail.data?.comments ?? null;
  const comments = React.useMemo(
    () => mergeCommentPages(firstPage?.list ?? [], extra.list),
    [firstPage, extra.list]
  );

  /** 还能不能翻：首屏说还有、且还没翻过 → 能；翻过之后听最后一页的 */
  const canLoadMore = firstPage !== null && (extra.page === 0 ? firstPage.hasMore : extra.hasMore);

  const loadMore = async (): Promise<void> => {
    if (firstPage === null || pagingBusy.current) return;
    pagingBusy.current = true;
    setLoadingMore(true);
    setMoreError(null);
    const version = canteenRevision();
    const request = pagingVersion.current;
    const active = () => request === pagingVersion.current && version === canteenRevision();
    try {
      const nextPage = (extra.page === 0 ? firstPage.page : extra.page) + 1;
      const { page, pageSize } = commentPageParams(nextPage, firstPage.pageSize || 10);
      const raw = await getProductCommentsRaw(productId, { page, pageSize });
      const parsed = normalizeCommentPage(raw);
      if (parsed === null) throw { kind: 'unknown' };
      if (active()) {
        // ⚠️ 合并时**按 id 去重**：`created_at ASC` 的列表在有新评论时会整体后移
        setExtra({ list: mergeCommentPages(extra.list, parsed.list), page: parsed.page, hasMore: parsed.hasMore });
      }
    } catch (error) {
      if (active()) setMoreError(toResourceError(error));
    } finally {
      if (request === pagingVersion.current) { pagingBusy.current = false; setLoadingMore(false); }
    }
  };

  if (reply && reply.productId === productId && reply.owner === owner && comments.some((comment) => comment.id === reply.parentId && comment.parentId === null)) return <ReviewScreen productId={productId} parentId={reply.parentId} titleKey="screen.campus.read.reply" onCancel={() => setReply(null)} onSettled={() => setReply(null)} />;

  return (
    <Screen
      testID="screen-dish"
      titleKey="canteen.dishTitle"
      bottomMode="own"
      {...badge}
    >
      {/* 点评用回收列表（issue 167）：页头是菜品信息，每条根评论连同回复是一项。
          没有评论时放一个空项，避免列表骨架另画一个空态 */}
      <ListScreen<readonly CanteenComment[]>
        testID="dish"
        data={detail.data !== null && comments.length > 0 ? threadsOf(comments) : [NO_THREAD]}
        keyExtractor={(thread) => String(thread[0]?.id ?? 'none')}
        pagination={{ refresh: 'idle', append: 'idle', error: null, errorScope: null, hasMore: true }}
        onRefresh={detail.reload}
        onEndReached={() => undefined}
        labels={{ empty: { kind: 'firstRun', icon: MessageCircle, title: t('canteen.noComments') } }}
        contentStyle={{ padding: theme.space('space_4'), paddingBottom: theme.space('space_12') * 2 }}
        renderItem={(thread) => (thread.length === 0 ? null : (
          <View style={{ paddingBottom: theme.space('space_3') }}>
            <DishCommentThread comments={thread} isSignedIn={session.status === 'signedIn'} onReply={(parentId) => {
                const canReply = comments.some((comment) => comment.id === parentId && comment.parentId === null);
                if (session.status !== 'signedIn') {
                  // 登录后身份号会变，续做时现取
                  login.ask('auth.sheet.reply', canReply ? () => setReply({ productId, parentId, owner: timetableIdentity().epoch }) : undefined);
                  return;
                }
                if (canReply) setReply({ productId, parentId, owner });
              }} />
          </View>
        ))}
        listHeader={<View style={{ gap: theme.space('space_4'), paddingBottom: theme.space('space_4') }}>
        {detail.stale ? <OfflineBanner testID="dish-stale" variant="stale" message={t('canteen.cache.stale')} actionLabel={t('action.refresh')} onAction={detail.reload} /> : null}
        {heroImages.length > 0 ? <DishImages key="images" images={heroImages} name={detail.data?.product.name ?? opened.name} sharedTag={`dish-${productId}`} /> : null}
        {detail.loading && detail.data === null ? (
          <LoadingState testID="dish-loading" />
        ) : detail.error !== null && detail.data === null ? (
          <ErrorState testID="dish-error" error={detail.error} onAction={detail.reload} />
        ) : detail.data === null ? (
          <EmptyState
            testID="dish-missing"
            kind="noResult"
            title={t('canteen.dishMissing')}
            actionLabel={t('action.back')}
            onAction={() => router.back()}
          />
        ) : (
          <>
            {heroImages.length === 0 ? <DishImages images={[]} name={detail.data.product.name} sharedTag="" /> : null}

            <DishActions productId={productId}>
            <View style={{ gap: theme.space('space_2') }}>
              <Text role="title" emphasis="strong" colorToken="text-primary">
                {detail.data.product.name}
              </Text>
              {detail.data.product.description ? (
                <Text role="body" colorToken="text-secondary">
                  {detail.data.product.description}
                </Text>
              ) : null}
            </View>
            </DishActions>

            {/* 指标：**每一项都可能没有**（G17）→ 逐项判断，⛔ 不用 0 冒充"没有" */}
            <Surface rounded="radius_medium" bordered="subtle" padding="space_3">
              <View style={{ flexDirection: 'row', gap: theme.space('space_4') }}>
                <View>
                  <Text role="caption" colorToken="text-muted">
                    {t('canteen.price')}
                  </Text>
                  <Text role="label" emphasis="strong" colorToken="text-primary" testID="dish-price">
                    {detail.data.product.price === null
                      ? t('canteen.valueNone')
                      : t('canteen.priceValue', { price: detail.data.product.price })}
                  </Text>
                </View>
                <View>
                  <Text role="caption" colorToken="text-muted">
                    {t('canteen.scoreLabel')}
                  </Text>
                  <Text role="label" emphasis="strong" colorToken="text-primary" testID="dish-score">
                    {detail.data.product.score === null
                      ? t('canteen.scoreNone')
                      : t('canteen.score', { score: detail.data.product.score })}
                  </Text>
                </View>
                <View>
                  <Text role="caption" colorToken="text-muted">
                    {t('canteen.reviews')}
                  </Text>
                  <Text
                    role="label"
                    emphasis="strong"
                    colorToken="text-primary"
                    testID="dish-review-count"
                  >
                    {detail.data.product.reviewCount === null
                      ? t('canteen.valueNone')
                      : t('canteen.reviewCount', { n: detail.data.product.reviewCount })}
                  </Text>
                </View>
              </View>
            </Surface>

            {login.sheet}
            <SectionHeader title={t('canteen.comments')} />
            {comments.length === 0 ? (
              <Text role="caption" colorToken="text-muted" testID="dish-no-comments">
                {t('canteen.noComments')}
              </Text>
            ) : null}
          </>
        )}
        </View>}
        listFooter={detail.data === null ? null : <View style={{ gap: theme.space('space_3') }}>
            {moreError ? <ErrorState testID="dish-comments-error" error={moreError} onAction={() => void loadMore()} /> : null}
            {canLoadMore ? (
              <Button
                testID="dish-load-more"
                label={t('canteen.loadMore')}
                variant="ghost"
                loading={loadingMore}
                onPress={() => {
                  void loadMore();
                }}
              />
            ) : null}
        </View>}
      />
      {detail.data ? <DishReviewButton productId={productId} /> : null}
    </Screen>
  );
}
