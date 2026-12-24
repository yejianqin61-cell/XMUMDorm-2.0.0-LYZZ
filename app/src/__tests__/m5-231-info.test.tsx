import * as React from 'react';

import { renderApp } from './helpers/renderApp';
import { LevelRulesScreen } from '@/features/me/InfoScreens';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

it('等级说明来自与网页共用的规则', async () => {
  const view = await renderApp(<LevelRulesScreen />);
  expect(view.getByTestId('level-6')).toBeTruthy();
  expect(view.getByText('每日登录')).toBeTruthy();
});
