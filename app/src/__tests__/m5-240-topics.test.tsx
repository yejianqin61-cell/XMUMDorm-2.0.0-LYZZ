/** 热搜（issue 240，线框 2026-12-25）：榜单、话题页、发讨论、通知跳转。 */
import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';

import { resolveTarget } from '@/features/mailbox/targets';
import { TopicListScreen, TopicScreen } from '@/features/topics/TopicScreens';
import { getTrendingPosts, getTrendingTopicDetail, getTrendingTopics, likeTrendingPost } from '../../../shared/api/square';
import { renderApp } from './helpers/renderApp';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => true }),
  useFocusEffect: (effect: () => void) => jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));
let mockSignedIn = true;
jest.mock('@/features/auth/session', () => ({
  useSession: () => ({ isSignedIn: mockSignedIn, status: 'signedIn', handleAuthFailure: jest.fn() }),
}));
jest.mock('../../../shared/api/square', () => ({
  getTrendingTopics: jest.fn(), getTrendingTopicDetail: jest.fn(), getTrendingPosts: jest.fn(), likeTrendingPost: jest.fn(),
}));

const topic = { id: 4, title: '期末周图书馆延长开放', description: '', post_count: 128 };
const post = { id: 9, content: '三楼靠窗的位置早上八点就没了', like_count: 28, comment_count: 9, user_liked: false, author: { id: 2, name: '阿杰' } };

beforeEach(() => {
  jest.clearAllMocks();
  mockSignedIn = true;
  jest.mocked(getTrendingTopics).mockResolvedValue([topic]);
  jest.mocked(getTrendingTopicDetail).mockResolvedValue(topic);
  jest.mocked(getTrendingPosts).mockResolvedValue({ list: [post], hasMore: false });
});

it('榜单按名次列出话题，点开进话题页', async () => {
  const view = await renderApp(<TopicListScreen />);
  await waitFor(() => expect(view.getByTestId('topic-4')).toBeTruthy());
  expect(view.getByText('128 讨论')).toBeTruthy();
  await fireEvent.press(view.getByTestId('topic-4'));
  expect(mockPush).toHaveBeenCalledWith('/topics/4');
});

it('话题页显示讨论和作者名，「参与讨论」进发布页', async () => {
  const view = await renderApp(<TopicScreen topicId={4} />);
  await waitFor(() => expect(view.getByText(post.content)).toBeTruthy());
  expect(view.getByText('阿杰')).toBeTruthy();
  expect(view.getByTestId('topic-count')).toHaveTextContent('128 条讨论');
  await fireEvent.press(view.getByTestId('topic-join'));
  expect(mockPush).toHaveBeenCalledWith('/topics/4/new');
});

it('游客点「参与讨论」先弹登录，不进发布页', async () => {
  mockSignedIn = false;
  const view = await renderApp(<TopicScreen topicId={4} />);
  await waitFor(() => expect(view.getByTestId('topic-join')).toBeEnabled());
  await fireEvent.press(view.getByTestId('topic-join'));
  expect(view.getByTestId('login-sheet-login')).toBeTruthy();
  expect(mockPush).not.toHaveBeenCalled();
  expect(likeTrendingPost).not.toHaveBeenCalled();
});

it('热搜的点赞和评论通知能打开那条讨论', () => {
  expect(resolveTarget({ type: 'trending_post', id: 9, available: true } as never)).toEqual({ kind: 'route', href: '/topics/post/9' });
});
