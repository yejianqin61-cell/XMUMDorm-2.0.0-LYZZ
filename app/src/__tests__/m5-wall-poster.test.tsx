/** 万能墙文字图（所有者 2026-12-25 确认的样稿）：排版、旧帖回退、保存。 */
import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';

import { WallPosterDetail } from '@/features/campus/WallPosterDetail';
import { WallPostCard } from '@/features/campus/WallPostCard';
import { wallPosterPages, wallPosterStyle } from '@/features/campus/wallPosterLayout';
import { WALL_TEMPLATE_IDS, WALL_TEMPLATES } from '@/features/campus/wallPosterTemplates';
import { textWidth, wrapLine } from '@/features/campus/wallPosterText';
import { renderApp } from './helpers/renderApp';

const mockCapture = jest.fn(async () => '/tmp/poster.png');
const mockAlbum = { getWritePermission: jest.fn(), requestWritePermission: jest.fn(), writeImage: jest.fn() };
jest.mock('react-native-view-shot', () => ({ captureRef: () => mockCapture() }));
const mockToast = jest.fn();
jest.mock('@/components/ui/Toast', () => ({ ...jest.requireActual('@/components/ui/Toast'), useToast: () => ({ show: mockToast }) }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
jest.mock('@/shared/mediaLibrary', () => ({ createAlbumWriter: () => mockAlbum }));

const style = (layoutId: (typeof WALL_TEMPLATE_IDS)[number]) => ({ version: 2 as const, layoutId, colorId: WALL_TEMPLATES[layoutId][0] });
const squeeze = (text: string) => text.replace(/\s/g, '');

beforeEach(() => jest.clearAllMocks());

it('断行：英文按词，中文按字，标点不放行首，长网址硬断', () => {
  expect(wrapLine('hello brave new world', 6)).toEqual(['hello brave', 'new world']);
  expect(wrapLine('今天天气很好。明天', 6)).toEqual(['今天天气很', '好。明天']);
  const url = wrapLine('https://www.example.com/a/very/long/path', 5);
  expect(url.length).toBeGreaterThan(1);
  expect(url.join('')).toBe('https://www.example.com/a/very/long/path');
});

it.each(WALL_TEMPLATE_IDS)('%s：长短文字都不丢字、不超宽，长文自动分页', (layoutId) => {
  for (const content of ['好', '考完最后一科\n走出 A4 的时候\n天刚好黑了', '图书馆 library，几点关门？'.repeat(60), 'a\n'.repeat(499) + 'b']) {
    const { size, pages } = wallPosterPages(content, style(layoutId));
    expect(squeeze(pages.flat().join(''))).toBe(squeeze(content));
    for (const line of pages.flat()) expect(textWidth(line) * size).toBeLessThanOrEqual(0.85);
  }
  expect(wallPosterPages('好', style(layoutId)).pages).toHaveLength(1);
  expect(wallPosterPages('图书馆几点关门？'.repeat(120), style(layoutId)).pages.length).toBeGreaterThan(1);
});

it('字少用大字，字多才缩小', () => {
  const short = wallPosterPages('晚安', style('big')).size;
  expect(short).toBeGreaterThan(wallPosterPages('今天的晚霞很好看。'.repeat(8), style('big')).size);
});

it('没有样式或只有旧样式的帖子，按编号固定分到一种新样式', () => {
  expect(wallPosterStyle(37)).toEqual(wallPosterStyle(37, { version: 2, layoutId: 'natural', colorId: 'mist' }));
  const used = new Set(Array.from({ length: 40 }, (_, id) => wallPosterStyle(id + 1).layoutId));
  expect(used.size).toBe(WALL_TEMPLATE_IDS.length);
});

it('多页帖子在列表里标页数，读屏念全文', async () => {
  const content = '图书馆几点关门？'.repeat(120);
  const view = await renderApp(<WallPostCard post={{ id: 3, content, poster_style: style('big') }} width={160} onOpen={jest.fn()} onLike={jest.fn()} />);
  expect(view.getByTestId('campus-row-3').props.accessibilityLabel).toBe(content);
  expect(view.getByText(/^1\/\d+$/)).toBeTruthy();
});

it('保存：有权限时逐页存进相册，没权限时说明去哪里打开', async () => {
  mockAlbum.getWritePermission.mockResolvedValue({ granted: true, canAskAgain: true });
  const view = await renderApp(<WallPosterDetail id={3} content="晚安" savedStyle={style('memo')} />);
  await fireEvent.press(view.getByTestId('wall-poster-save'));
  await waitFor(() => expect(mockAlbum.writeImage).toHaveBeenCalledWith('file:///tmp/poster.png'));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith({ message: '已存到相册', tone: 'success' }));

  mockAlbum.getWritePermission.mockResolvedValue({ granted: false, canAskAgain: false });
  await fireEvent.press(view.getByTestId('wall-poster-save'));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith({ message: '没有相册权限，请到系统设置里打开', tone: 'danger' }));
  expect(mockAlbum.requestWritePermission).not.toHaveBeenCalled();
  expect(mockAlbum.writeImage).toHaveBeenCalledTimes(1);
});
