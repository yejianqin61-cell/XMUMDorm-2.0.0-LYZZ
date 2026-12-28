import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { renderApp } from './helpers/renderApp';
import { NewsDetailScreen, NewsListScreen, newsMarkdown } from '@/features/campus-news/NewsScreens';
import { getCampusNews, listCampusNews } from '../../../shared/api/campusNews';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn(), canGoBack: () => false }) }));
jest.mock('../../../shared/api/campusNews', () => ({ listCampusNews: jest.fn(), getCampusNews: jest.fn() }));

const list = listCampusNews as jest.Mock;
const detail = getCampusNews as jest.Mock;
const row = { id: '7', title: 'Public lecture', content: 'Sign up: https://xmu.edu.my/talk', category: 'lecture', publishedAt: '2026-12-24T08:00:00Z' };

beforeEach(() => { list.mockReset(); detail.mockReset(); mockPush.mockReset(); });

it('lists published news, opens one and filters by category', async () => {
  list.mockResolvedValue({ items: [row], total: 1 });
  const view = await renderApp(<NewsListScreen />);
  await waitFor(() => expect(view.getByTestId('news-row-7')).toBeTruthy());
  await fireEvent.press(view.getByTestId('news-row-7'));
  expect(mockPush).toHaveBeenCalledWith('/news/7');
  await fireEvent.press(view.getByTestId('top-tab-competition'));
  await waitFor(() => expect(list).toHaveBeenLastCalledWith({ page: 1, category: 'competition' }));
});

it('shows the article as plain paragraphs with tappable links', async () => {
  detail.mockResolvedValue(row);
  const view = await renderApp(<NewsDetailScreen newsId="7" />);
  await waitFor(() => expect(view.getByText('Public lecture')).toBeTruthy());
  expect(view.getByTestId('news-body')).toBeTruthy();
  expect(newsMarkdown('# not a heading https://x.my/a_b')).toBe('\\# not a heading [https://x.my/a_b](https://x.my/a_b)');
});

it('offers sign-in when the session is missing', async () => {
  detail.mockRejectedValue(Object.assign(new Error('401'), { status: 401 }));
  const view = await renderApp(<NewsDetailScreen newsId="7" />);
  await waitFor(() => expect(view.getByTestId('news-detail-error')).toBeTruthy());
});
