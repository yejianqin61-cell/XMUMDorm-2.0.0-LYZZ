/**
 * Pop —— 状态"点亮"时弹一下（点赞心跳，issue 164）。
 * 只在 `active` 由假变真时播放：首屏已点赞的内容不跳；系统减弱动态效果时不播。
 */
import * as React from 'react';
import { Animated } from 'react-native';

import { useTheme } from '@/design-system/theme';

export function Pop({ active, children }: { active: boolean; children: React.ReactNode }): React.ReactElement {
  const { reduceMotion } = useTheme();
  const scale = React.useRef(new Animated.Value(1)).current;
  const was = React.useRef(active);

  React.useEffect(() => {
    const turnedOn = active && !was.current;
    was.current = active;
    if (!turnedOn || reduceMotion) return;
    scale.setValue(0.7);
    const spring = Animated.spring(scale, { toValue: 1, friction: 3, useNativeDriver: true });
    spring.start();
    return () => {
      spring.stop();
      scale.setValue(1);
    };
  }, [active, reduceMotion, scale]);

  return <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>;
}
