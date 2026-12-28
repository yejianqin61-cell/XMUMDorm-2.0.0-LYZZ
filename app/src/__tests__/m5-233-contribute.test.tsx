import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';

import { renderApp } from './helpers/renderApp';
import { ContributeScreen } from '@/features/contribute/ContributeScreen';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ isSignedIn: false }) }));
jest.mock('../../../shared/api/contribute', () => ({
  getContributeLeaderboard: jest.fn(async () => ({ range: '30d', list: [{ rank: 1, user: { id: 3, name: '小雨', avatar: null }, points: 52, contributions: 4 }] })),
  getDeveloperLeaderboard: jest.fn(async () => ({ range: 'all', repo_url: 'https://github.com/a/b', list: [{ rank: 1, login: 'octo', avatar: null, commits: 12 }] })),
  getMyContribution: jest.fn(),
}));

it('游客看得到两个榜；切到开发贡献显示提交数', async () => {
  const view = await renderApp(<ContributeScreen />);
  await waitFor(() => expect(view.getByTestId('contribute-row-3')).toBeTruthy());
  expect(view.getByTestId('contribute-sign-in')).toBeTruthy();
  await fireEvent.press(view.getByText('开发贡献'));
  await waitFor(() => expect(view.getByTestId('contribute-dev-octo')).toBeTruthy());
  expect(view.getByText('12 次提交')).toBeTruthy();
});
