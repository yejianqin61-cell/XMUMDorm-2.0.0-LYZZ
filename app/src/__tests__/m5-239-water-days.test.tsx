/** 送水多日订购（线框 2026-12-25）：选几天，一次提交，金额按天数。 */
import * as React from 'react';
import { act, fireEvent, waitFor } from '@testing-library/react-native';

import { ShopCheckoutScreen } from '@/features/shop/CheckoutScreen';
import { renderApp } from './helpers/renderApp';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: mockReplace, back: jest.fn(), canGoBack: () => true }) }));
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ isSignedIn: true }) }));
const mockApi = { cart: jest.fn(), catalog: jest.fn(), address: jest.fn(), checkout: jest.fn(), checkoutDays: jest.fn(), requestOrder: jest.fn(), quote: jest.fn() };
jest.mock('../../../shared/api/shop', () => ({ createShopApi: () => mockApi }));

const slot = (id: number, date: string) => ({ id, delivery_date: date, label_zh: '上午', label_en: 'AM' });
const method = { id: 'qr', name_zh: '电子钱包', name_en: 'E-wallet', qr_url: '/q.png' };
const cart = (category: string) => ({ items: [{ id: 5, name_zh: '水', name_en: 'Water', image_url: '/w.png', price_cents: 600, quantity: 1, stock: 20, category }] });

beforeEach(() => {
  jest.clearAllMocks();
  mockApi.address.mockResolvedValue({ contact_name: 'a', contact: '1', building: 'D6', room: '101' });
  mockApi.catalog.mockResolvedValue({
    order_window_open: false, slots: [], settings: { payment_methods: [] },
    upcoming_slots: [slot(1, '2099-01-01'), slot(2, '2099-01-02')], upcoming_payment_methods: [method],
  });
  mockApi.checkoutDays.mockResolvedValue({ order: { id: 31 } });
});

it('只买水时可以选多天，按天数计价并走多日下单', async () => {
  mockApi.cart.mockResolvedValue(cart('water'));
  const view = await renderApp(<ShopCheckoutScreen slug="water-home" />, { inScreen: false });
  await waitFor(() => expect(view.getByTestId('shop-days')).toBeTruthy());
  expect(view.queryByTestId('shop-checkout-closed')).toBeNull();
  await act(async () => { fireEvent.press(view.getByTestId('shop-day-1')); });
  await act(async () => { fireEvent.press(view.getByTestId('shop-day-2')); });
  expect(view.getByTestId('shop-checkout-total')).toHaveTextContent(/12\.00/);
  await act(async () => { fireEvent.press(view.getByText('电子钱包')); });
  await act(async () => { fireEvent.press(view.getByTestId('shop-submit')); });
  await waitFor(() => expect(mockApi.checkoutDays).toHaveBeenCalledWith(
    expect.objectContaining({ slot_ids: [1, 2], expected_total_cents: 1200, payment_method: 'qr' }), expect.any(String)));
  expect(mockApi.checkout).not.toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledWith('/shop/water-home/orders/31');
});

it('购物车里不全是水时不给选日期', async () => {
  mockApi.cart.mockResolvedValue(cart('snacks'));
  const view = await renderApp(<ShopCheckoutScreen slug="water-home" />);
  await waitFor(() => expect(view.getByTestId('shop-checkout-closed')).toBeTruthy());
  expect(view.queryByTestId('shop-days')).toBeNull();
});

it('选好的日子截单后不再算进金额和提交内容', async () => {
  mockApi.cart.mockResolvedValue(cart('water'));
  mockApi.checkoutDays.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 409, body: {} }));
  const view = await renderApp(<ShopCheckoutScreen slug="water-home" />, { inScreen: false });
  await waitFor(() => expect(view.getByTestId('shop-days')).toBeTruthy());
  await act(async () => { fireEvent.press(view.getByTestId('shop-day-1')); });
  await act(async () => { fireEvent.press(view.getByTestId('shop-day-2')); });
  await act(async () => { fireEvent.press(view.getByText('电子钱包')); });
  // 提交时第 1 天刚截单：刷新后只剩第 2、3 天
  mockApi.catalog.mockResolvedValue({ order_window_open: false, slots: [], settings: { payment_methods: [] }, upcoming_slots: [slot(2, '2099-01-02'), slot(3, '2099-01-03')], upcoming_payment_methods: [method] });
  await act(async () => { fireEvent.press(view.getByTestId('shop-submit')); });
  await waitFor(() => expect(view.queryByTestId('shop-day-1')).toBeNull());
  expect(view.getByTestId('shop-checkout-total')).toHaveTextContent(/6\.00/);
  await act(async () => { fireEvent.press(view.getByTestId('shop-submit')); });
  await waitFor(() => expect(mockApi.checkoutDays).toHaveBeenLastCalledWith(expect.objectContaining({ slot_ids: [2], expected_total_cents: 600 }), expect.any(String)));
});
