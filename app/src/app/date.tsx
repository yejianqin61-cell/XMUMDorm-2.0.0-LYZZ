import * as React from 'react';
import { Redirect } from 'expo-router';
import { DateScreen } from '@/features/date/DateScreen';
import { DATING_ENABLED } from '@/features/date/enabled';

export default function Route(): React.ReactElement {
  // 旧通知、深链进来的也一并挡住
  return DATING_ENABLED ? <DateScreen /> : <Redirect href="/me" />;
}
