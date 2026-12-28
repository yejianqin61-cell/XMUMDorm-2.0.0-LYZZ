import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';

import { renderApp } from './helpers/renderApp';
import { ShopProductScreen, ShopStoreScreen } from '@/features/shop/ShopScreens';
import { readCatalog, shopImage } from '@/features/shop/data';
import { money } from '../../../shared/utils/shop';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn() }) }));
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ isSignedIn: false }) }));
const mockCatalog = jest.fn();
jest.mock('../../../shared/api/shop', () => ({
  createShopApi: () => ({ catalog: () => mockCatalog() }),
  shopApi: { merchants: jest.fn() },
}));

const product = (id: number, category: string, zh: string, en: string, extra = {}) => ({
  id, category, name_zh: zh, name_en: en, spec_zh: '500ml', spec_en: '500ml', description_zh: '', description_en: '',
  image_url: '/products/default.png', price_cents: 1250, stock: 3, sold_out: 0, ...extra,
});
const raw = {
  merchant: { id: 1, slug: 'water-home', name_zh: '水站', name_en: 'Water Home' },
  order_window_open: false,
  products: [product(1, 'offers', '特价水', 'Deal water'), product(2, 'snacks', '薯片', 'Chips', { stock: 0 })],
};

beforeEach(() => { mockCatalog.mockReset(); mockCatalog.mockResolvedValue(raw); mockPush.mockClear(); });

describe('issue 236 · 商城浏览', () => {
  it('价格按整数分显示；Web 打包的默认图当缺图；库存 0 算售罄', () => {
    expect(money(1250)).toBe('RM 12.50');
    expect(shopImage('/products/default.png')).toBeNull();
    expect(readCatalog(raw)?.products[1].soldOut).toBe(true);
    expect(readCatalog({ products: [] })).toBeNull();
  });

  it('不在下单时段有状态条但能浏览；切分类；搜索跨分类且认英文名', async () => {
    const view = await renderApp(<ShopStoreScreen slug="water-home" />);
    await waitFor(() => expect(view.getByTestId('shop-item-1')).toBeTruthy());
    expect(view.getByTestId('shop-closed')).toBeTruthy();
    expect(view.queryByTestId('shop-item-2')).toBeNull();
    fireEvent.press(view.getByTestId('shop-category-snacks'));
    await waitFor(() => expect(view.getByTestId('shop-item-2')).toBeTruthy());
    fireEvent.changeText(view.getByTestId('shop-search-input'), 'deal');
    await waitFor(() => expect(view.getByTestId('shop-item-1')).toBeTruthy());
    fireEvent.press(view.getByTestId('shop-item-1'));
    expect(mockPush).toHaveBeenCalledWith('/shop/water-home/1');
  });

  it('下架的商品给返回店铺的出口', async () => {
    const view = await renderApp(<ShopProductScreen slug="water-home" productId="99" />);
    await waitFor(() => expect(view.getByTestId('shop-product-gone')).toBeTruthy());
  });

  it('店铺停业（404）给回店铺列表的出口', async () => {
    mockCatalog.mockRejectedValue({ status: 404 });
    const view = await renderApp(<ShopStoreScreen slug="gone" />);
    await waitFor(() => expect(view.getByTestId('shop-store-gone')).toBeTruthy());
  });
});
