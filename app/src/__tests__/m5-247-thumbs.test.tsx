import * as React from 'react';
import { fireEvent } from '@testing-library/react-native';

import { renderApp } from './helpers/renderApp';
import { TreeholeMedia } from '@/features/campus/TreeholeMedia';

it('信息流先用缩略图，缩略图加载失败换原图', async () => {
  const view = await renderApp(<TreeholeMedia postId={7} urls={['https://x/full.webp']} thumbs={['https://x/thumb.webp']} mode="feed" />);
  const image = () => view.getByTestId('treehole-media-feed-image');
  const uri = () => { const source = image().props.source; return (Array.isArray(source) ? source[0] : source).uri; };
  expect(uri()).toBe('https://x/thumb.webp');
  await fireEvent(image(), 'error', { nativeEvent: { error: 'x' } });
  expect(uri()).toBe('https://x/full.webp');
});
