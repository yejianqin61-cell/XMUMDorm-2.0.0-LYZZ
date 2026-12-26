import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { renderApp } from './helpers/renderApp';
import { ShopCartScreen } from '@/features/shop/CartScreen';
import { ShopCheckoutScreen } from '@/features/shop/CheckoutScreen';
import { readCart, readCheckoutInfo, readOrder } from '@/features/shop/orderData';

const mockReplace = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, replace: mockReplace }), useFocusEffect: jest.fn() }));
let mockSignedIn = true;
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ isSignedIn: mockSignedIn }) }));
const mockApi = {
  cart: jest.fn(), catalog: jest.fn(), address: jest.fn(), checkout: jest.fn(), quote: jest.fn(), requestOrder: jest.fn(), setQuantity: jest.fn(),
};
jest.mock('../../../shared/api/shop', () => ({ createShopApi: () => mockApi, shopApi: {} }));

const cartRaw = { items: [{ id: 5, name_zh: '矿泉水', name_en: 'Water', price_cents: 1400, quantity: 2, stock: 9, sold_out: 0 }] };
const catalogRaw = {
  order_window_open: true,
  slots: [{ id: 3, delivery_date: '2027-01-02', label_zh: '晚间', label_en: 'Evening' }],
  settings: { payment_methods: [{ id: 'tng', name_zh: 'TNG', name_en: 'TNG', qr_url: '/api/shop/assets/payment/1/a.png' }] },
};
const address = { contact_name: 'Ann', contact: '012', building: 'D1', room: '101' };

beforeEach(async () => {
  await AsyncStorage.clear();
  mockSignedIn = true;
  mockReplace.mockClear();
  Object.values(mockApi).forEach((fn) => fn.mockReset());
  mockApi.cart.mockResolvedValue(cartRaw);
  mockApi.catalog.mockResolvedValue(catalogRaw);
  mockApi.address.mockResolvedValue(address);
  mockApi.requestOrder.mockResolvedValue(null);
});

async function fillChoices(view: Awaited<ReturnType<typeof renderApp>>) {
  await waitFor(() => expect(view.getByDisplayValue('Ann')).toBeTruthy());
  // 只有一个配送时段，已自动选上
  await fireEvent.press(view.getByLabelText(/TNG/));
}

describe('issue 237 · 购物车与下单', () => {
  it('读形状：下架行不计合计；付款方式解析；未知订单状态当坏数据', () => {
    expect(readCart({ items: [...cartRaw.items, { id: 6, price_cents: 100, quantity: 1, stock: 0 }] })?.totalCents).toBe(2800);
    expect(readCheckoutInfo(catalogRaw)?.methods).toHaveLength(1);
    expect(readOrder({ id: 1, status: 'weird' })).toBeNull();
  });

  it('游客打开购物车只给登录出口，不请求接口', async () => {
    mockSignedIn = false;
    const view = await renderApp(<ShopCartScreen slug="water-home" />);
    expect(view.getByTestId('shop-sign-in')).toBeTruthy();
    expect(mockApi.cart).not.toHaveBeenCalled();
  });

  it('多个配送时段各自写明截单时间', async () => {
    mockApi.catalog.mockResolvedValue({ ...catalogRaw, slots: [{ ...catalogRaw.slots[0], order_close_at: '2027-01-01 20:00:00' }, { ...catalogRaw.slots[0], id: 4, delivery_date: '2027-01-03' }] });
    const open = await renderApp(<ShopCheckoutScreen slug="water-home" />);
    await waitFor(() => expect(open.getByLabelText(/2027-01-02.*20:00 截单/)).toBeTruthy());
  });

  it('没在接单时说几点开始', async () => {
    mockApi.catalog.mockResolvedValue({ ...catalogRaw, order_window_open: false, slots: [], next_open_at: '2099-01-01 18:00:00' });
    const closed = await renderApp(<ShopCheckoutScreen slug="water-home" />);
    await waitFor(() => expect(closed.getByText('2099年1月1日 18:00 开始接单')).toBeTruthy());
  });

  it('断网后重试沿用同一个下单标识和内容', async () => {
    mockApi.checkout.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce({ order: { id: 88 } });
    const view = await renderApp(<ShopCheckoutScreen slug="water-home" />);
    await fillChoices(view);
    await fireEvent.press(view.getByTestId('shop-submit'));
    await waitFor(() => expect(view.getByTestId('shop-checkout-notice')).toBeTruthy());
    await fireEvent.press(view.getByTestId('shop-submit'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/shop/water-home/orders/88'));
    const [first, second] = mockApi.checkout.mock.calls;
    expect(second).toEqual(first);
    expect(first[0]).toEqual({ address, slot_id: 3, payment_method: 'tng', expected_total_cents: 2800 });
  });

  it('价格变了：丢掉标识，重新拉购物车让用户确认', async () => {
    mockApi.checkout.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 409, body: { code: 'PRICE_CHANGED' } }));
    const view = await renderApp(<ShopCheckoutScreen slug="water-home" />);
    await fillChoices(view);
    await fireEvent.press(view.getByTestId('shop-submit'));
    await waitFor(() => expect(view.getByText('价格有变，请再确认')).toBeTruthy());
    expect(mockApi.cart.mock.calls.length).toBeGreaterThan(1);
    expect((await AsyncStorage.getAllKeys()).filter((key) => key.startsWith('xmum:shop:pending'))).toEqual([]);
  });

  it('优惠码要先试算；下单带码并用试算金额', async () => {
    mockApi.catalog.mockResolvedValue({ ...catalogRaw, coupons_enabled: true });
    mockApi.quote.mockResolvedValue({ subtotal_cents: 2800, discount_cents: 300, total_cents: 2500 });
    mockApi.checkout.mockResolvedValue({ order: { id: 9 } });
    const view = await renderApp(<ShopCheckoutScreen slug="water-home" />);
    await fillChoices(view);
    await fireEvent.changeText(view.getByTestId('shop-coupon'), 'welcome10');
    expect(view.getByTestId('shop-submit').props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(view.getByTestId('shop-coupon-apply'));
    await waitFor(() => expect(view.getByTestId('shop-discount')).toBeTruthy());
    await fireEvent.press(view.getByTestId('shop-submit'));
    await waitFor(() => expect(mockApi.checkout).toHaveBeenCalled());
    expect(mockApi.checkout.mock.calls[0][0]).toMatchObject({ coupon_code: 'WELCOME10', expected_total_cents: 2500 });
  });
});
