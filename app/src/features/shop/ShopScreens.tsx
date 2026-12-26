/**
 * 校园商城浏览（SH-01…03，issue 236）：店铺列表、店铺首页（左侧分类 + 商品 + 搜索）、商品详情。
 * 游客可看；加购、购物车与下单需登录（issue 237）。
 */
import * as React from 'react';
import StoreIcon from 'lucide-react-native/icons/store';
import { ScrollView, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import Plus from 'lucide-react-native/icons/plus';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { ListItem } from '@/components/ui/ListItem';
import { ListScreen } from '@/components/ui/ListScreen';
import { LoadingState } from '@/components/ui/LoadingState';
import { Pressable } from '@/components/ui/Pressable';
import { Screen } from '@/components/ui/Screen';
import { SearchField } from '@/components/ui/SearchField';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/design-system/theme';
import { CanteenMedia } from '@/features/square/CanteenMedia';
import { useCanteenResource } from '@/features/square/useCanteenResource';
import { useI18n } from '@/i18n';
import { createShopApi, shopApi } from '../../../../shared/api/shop';
import { SHOP_CATEGORIES } from '../../../../shared/constants/shop';
import { money } from '../../../../shared/utils/shop';
import { AddToCart } from './AddToCart';
import { CartBar } from './CartBar';
import { useAddToCart } from './useAddToCart';
import { closedMessage, matches, pick, readCatalog, readStores, type Catalog, type Product, type Store } from './data';

type CategoryKey = keyof typeof SHOP_CATEGORIES;

const useCatalog = (slug: string) =>
  useCanteenResource<Catalog>(() => createShopApi(slug).catalog(), readCatalog, [slug]);

export function ShopStoresScreen(): React.ReactElement {
  const { t, locale } = useI18n();
  const router = useRouter();
  const stores = useCanteenResource<readonly Store[]>(() => shopApi.merchants(), readStores, []);
  // 只有一家店就直接进去
  const only = stores.data?.length === 1 ? stores.data[0]!.slug : null;
  React.useEffect(() => { if (only) router.replace(`/shop/${only}` as never); }, [only, router]);
  return <Screen testID="screen-shop" titleKey="shop.title" bottomMode="own"
    topBarActions={<Button testID="shop-all-orders" variant="link" size="small" label={t('shop.orders')} onPress={() => router.push('/shop/my-orders' as never)} />}>
    <ListScreen<Store> testID="shop-stores" data={stores.data ?? []} keyExtractor={(store) => String(store.id)}
      pagination={{ refresh: stores.loading ? 'loading' : stores.error ? 'error' : 'idle', append: 'idle', error: stores.error, errorScope: stores.error ? 'refresh' : null, hasMore: false }}
      onRefresh={stores.reload} onEndReached={() => undefined}
      labels={{ empty: { kind: 'firstRun', icon: StoreIcon, title: t('shop.noStores') } }}
      renderItem={(store) => <ListItem testID={`shop-store-${store.slug}`} title={pick(locale, store.nameZh, store.nameEn)}
        onPress={() => router.push(`/shop/${store.slug}` as never)} />} />
  </Screen>;
}

export function ShopStoreScreen({ slug }: { slug: string }): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const catalog = useCatalog(slug);
  const [chosen, setChosen] = React.useState<CategoryKey | null>(null);
  const [query, setQuery] = React.useState('');
  const offsets = React.useRef<Record<string, number>>({});
  const [cartVersion, setCartVersion] = React.useState(0);
  const quick = useAddToCart(slug, () => setCartVersion((value) => value + 1));
  // 从购物车 / 结账回来时数量可能变了
  if (typeof useFocusEffect === 'function') {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useFocusEffect(React.useCallback(() => { setCartVersion((value) => value + 1); }, []));
  }
  const searching = query.trim().length > 0;
  const data = catalog.data;
  // 空分类不显示；默认停在第一个有货的分类
  const categories = (Object.keys(SHOP_CATEGORIES) as CategoryKey[]).filter((key) => data?.products.some((product) => product.category === key));
  const category = chosen && categories.includes(chosen) ? chosen : categories[0] ?? 'offers';
  const rows = (data?.products ?? []).filter((product) => (searching ? matches(product, query) : product.category === category));
  const language = locale === 'en' ? 1 : 0;

  const card = (product: Product) => {
    const name = pick(locale, product.nameZh, product.nameEn);
    return <View style={{ paddingRight: theme.space('space_3'), paddingBottom: theme.space('space_2') }}>
      <Card testID={`shop-item-${product.id}`} variant="interactive" padding="space_3" accessibilityLabel={name}
        onPress={() => router.push(`/shop/${slug}/${product.id}` as never)}>
        <View style={{ flexDirection: 'row', gap: theme.space('space_3') }}>
          <CanteenMedia uri={product.image} name={name} testID={`shop-item-media-${product.id}`} style={{ width: theme.space('space_12'), height: theme.space('space_12') }} />
          <View style={{ flex: 1, minWidth: 0, gap: theme.space('space_1') }}>
            <Text role="label" emphasis="strong" numberOfLines={2}>{name}</Text>
            <Text role="caption" colorToken="text-secondary" numberOfLines={1}>{pick(locale, product.specZh, product.specEn)}</Text>
            {/* 右侧给「＋」留位置 */}
            <View style={{ minHeight: theme.touchTarget, justifyContent: 'center', paddingRight: theme.touchTarget }}>
              <Text role="body" emphasis="strong" colorToken="text-brand">{money(product.priceCents)}</Text>
              {product.soldOut ? <Text role="caption" colorToken="text-secondary">{t('shop.soldOut')}</Text> : null}
            </View>
          </View>
        </View>
      </Card>
      {/* 与卡片平级叠放（⛔ 按钮不套按钮） */}
      {product.soldOut ? null : <View style={{ position: 'absolute', right: theme.space('space_4'), bottom: theme.space('space_3') }}>
        <Pressable testID={`shop-quick-add-${product.id}`} accessibilityLabel={`${t('shop.addToCart')} ${name}`} onPress={() => void quick.add(product.id)}
          style={{ width: theme.touchTarget, height: theme.touchTarget, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius('radius_full'), backgroundColor: theme.color['action-accent'].value }}>
          <Icon source={Plus} size="body" tint="onAccent" />
        </Pressable>
      </View>}
    </View>;
  };

  return <Screen testID="screen-shop-store" titleKey="shop.title" titleText={data ? pick(locale, data.store.nameZh, data.store.nameEn) : undefined} bottomMode="own"
    topBarActions={<Button testID="shop-open-orders" variant="link" size="small" label={t('shop.orders')} onPress={() => router.push(`/shop/${slug}/orders` as never)} />}>
    {data === null ? (catalog.loading ? <LoadingState testID="shop-loading" /> :
      // 404 = 店铺停业或不存在：给回店铺列表的出口，⛔ 不套用「内容未通过检查」
      catalog.error?.kind === 'content'
        ? <EmptyState testID="shop-store-gone" kind="noResult" title={t('shop.storeGone')} actionLabel={t('shop.allStores')} onAction={() => router.replace('/shop' as never)} />
        : <ErrorState testID="shop-error" error={catalog.error ?? { kind: 'unknown' }} onAction={catalog.reload} />) :
      <View style={{ flex: 1, minHeight: 0, gap: theme.space('space_2') }}>
        {quick.sheet}
        <View style={{ paddingHorizontal: theme.space('space_4'), gap: theme.space('space_2') }}>
          <SearchField testID="shop-search" appearance="full" value={query} onChangeText={setQuery} placeholder={t('shop.search')} clearLabel={t('action.clear')} onSubmit={() => undefined} />
          {pick(locale, data.noticeZh, data.noticeEn) ? <Text testID="shop-notice" role="label" colorToken="text-secondary">{pick(locale, data.noticeZh, data.noticeEn)}</Text> : null}
          {data.open ? null : <InlineNotice testID="shop-closed" tone="warning" message={closedMessage({ t, locale }, data.nextOpen)} />}
          {quick.result ? <Text testID="shop-add-result" role="label" colorToken={quick.result === 'shop.added' ? 'text-secondary' : 'text-danger'}>{t(quick.result)}</Text> : null}
        </View>
        <View style={{ flex: 1, minHeight: 0, flexDirection: 'row', gap: theme.space('space_2') }}>
          {searching || categories.length === 0 ? null : <View style={{ flex: 1, maxWidth: '22%', backgroundColor: theme.color['bg-sunken'].value }}>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: theme.space('space_1'), padding: theme.space('space_1') }}>
              {categories.map((key) => <Pressable key={key} testID={`shop-category-${key}`} accessibilityRole="button"
                accessibilityLabel={SHOP_CATEGORIES[key][language]} accessibilityState={{ selected: key === category }} onPress={() => setChosen(key)}
                style={{ minHeight: theme.touchTarget, justifyContent: 'center', alignItems: 'center', paddingHorizontal: theme.space('space_1'), paddingVertical: theme.space('space_2'),
                  borderRadius: theme.radius('radius_medium'), backgroundColor: key === category ? theme.color['bg-surface'].value : undefined }}>
                {/* 分类名要完整可读：允许换行，⛔ 不截断 */}
                <Text role="caption" emphasis={key === category ? 'strong' : undefined} colorToken={key === category ? 'text-brand' : 'text-secondary'}>{SHOP_CATEGORIES[key][language]}</Text>
              </Pressable>)}
            </ScrollView>
          </View>}
          <View style={{ flex: 4, minWidth: 0 }}>
            <ListScreen<Product> key={searching ? 'search' : category} testID="shop-goods" data={rows} keyExtractor={(product) => String(product.id)}
              pagination={{ refresh: catalog.loading ? 'loading' : catalog.error ? 'error' : 'idle', append: 'idle', error: catalog.error, errorScope: catalog.error ? 'refresh' : null, hasMore: false }}
              restoredScrollOffset={searching ? 0 : offsets.current[category] ?? 0}
              onScrollOffset={(offset) => { if (!searching) offsets.current[category] = offset; }}
              onRefresh={catalog.reload} onEndReached={() => undefined}
              labels={{ empty: searching
                ? { kind: 'noResult', title: t('shop.noMatch'), actionLabel: t('action.clear'), onAction: () => setQuery('') }
                : { kind: 'firstRun', icon: StoreIcon, title: t('shop.noGoods') } }}
              renderItem={card} />
          </View>
        </View>
        <CartBar slug={slug} version={cartVersion} onOpen={() => router.push(`/shop/${slug}/cart` as never)} />
      </View>}
  </Screen>;
}

export function ShopProductScreen({ slug, productId }: { slug: string; productId: string }): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const catalog = useCatalog(slug);
  const product = catalog.data?.products.find((item) => String(item.id) === productId);
  const back = () => router.replace(`/shop/${slug}` as never);
  const name = product ? pick(locale, product.nameZh, product.nameEn) : '';
  return <Screen testID="screen-shop-product" titleKey="shop.title" bottomMode="own" scroll
    footer={catalog.data && product ? <AddToCart slug={slug} productId={product.id} soldOut={product.soldOut} /> : undefined}>
    {catalog.data === null ? (catalog.loading ? <LoadingState testID="shop-product-loading" /> :
      <ErrorState testID="shop-product-error" error={catalog.error ?? { kind: 'unknown' }} onAction={catalog.reload} />) :
      !product ? <EmptyState testID="shop-product-gone" kind="noResult" title={t('shop.gone')} actionLabel={t('shop.backToStore')} onAction={back} /> :
      <View testID="shop-product" style={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}>
        <CanteenMedia uri={product.image} name={name} testID="shop-product-image" style={{ width: '100%', height: undefined, aspectRatio: 1 }} />
        <Text role="title" emphasis="strong" colorToken="text-brand">{money(product.priceCents)}</Text>
        <Text role="headline" emphasis="strong">{name}</Text>
        <Text role="label" colorToken="text-secondary">{[pick(locale, product.specZh, product.specEn), product.soldOut ? t('shop.soldOut') : t('shop.stock', { n: product.stock })].filter(Boolean).join(' · ')}</Text>
        {catalog.data.open ? null : <InlineNotice testID="shop-product-closed" tone="warning" message={closedMessage({ t, locale }, catalog.data.nextOpen)} />}
        <Text role="body">{pick(locale, product.descriptionZh, product.descriptionEn)}</Text>
      </View>}
  </Screen>;
}
