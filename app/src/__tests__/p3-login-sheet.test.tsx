/** issue 160：游客点写操作先看到原因，登录后续做；收藏按状态补点，不误取消。 */
import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';

import { DishActions } from '@/features/square/DishActions';
import { takeAfterLogin } from '@/features/auth/afterLogin';
import { renderApp } from './helpers/renderApp';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: (target: unknown) => require('expo-router').__targets.push(target) }), __targets: [] }));
const mockStatus = { value: 'signedOut' };
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ status: mockStatus.value, handleAuthFailure: async () => undefined }) }));
jest.mock('../../../shared/api/canteen', () => ({ getProductFavoriteStatus: jest.fn(), addFavoriteProduct: jest.fn(), removeFavoriteProduct: jest.fn() }));
const api = require('../../../shared/api/canteen') as Record<string, jest.Mock>;
jest.mock('@/shared/haptics', () => ({ tapFeedback: jest.fn() }));
const { tapFeedback } = require('@/shared/haptics') as { tapFeedback: jest.Mock };
const targets = () => require('expo-router').__targets as unknown[];

beforeEach(() => {
  jest.clearAllMocks();
  targets().length = 0;
  takeAfterLogin();
  api.addFavoriteProduct.mockResolvedValue({});
});

it.each([
  [false, 1],
  [true, 0],
])('登录后续做收藏（原本已收藏=%s → 补点 %i 次）', async (favorited, calls) => {
  api.getProductFavoriteStatus.mockResolvedValue({ favorited });
  const view = await renderApp(<DishActions productId={7} />);
  await fireEvent.press(view.getByTestId('dish-favorite'));
  expect(targets()).toEqual([]);
  await fireEvent.press(view.getByTestId('login-sheet-login'));
  expect(targets()).toEqual(['/login']);
  takeAfterLogin()?.();
  await waitFor(() => expect(api.getProductFavoriteStatus).toHaveBeenCalledWith(7));
  await waitFor(() => expect(api.addFavoriteProduct).toHaveBeenCalledTimes(calls));
  expect(api.removeFavoriteProduct).not.toHaveBeenCalled();
});

it.each([
  [false, 1],
  [true, 0],
])('收藏加上时给一次触感，取消不给（原本已收藏=%s）', async (favorited, calls) => {
  mockStatus.value = 'signedIn';
  api.getProductFavoriteStatus.mockResolvedValue({ favorited });
  api.removeFavoriteProduct.mockResolvedValue({});
  const view = await renderApp(<DishActions productId={7} />);
  await waitFor(() => expect(view.getByTestId('dish-favorite').props.accessibilityState?.disabled).not.toBe(true));
  await fireEvent.press(view.getByTestId('dish-favorite'));
  await waitFor(() => expect(favorited ? api.removeFavoriteProduct : api.addFavoriteProduct).toHaveBeenCalled());
  await waitFor(() => expect(tapFeedback).toHaveBeenCalledTimes(calls));
});
