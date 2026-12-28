/**
 * 新一轮-阶段2-01 · 二手编辑屏装配级用例（先红）
 *
 * 测什么：真实编辑屏 + 真实表单装配下，详情能回填、改价能提交。
 * 为什么新开文件：既有 s2-27 把编辑屏整体 mock 掉，只断言路由透传参数——
 * 那层用例恰好放过了「表单被校验拦死、点保存没反应」。
 */
import * as React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, waitFor } from '@testing-library/react-native';

import { renderApp } from './helpers/renderApp';
import { zh } from '@/i18n';
import { MarketEditScreen } from '@/features/marketplace/MarketEditScreen';

jest.mock('expo-router', () => {
  const state = { back: jest.fn(), push: jest.fn(), replace: jest.fn() };
  return {
    __state: state,
    useRouter: () => ({
      push: state.push,
      replace: state.replace,
      back: state.back,
      canGoBack: () => true,
    }),
  };
});

const router = require('expo-router').__state;

jest.mock('../../../shared/api/marketplace', () => ({
  getMarketplaceItemDetail: jest.fn(),
  updateMarketplaceItem: jest.fn(),
  getMarketplaceCategories: jest.fn(),
  createMarketplaceItem: jest.fn(),
}));

const api = require('../../../shared/api/marketplace');

function detail(overrides: Record<string, unknown> = {}) {
  return {
    id: 12,
    title: '九成新台灯',
    description: '用了一学期，灯罩无划痕',
    price: 30,
    status: 'on_sale',
    category: 'book',
    sellerInfo: { name: '阿明' },
    viewer: { want: false, canEdit: true },
    actions: { want: true, markSold: true },
    images: [{ url: 'https://assets.example.test/a.png' }],
    tags: [],
    delivery_method: 'pickup',
    dorm_area: 'LY1',
    ...overrides,
  };
}

function withQuery(node: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return <QueryClientProvider client={client}>{node}</QueryClientProvider>;
}

beforeEach(() => {
  jest.clearAllMocks();
  api.getMarketplaceCategories.mockResolvedValue([{ key: 'book', name_zh: '图书', name_en: 'Books' }]);
  api.getMarketplaceItemDetail.mockResolvedValue(detail());
  api.updateMarketplaceItem.mockResolvedValue({});
});

describe('二手编辑屏装配（阶段2）', () => {
  it('把详情回填进表单', async () => {
    const view = await renderApp(withQuery(<MarketEditScreen itemId="12" />));
    await waitFor(() => expect(view.getByTestId('market-edit-form-title')).toBeTruthy());
    expect(view.getByDisplayValue('九成新台灯')).toBeTruthy();
    expect(view.getByDisplayValue('30')).toBeTruthy();
  });

  it('改价后提交会调用更新接口', async () => {
    const view = await renderApp(withQuery(<MarketEditScreen itemId="12" />));
    await waitFor(() => expect(view.getByTestId('market-edit-form-price')).toBeTruthy());

    fireEvent.changeText(view.getByTestId('market-edit-form-price'), '25');
    await waitFor(() => expect(view.getByDisplayValue('25')).toBeTruthy());
    fireEvent.press(view.getByTestId('market-edit-form-submit'));

    await waitFor(() => expect(api.updateMarketplaceItem).toHaveBeenCalledTimes(1));
    expect(api.updateMarketplaceItem).toHaveBeenCalledWith(
      expect.any(Number),
      expect.objectContaining({ title: '九成新台灯', price: 25 })
    );
  });

  it('非卖家直达：看到权限说明，不渲染表单', async () => {
    api.getMarketplaceItemDetail.mockResolvedValue(detail({ viewer: { want: false, canEdit: false } }));
    const view = await renderApp(withQuery(<MarketEditScreen itemId="12" />));

    await waitFor(() => expect(view.getByTestId('market-edit-forbidden')).toBeTruthy());
    expect(view.queryByTestId('market-edit-form-submit')).toBeNull();
    expect(api.updateMarketplaceItem).not.toHaveBeenCalled();
  });

  it('权限说明的主行动是返回', async () => {
    api.getMarketplaceItemDetail.mockResolvedValue(detail({ viewer: { want: false, canEdit: false } }));
    const view = await renderApp(withQuery(<MarketEditScreen itemId="12" />));

    await waitFor(() => expect(view.getByTestId('market-edit-forbidden')).toBeTruthy());
    // 顶栏也有返回图标；这里点的是权限说明里的文字按钮
    fireEvent.press(view.getByText(zh['action.back']));
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('详情没给 canEdit 时不拦', async () => {
    api.getMarketplaceItemDetail.mockResolvedValue(detail({ viewer: { want: false } }));
    const view = await renderApp(withQuery(<MarketEditScreen itemId="12" />));

    await waitFor(() => expect(view.getByTestId('market-edit-form-submit')).toBeTruthy());
  });

  it('取数 403：显示权限文案，主行动返回', async () => {
    api.getMarketplaceItemDetail.mockRejectedValue({ status: 403 });
    const view = await renderApp(withQuery(<MarketEditScreen itemId="12" />));

    await waitFor(() => expect(view.getByText(zh['error.permission.perceive'])).toBeTruthy());
    fireEvent.press(view.getByLabelText(zh['error.permission.fix']));
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('取数网络失败：显示离线文案，主行动重试会再取一次', async () => {
    api.getMarketplaceItemDetail.mockRejectedValueOnce({ kind: 'offline' });
    api.getMarketplaceItemDetail.mockResolvedValueOnce(detail());
    const view = await renderApp(withQuery(<MarketEditScreen itemId="12" />));

    await waitFor(() => expect(view.getByText(zh['error.net.offline.perceive'])).toBeTruthy());
    fireEvent.press(view.getByLabelText(zh['error.net.offline.fix']));

    await waitFor(() => expect(api.getMarketplaceItemDetail).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(view.getByTestId('market-edit-form-submit')).toBeTruthy());
  });

  it('保存失败 404：按内容类展示，不落成未知', async () => {
    api.updateMarketplaceItem.mockRejectedValue({ status: 404 });
    const view = await renderApp(withQuery(<MarketEditScreen itemId="12" />));
    await waitFor(() => expect(view.getByTestId('market-edit-form-submit')).toBeTruthy());

    fireEvent.press(view.getByTestId('market-edit-form-submit'));

    await waitFor(() => expect(view.getByText(zh['error.content.perceive'])).toBeTruthy());
  });

  it('保存失败后输入仍在', async () => {
    api.updateMarketplaceItem.mockRejectedValue({ kind: 'offline' });
    const view = await renderApp(withQuery(<MarketEditScreen itemId="12" />));
    await waitFor(() => expect(view.getByTestId('market-edit-form-title')).toBeTruthy());

    fireEvent.changeText(view.getByTestId('market-edit-form-title'), '台灯（可小刀）');
    await waitFor(() => expect(view.getByDisplayValue('台灯（可小刀）')).toBeTruthy());
    fireEvent.press(view.getByTestId('market-edit-form-submit'));

    await waitFor(() => expect(view.getByText(zh['error.net.offline.perceive'])).toBeTruthy());
    expect(view.getByDisplayValue('台灯（可小刀）')).toBeTruthy();
  });

  // 放在文件末尾：这条用例以「提交成功」收尾，会留下提示与返回的副作用，
  // 实测会让紧随其后的用例输入改不进去（提示计时器与下一棵树交错）。
  it('提交在途时再点一次，只发一次请求', async () => {
    api.updateMarketplaceItem.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({}), 0))
    );
    const view = await renderApp(withQuery(<MarketEditScreen itemId="12" />));
    await waitFor(() => expect(view.getByTestId('market-edit-form-submit')).toBeTruthy());

    fireEvent.press(view.getByTestId('market-edit-form-submit'));
    fireEvent.press(view.getByTestId('market-edit-form-submit'));

    await waitFor(() => expect(api.updateMarketplaceItem).toHaveBeenCalledTimes(1));
  });
});
