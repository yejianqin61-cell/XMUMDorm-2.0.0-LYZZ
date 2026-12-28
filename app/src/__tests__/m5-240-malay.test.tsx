/** 马来语（issue 240）：题目来自网页同一套课程；答题、扣机会、结算。 */
import * as React from 'react';
import { act, fireEvent, waitFor } from '@testing-library/react-native';

import { audioUrl } from '@/features/malay/audio';
import { LessonScreen, loadLesson } from '@/features/malay/LessonScreen';
import { MalayScreen } from '@/features/malay/MalayScreen';
import { resetMalayStore } from '@/features/malay/store';
import { UNITS } from '../../../shared/malay/data/course';
import { vTextOf } from '../../../shared/malay/engine/merge';
import { renderApp } from './helpers/renderApp';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn(), canGoBack: () => true }) }));
jest.mock('expo-audio', () => ({ createAudioPlayer: () => ({ replace: jest.fn(), play: jest.fn() }) }));

beforeEach(() => { resetMalayStore(); mockPush.mockReset(); });

const first = loadLesson('u1-0', null)!;

it('首页列出单元，只有第一单元能进，「继续学习」进第一节', async () => {
  const view = await renderApp(<MalayScreen />);
  await waitFor(() => expect(view.getByTestId('malay-unit-u1')).toBeTruthy());
  expect(view.getByTestId('malay-unit-u2').props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(view.getByTestId('malay-continue'));
  expect(mockPush).toHaveBeenCalledWith('/tools/malay/lesson?id=u1-0');
});

it('答错扣一次机会并给出正确答案', async () => {
  const view = await renderApp(<LessonScreen lessonId="u1-0" />);
  await waitFor(() => expect(view.getByTestId('malay-primary')).toBeTruthy());
  expect(view.getByTestId('malay-hearts')).toHaveTextContent('5 次机会');
  // 导读、语法各点一次继续
  await act(async () => { fireEvent.press(view.getByTestId('malay-primary')); });
  await act(async () => { fireEvent.press(view.getByTestId('malay-primary')); });
  const step = first.steps[2];
  const meaning = vTextOf((UNITS as { id: string }[])[0], step.ms!, false) as string;
  expect(view.getByTestId('malay-question')).toHaveTextContent(`「${meaning}」用马来语怎么说？`);
  const wrong = step.opts!.findIndex((_, i) => i !== step.a);
  await act(async () => { fireEvent.press(view.getByTestId(`malay-option-${wrong}`)); });
  expect(view.getByTestId('malay-verdict')).toHaveTextContent(`正确答案：${step.ms}`);
  expect(view.getByTestId('malay-hearts')).toHaveTextContent('4 次机会');
});

it('没解锁的课打不开', async () => {
  const view = await renderApp(<LessonScreen lessonId="u3-1" />);
  await waitFor(() => expect(view.getByText('这节课还没解锁')).toBeTruthy());
});

it('每个单词和例句都有录音地址', () => {
  for (const unit of UNITS as { vocab: { ms: string }[]; sentences: { ms: string }[] }[]) {
    for (const item of [...unit.vocab, ...unit.sentences]) expect(audioUrl(item.ms)).toMatch(/^https:\/\/www\.xmumdorm\.com\/malay\/audio\/.+\.mp3$/);
  }
});
