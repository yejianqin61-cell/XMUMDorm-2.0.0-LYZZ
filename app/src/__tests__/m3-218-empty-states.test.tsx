import * as React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { renderApp } from './helpers/renderApp';
import { MyClubsScreen } from '@/features/clubs/ClubScreens';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), canGoBack: () => false }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: jest.fn(),
}));
jest.mock('../../../shared/api/clubs', () => ({
  ...jest.requireActual('../../../shared/api/clubs'),
  listMyClubs: jest.fn(async () => ({ list: [] })),
}));

it('我的社团空态给插图位和「发现社团」这个下一步', async () => {
  const view = await renderApp(<MyClubsScreen />);
  await waitFor(() => expect(view.getByTestId('my-clubs-empty-art')).toBeTruthy());
  fireEvent.press(view.getByText('发现社团'));
  expect(mockPush).toHaveBeenCalledWith('/clubs');
});
