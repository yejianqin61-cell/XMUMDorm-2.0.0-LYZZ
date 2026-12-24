import * as React from 'react';
import { useFocusEffect } from 'expo-router';

import { Screen } from '@/components/ui/Screen';
import { checkinKeepAlive } from './checkinKeepAlive';

/** `/system/checkin` 自己不画内容：聚焦时把常驻页亮出来，离开时收起 */
export function CheckinRoute(): React.ReactElement {
  useFocusEffect(React.useCallback(() => {
    checkinKeepAlive.show();
    return checkinKeepAlive.hide;
  }, []));
  return <Screen testID="screen-school-system-checkin" titleKey="screen.tools" bottomMode="own" />;
}
