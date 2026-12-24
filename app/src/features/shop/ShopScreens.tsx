/**
 * 校园商城浏览（SH-01…03，issue 236）：店铺列表、店铺首页（左侧分类 + 商品 + 搜索）、商品详情。
 * 游客可看；加购、购物车与下单需登录（issue 237）。
 */
import * as React from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Button } from '@/components/ui/Button';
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
import { matches, pick, readCatalog, readStores, type Catalog, type Product, type Store } from './data';

type CategoryKey = keyof typeof SHOP_CATEGORIES;

const useCatalog = (slug: string) =>
  useCanteenResource<Catalog>(() => createShopApi(slug).catalog(), readCatalog, [slug]);

export function ShopStoresScreen(): React.ReactElement {
  const { t, locale } = useI18n();
  const router = useRouter();
  const stores = useCanteenResource<readonly Store[]>(() => shopApi.merchants(), readStores, []);
  return <Screen testID="screen-shop" titleKey="shop.title" bottomMode="own">
    <ListScreen<Store> testID="shop-stores" data={stores.data ?? []} keyExtractor={(store) => String(store.id)}
      pagination={{ refresh: stores.loading ? 'loading' : stores.error ? 'error' : 'idle', append: 'idle', error: stores.error, errorScope: stores.error ? 'refresh' : null, hasMore: false }}
      onRefresh={stores.reload} onEndReached={() => undefined}
      labels={{ empty: { kind: 'noResult', title: t('shop.noStores'), actionLabel: t('action.refresh'), onAction: stores.reload } }}
      renderItem={(store) => <ListItem testID={`shop-store-${store.slug}`} title={pick(locale, store.nameZh, store.nameEn)}
        onPress={() => router.push(`/shop/${store.slug}` as never)} />} />
  </Screen>;
}

export function ShopStoreScreen({ slug }: { slug: string }): React.ReactElement {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const catalog = useCatalog(slug);
  const [category, setCategory] = React.useState<CategoryKey>('offers');
  const [query, setQuery] = React.useState('');
  const offsets = React.useRef<Record<string, number>>({});
  const searching = query.trim().length > 0;
  const data = catalog.data;
  const rows = (data?.products ?? []).filter((product) => (searching ? matches(product, query) : product.category === category));
  const language = locale === 'en' ? 1 : 0;

  const card = (product: Product) => {
    const name = pick(locale, product.nameZh, product.nameEn);
    return <View style={{ paddingBottom: theme.space('space_2') }}>
      <ListItem testID={`shop-item-${product.id}`} title={name}
        subtitle={[pick(locale, product.specZh, product.specEn), money(product.priceCents), product.soldOut ? t('shop.soldOut') : ''].filter(Boolean).join(' · ')}
        leading={<CanteenMedia uri={product.image} name={name} testID={`shop-item-media-${product.id}`} />}
        onPress={() => router.push(`/shop/${slug}/${product.id}` as never)} />
    </View>;
  };

  return <Screen testID="screen-shop-store" titleKey="shop.title" bottomMode="own">
    {data === null ? (catalog.loading ? <LoadingState testID="shop-loading" /> :
      // 404 = 店铺停业或不存在：给回店铺列表的出口，⛔ 不套用「内容未通过检查」
      catalog.error?.kind === 'content'
        ? <EmptyState testID="shop-store-gone" kind="noResult" title={t('shop.storeGone')} actionLabel={t('shop.allStores')} onAction={() => router.replace('/shop' as never)} />
        : <ErrorState testID="shop-error" error={catalog.error ?? { kind: 'unknown' }} onAction={catalog.reload} />) :
      <View style={{ flex: 1, minHeight: 0, gap: theme.space('space_2') }}>
        <View style={{ paddingHorizontal: theme.space('space_4'), gap: theme.space('space_2') }}>
          <Text role="headline" emphasis="strong">{pick(locale, data.store.nameZh, data.store.nameEn)}</Text>
          <View style={{ flexDirection: 'row', gap: theme.space('space_2') }}>
            <Button testID="shop-open-cart" variant="secondary" size="small" label={t('shop.cart')} onPress={() => router.push(`/shop/${slug}/cart` as never)} />
            <Button testID="shop-open-orders" variant="link" size="small" label={t('shop.orders')} onPress={() => router.push(`/shop/${slug}/orders` as never)} />
          </View>
          {data.open ? null : <InlineNotice testID="shop-closed" tone="warning" message={t('shop.closed')} />}
          <SearchField testID="shop-search" appearance="full" value={query} onChangeText={setQuery} placeholder={t('shop.search')} clearLabel={t('action.clear')} onSubmit={() => undefined} />
        </View>
        <View style={{ flex: 1, minHeight: 0, flexDirection: 'row', gap: theme.space('space_2') }}>
          {searching ? null : <View style={{ flex: 1, maxWidth: '30%', backgroundColor: theme.color['bg-sunken'].value }}>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: theme.space('space_2'), padding: theme.space('space_2') }}>
              {(Object.keys(SHOP_CATEGORIES) as CategoryKey[]).map((key) => <Pressable key={key} testID={`shop-category-${key}`} accessibilityRole="button"
                accessibilityLabel={SHOP_CATEGORIES[key][language]} accessibilityState={{ selected: key === category }} onPress={() => setCategory(key)}
                style={{ minHeight: theme.touchTarget, justifyContent: 'center', alignItems: 'center', paddingHorizontal: theme.space('space_1'), paddingVertical: theme.space('space_2'),
                  borderRadius: theme.radius('radius_medium'), backgroundColor: key === category ? theme.color['bg-surface'].value : undefined }}>
                {/* 分类名要完整可读：允许换行，⛔ 不截断 */}
                <Text role="label" emphasis={key === category ? 'strong' : undefined} colorToken={key === category ? 'text-brand' : 'text-secondary'}>{SHOP_CATEGORIES[key][language]}</Text>
              </Pressable>)}
            </ScrollView>
          </View>}
          <View style={{ flex: 3, minWidth: 0 }}>
            <ListScreen<Product> key={searching ? 'search' : category} testID="shop-goods" data={rows} keyExtractor={(product) => String(product.id)}
              pagination={{ refresh: catalog.loading ? 'loading' : catalog.error ? 'error' : 'idle', append: 'idle', error: catalog.error, errorScope: catalog.error ? 'refresh' : null, hasMore: false }}
              restoredScrollOffset={searching ? 0 : offsets.current[category] ?? 0}
              onScrollOffset={(offset) => { if (!searching) offsets.current[category] = offset; }}
              onRefresh={catalog.reload} onEndReached={() => undefined}
              labels={{ empty: searching
                ? { kind: 'noResult', title: t('shop.noMatch'), actionLabel: t('action.clear'), onAction: () => setQuery('') }
                : { kind: 'noResult', title: t('shop.noGoods'), actionLabel: t('action.refresh'), onAction: catalog.reload } }}
              renderItem={card} />
          </View>
        </View>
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
  return <Screen testID="screen-shop-product" titleKey="shop.title" bottomMode="own" scroll>
    {catalog.data === null ? (catalog.loading ? <LoadingState testID="shop-product-loading" /> :
      <ErrorState testID="shop-product-error" error={catalog.error ?? { kind: 'unknown' }} onAction={catalog.reload} />) :
      !product ? <EmptyState testID="shop-product-gone" kind="noResult" title={t('shop.gone')} actionLabel={t('shop.backToStore')} onAction={back} /> :
      <View testID="shop-product" style={{ padding: theme.space('space_4'), gap: theme.space('space_3') }}>
        <CanteenMedia uri={product.image} name={name} testID="shop-product-image" style={{ width: '100%', height: undefined, aspectRatio: 1 }} />
        <Text role="title" emphasis="strong">{name}</Text>
        <Text role="headline" emphasis="strong" colorToken="text-brand">{money(product.priceCents)}</Text>
        <Text role="label" colorToken="text-secondary">{pick(locale, product.specZh, product.specEn)}</Text>
        <Text role="label" colorToken="text-secondary">{product.soldOut ? t('shop.soldOut') : t('shop.stock', { n: product.stock })}</Text>
        {catalog.data.open ? null : <InlineNotice testID="shop-product-closed" tone="warning" message={t('shop.closed')} />}
        <AddToCart slug={slug} productId={product.id} soldOut={product.soldOut} />
        <Text role="body">{pick(locale, product.descriptionZh, product.descriptionEn)}</Text>
      </View>}
  </Screen>;
}
