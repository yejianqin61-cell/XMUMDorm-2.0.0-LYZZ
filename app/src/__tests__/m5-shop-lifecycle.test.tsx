import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';

import { renderApp } from './helpers/renderApp';
import { ShopMyOrdersScreen, ShopOrderScreen } from '@/features/shop/OrderScreens';

const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return { useRouter: () => ({ push: mockPush, replace: jest.fn() }), useFocusEffect: (effect: () => void) => React.useEffect(effect, [effect]) };
});
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ isSignedIn: true }) }));
const mockApi = { order: jest.fn(), cancelOrder: jest.fn(), setOrderAddress: jest.fn(), reorder: jest.fn(), myOrders: jest.fn(), proofUrl: () => '/p' };
jest.mock('../../../shared/api/shop', () => ({ createShopApi: () => mockApi, shopApi: { myOrders: (page: number) => mockApi.myOrders(page) } }));

const raw = {
  id: 12, status: 'pending_verification', total_cents: 600, subtotal_cents: 800, discount_cents: 200, has_proof: 0, pay_by: '2099-01-01 20:00:00',
  items_json: [{ product_id: 1, name_zh: '水', name_en: 'Water', price_cents: 800, quantity: 1 }],
  address_json: { contact_name: 'Ann', contact: '1', building: 'D1', room: '101' }, slot_json: { delivery_date: '2099-01-02', label_zh: '晚间', label_en: 'Evening' },
  payment_json: {}, batch: { count: 3, total_cents: 1800 }, merchant: { slug: 'water-home', name_zh: '水站', name_en: 'Water', contact: 'wx-1' },
};

beforeEach(() => { mockPush.mockClear(); Object.values(mockApi).forEach((fn) => { if ('mockReset' in fn) (fn as jest.Mock).mockReset(); }); mockApi.order.mockResolvedValue(raw); });

describe('商城订单：期限、取消、改地址、所有店', () => {
  it('显示付款期限、优惠、多日总额和商家联系方式；确认后取消', async () => {
    mockApi.cancelOrder.mockResolvedValue({});
    const view = await renderApp(<ShopOrderScreen slug="water-home" orderId="12" />);
    await waitFor(() => expect(view.getByTestId('shop-pay-by')).toBeTruthy());
    expect(view.getByTestId('shop-order-discount')).toBeTruthy();
    expect(view.getByText(/共 3 天，请一次付清 RM 18.00/)).toBeTruthy();
    expect(view.getByText('联系商家：wx-1')).toBeTruthy();
    await fireEvent.press(view.getByTestId('shop-cancel'));
    expect(mockApi.cancelOrder).not.toHaveBeenCalled();
    await fireEvent.press(view.getAllByText('取消订单').at(-1)!);
    await waitFor(() => expect(mockApi.cancelOrder).toHaveBeenCalledWith(12));
  });

  it('改收货信息', async () => {
    mockApi.setOrderAddress.mockResolvedValue({});
    const view = await renderApp(<ShopOrderScreen slug="water-home" orderId="12" />);
    await waitFor(() => expect(view.getByTestId('shop-edit-address')).toBeTruthy());
    await fireEvent.press(view.getByTestId('shop-edit-address'));
    expect(view.getByText('这次订的 3 天会一起改')).toBeTruthy();
    await fireEvent.changeText(view.getByTestId('shop-order-room'), '202');
    await fireEvent.press(view.getByTestId('shop-address-save'));
    await waitFor(() => expect(mockApi.setOrderAddress).toHaveBeenCalledWith(12, { ...raw.address_json, room: '202' }));
  });

  it('传了截图就不能自己取消', async () => {
    mockApi.order.mockResolvedValue({ ...raw, has_proof: 1 });
    const paid = await renderApp(<ShopOrderScreen slug="water-home" orderId="12" />);
    await waitFor(() => expect(paid.getByTestId('shop-proof-delete')).toBeTruthy());
    expect(paid.queryByTestId('shop-cancel')).toBeNull();
    // 已经付过了，不再催付款
    expect(paid.queryByTestId('shop-order-batch')).toBeNull();
  });

  it('商家取消：显示原因和退款', async () => {
    mockApi.order.mockResolvedValue({ ...raw, status: 'cancelled', cancelled_by: 'merchant', cancel_reason: '缺货', refund_status: 'due' });
    const cancelled = await renderApp(<ShopOrderScreen slug="water-home" orderId="12" />);
    await waitFor(() => expect(cancelled.getByText('商家取消：缺货')).toBeTruthy());
    expect(cancelled.getByText('待退款')).toBeTruthy();
  });

  it('店铺停业后再来一单：直接说停业，不让人反复重试', async () => {
    mockApi.reorder.mockRejectedValue(Object.assign(new Error('x'), { status: 404 }));
    const view = await renderApp(<ShopOrderScreen slug="water-home" orderId="12" />);
    await waitFor(() => expect(view.getByTestId('shop-reorder')).toBeTruthy());
    await fireEvent.press(view.getByTestId('shop-reorder'));
    await waitFor(() => expect(view.getByText('店铺已停业')).toBeTruthy());
  });

  it('所有店的订单：标店名，点进各店详情', async () => {
    mockApi.myOrders.mockResolvedValue({ orders: [raw], has_more: false });
    const view = await renderApp(<ShopMyOrdersScreen />);
    await waitFor(() => expect(view.getByText('水站')).toBeTruthy());
    await fireEvent.press(view.getByTestId('shop-order-12'));
    expect(mockPush).toHaveBeenCalledWith('/shop/water-home/orders/12');
  });
});
