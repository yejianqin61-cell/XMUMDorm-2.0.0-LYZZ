import * as React from 'react';
import { fireEvent } from '@testing-library/react-native';

import { renderApp } from './helpers/renderApp';
import { PublishMedia } from '@/features/publish/PublishMedia';

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));

const image = (name: string) => ({ uri: `file:///${name}.jpg`, name: `${name}.jpg`, type: 'image/jpeg', size: 1 });

describe('issue 220 · 多图排序', () => {
  it('第一张没有「前移」；点第二张的「前移」与第一张交换', async () => {
    const onChange = jest.fn();
    const view = await renderApp(
      <PublishMedia value={[image('a'), image('b')]} onChange={onChange} disabled={false} max={4} allowGif={false} />
    );
    expect(view.queryByTestId('publish-image-0-earlier')).toBeNull();
    fireEvent.press(view.getByTestId('publish-image-1-earlier'));
    expect(onChange).toHaveBeenCalledWith([image('b'), image('a')]);
  });
});
