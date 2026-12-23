/** 参与共享元素转场的页面在路由层包一层：告诉 reanimated 哪个页面在前台，没有它转场不会触发。 */
import * as React from 'react';
import { useIsFocused } from 'expo-router';
import { SharedTransitionBoundary } from 'react-native-reanimated';

export function SharedBoundary({ children }: { children: React.ReactNode }): React.ReactElement {
  return <SharedTransitionBoundary isActive={useIsFocused()}>{children}</SharedTransitionBoundary>;
}
