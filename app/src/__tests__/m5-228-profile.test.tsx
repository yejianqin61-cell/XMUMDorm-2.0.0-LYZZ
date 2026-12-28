import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';

import { renderApp } from './helpers/renderApp';
import { UserProfileScreen } from '@/features/users/ProfileScreens';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/features/auth/session', () => ({ useSession: () => ({ isSignedIn: true, handleAuthFailure: jest.fn() }) }));
jest.mock('@/features/blocks/useViewerId', () => ({ useViewerId: () => 1 }));
const mockApi = { getProfile: jest.fn(), followUser: jest.fn() };
jest.mock('../../../shared/api/users', () => ({
  getProfile: (...args: unknown[]) => mockApi.getProfile(...args), followUser: (...args: unknown[]) => mockApi.followUser(...args),
  unfollowUser: jest.fn(), getUserRelations: jest.fn(), unblockUser: jest.fn(), blockUser: jest.fn(),
}));

const raw = {
  user: { id: 7, username: 'ming', nickname: '阿明', dorm_id: 'DORM-AB', level: 4 }, campus_identity: { college: '信息科学', grade: '2025' },
  posts: [{ id: 3, content: '<p>插座修好了</p>', like_count: 2, comment_count: 1 }], stats: { post_count: 1, follower_count: 5, following_count: 2 },
  viewer: { is_following: false }, hasMore: false, is_blocked: false,
};

it('显示资料与帖子，关注后按服务端返回更新', async () => {
  mockApi.getProfile.mockResolvedValue(raw);
  mockApi.followUser.mockResolvedValue({ following: true, follower_count: 6 });
  const view = await renderApp(<UserProfileScreen userId="7" />);
  await waitFor(() => expect(view.getByTestId('profile-post-3')).toBeTruthy());
  expect(view.getByText('插座修好了')).toBeTruthy();
  await fireEvent.press(view.getByTestId('profile-follow'));
  await waitFor(() => expect(view.getByText('已关注')).toBeTruthy());
  expect(mockApi.followUser).toHaveBeenCalledWith(7);
  expect(view.getByText('6')).toBeTruthy();
});
