/** issue 164：列表图 → 详情大图。详情加载中就要有首图，且从别处进来不能串图。 */
import * as React from 'react';
import { Text } from 'react-native';

import { DetailScreen, type DetailScreenProps } from '@/proto/P3/DetailScreen';
import { rememberShared, sharedFor } from '@/components/ui/SharedImage';
import { renderApp } from './helpers/renderApp';

const base = {
  testID: 'd', title: '台灯', author: { kind: 'anonymous' }, interactions: {}, body: <Text>正文</Text>, state: 'loading',
  labels: { back: '', like: '', favorite: '', comment: '', report: '', countPlaceholder: '', anonymous: '匿名', comments: {}, commentsEnd: '', commentsRetry: '' },
} as unknown as DetailScreenProps;

it('只对刚点开的那一条给出首图', () => {
  rememberShared('market-1', ['a.jpg'], '台灯');
  expect(sharedFor('market-1')).toMatchObject({ uris: ['a.jpg'], name: '台灯' });
  expect(sharedFor('market-2').uris).toEqual([]);
});

it('加载中有首图就先出图，不提前露出正文', async () => {
  const view = await renderApp(<DetailScreen {...base} hero={<Text>首图</Text>} />);
  expect(view.getByText('首图')).toBeTruthy();
  expect(view.getByTestId('d-loading')).toBeTruthy();
  expect(view.queryByText('正文')).toBeNull();
});
