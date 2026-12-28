/** 深链 `/publish` → 发布中心（发布不占底栏格，这里只做重定向）。 */
import * as React from 'react';
import { Redirect } from 'expo-router';

export default function PublishIndex(): React.ReactElement {
  return <Redirect href="/publish-center" />;
}
