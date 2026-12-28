/** 发树洞页（线框 2026-12-25）：无标题、一次多选、拖动排序、话题下拉。 */
import * as React from 'react';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';

import { dropIndex, moveItem } from '@/features/publish/ComposeImages';
import { pickImages } from '@/features/publish/pickImages';
import { TopicField } from '@/features/publish/TopicField';
import { renderApp } from './helpers/renderApp';

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));

const asset = (name: string, extra: object = {}) => ({ uri: `file:///${name}`, mimeType: 'image/jpeg', fileSize: 100, ...extra });

it('系统多选：一次带回多张，超大或格式不对的计数告知', async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: false, assets: [
    asset('a'), asset('b', { fileSize: 9 * 1024 * 1024 }), asset('c', { mimeType: 'image/heic' }), asset('d'),
  ] } as never);
  const picked = await pickImages(9);
  expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(expect.objectContaining({ allowsMultipleSelection: true, selectionLimit: 9 }));
  expect(picked.images.map((image) => image.uri)).toEqual(['file:///a', 'file:///d']);
  expect(picked.rejected).toBe(2);
});

it('拖动落点按三列换算，越界收回到最后一张', () => {
  expect(dropIndex(0, 110, 0, 100, 5)).toBe(1);
  expect(dropIndex(1, 0, 105, 100, 5)).toBe(4);
  expect(dropIndex(4, 900, 900, 100, 5)).toBe(4);
  expect(dropIndex(3, -500, -500, 100, 5)).toBe(0);
  expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
});

it('话题收在下拉里，勾选最多 3 个', async () => {
  const onChange = jest.fn();
  const options = [1, 2, 3, 4].map((id) => ({ value: String(id), label: `话题${id}` }));
  const view = await renderApp(<TopicField value={['1', '2', '3']} onChange={onChange} options={options} onSearch={jest.fn()} createTopic={jest.fn()} testID="topics" />, { inScreen: true });
  expect(view.getByTestId('topics-chosen')).toHaveTextContent('话题1、话题2、话题3');
  expect(view.queryByTestId('topics-option-1')).toBeNull();
  await act(async () => { fireEvent.press(view.getByTestId('topics')); });
  await waitFor(() => expect(view.getByTestId('topics-option-4')).toBeTruthy());
  await act(async () => { fireEvent.press(view.getByTestId('topics-option-4')); });
  expect(onChange).toHaveBeenLastCalledWith(['1', '2', '3']);
  await act(async () => { fireEvent.press(view.getByTestId('topics-option-1')); });
  expect(onChange).toHaveBeenLastCalledWith(['2', '3']);
});
