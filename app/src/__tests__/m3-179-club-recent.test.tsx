import * as React from 'react';
import { fireEvent, userEvent, waitFor } from '@testing-library/react-native';

import { renderApp } from './helpers/renderApp';

jest.mock('expo-router', () => {
  const state = { pushed: [] as unknown[] };
  return { __state: state, useRouter: () => ({ push: (t: unknown) => state.pushed.push(t), back: () => undefined, canGoBack: () => false }) };
});
jest.mock('../../../shared/api/clubs', () => ({ listClubs: jest.fn(), listClubActivities: jest.fn(), listMyClubs: jest.fn(), getClubFeed: jest.fn() }));
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ status: 'signedIn', isSignedIn: true, handleAuthFailure: jest.fn() }) }));

const api = require('../../../shared/api/clubs') as { listClubs: jest.Mock; listClubActivities: jest.Mock; listMyClubs: jest.Mock; getClubFeed: jest.Mock };
const routerState = require('expo-router').__state as { pushed: unknown[] };
const { ClubDiscoveryScreen } = require('@/features/clubs/ClubScreens') as typeof import('@/features/clubs/ClubScreens');

const CLUB = { id: 7, name: 'Music Club', category: 'music', description: '', avatar: null, followers: 3, lastActiveAt: new Date(Date.now() - 2 * 86400000).toISOString(), viewer: { following: false } };

beforeEach(() => {
  routerState.pushed.length = 0;
  api.listMyClubs.mockResolvedValue({ list: [{ id: 7, name: 'Music Club' }], followed: [{ id: 7, name: 'Music Club' }, { id: 8, name: 'Choir' }] });
  api.getClubFeed.mockResolvedValue({ list: [
    { type: 'post', id: 3, clubId: 7, clubName: 'Music Club', title: 'Meet', summary: 'Meet in hall A', images: [], stats: { likes: 2 } },
    { type: 'activity', id: 3, clubId: 7, clubName: 'Music Club', title: 'Open mic', status: 'upcoming', time: '2027-01-02T10:00:00Z' },
  ], hasMore: false });
  api.listClubActivities.mockResolvedValue({ list: [{ id: 1, title: 'Open mic', clubName: 'Music Club', status: 'upcoming', time: '2027-01-02T10:00:00Z' }], hasMore: false });
  api.listClubs.mockResolvedValue({ list: [CLUB], page: 1, pageSize: 20, hasMore: false });
});

it('首页：我加入和关注的社团排一排（不重复），默认看动态流', async () => {
  const view = await renderApp(<ClubDiscoveryScreen />);
  await waitFor(() => expect(view.getByTestId('club-feed-post-3')).toBeTruthy());
  expect(view.getByTestId('club-feed-activity-3')).toBeTruthy();
  expect(view.getByTestId('club-mine-7')).toBeTruthy();
  expect(view.getByTestId('club-mine-8')).toBeTruthy();
  expect(api.listMyClubs).toHaveBeenCalledWith({ include: 'followed' });
  await userEvent.setup().press(view.getByTestId('club-mine-8'));
  expect(routerState.pushed).toEqual(['/clubs/8']);
});

it('活动页签进活动详情；全部社团行带最近动态时间', async () => {
  const view = await renderApp(<ClubDiscoveryScreen />);
  await fireEvent.press(view.getByTestId('club-home-tabs-activities'));
  await waitFor(() => expect(view.getByTestId('club-activity-card-1')).toBeTruthy());
  await userEvent.setup().press(view.getByTestId('club-activity-card-1'));
  expect(routerState.pushed).toEqual(['/clubs/activity/1']);
  await fireEvent.press(view.getByTestId('club-home-tabs-all'));
  await waitFor(() => expect(view.getByText(/日有动态/)).toBeTruthy());
});
