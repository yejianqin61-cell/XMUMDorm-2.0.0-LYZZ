import * as React from 'react';
import { userEvent, waitFor } from '@testing-library/react-native';

import { renderApp } from './helpers/renderApp';

jest.mock('expo-router', () => {
  const state = { pushed: [] as unknown[] };
  return { __state: state, useRouter: () => ({ push: (t: unknown) => state.pushed.push(t), back: () => undefined, canGoBack: () => false }) };
});
jest.mock('../../../shared/api/clubs', () => ({ listClubs: jest.fn(), listClubActivities: jest.fn() }));
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ status: 'signedIn', isSignedIn: true, handleAuthFailure: jest.fn() }) }));

const api = require('../../../shared/api/clubs') as { listClubs: jest.Mock; listClubActivities: jest.Mock };
const routerState = require('expo-router').__state as { pushed: unknown[] };
const { ClubDiscoveryScreen } = require('@/features/clubs/ClubScreens') as typeof import('@/features/clubs/ClubScreens');

const CLUB = { id: 7, name: 'Music Club', category: 'music', description: '', avatar: null, followers: 3, lastActiveAt: new Date(Date.now() - 2 * 86400000).toISOString(), viewer: { following: false } };

it('列表顶部横滑未结束的活动，社团行带最近动态时间', async () => {
  api.listClubs.mockResolvedValue({ list: [CLUB], page: 1, pageSize: 20, hasMore: false });
  api.listClubActivities.mockResolvedValue({ list: [
    { id: 1, title: 'Open mic', clubName: 'Music Club', status: 'upcoming', time: '2027-01-02T10:00:00Z' },
    { id: 2, title: 'Old show', clubName: 'Music Club', status: 'ended', time: '2026-01-02T10:00:00Z' },
  ] });
  const view = await renderApp(<ClubDiscoveryScreen />);

  await waitFor(() => expect(view.getByTestId('club-recent-1')).toBeTruthy());
  expect(view.queryByTestId('club-recent-2')).toBeNull();
  expect(view.getByText(/2 天前有动态/)).toBeTruthy();
  await userEvent.setup().press(view.getByTestId('club-recent-1'));
  expect(routerState.pushed).toEqual(['/clubs/activity/1']);
});
