/** ActionSheet（O05）iOS 版：系统动作菜单（iOS 26 起是液态玻璃）。约定同 `ActionSheet.tsx`（安卓）。 */
import * as React from 'react';
import { ActionSheetIOS } from 'react-native';

import { useTheme } from '@/design-system/theme';
import type { ActionSheetAction, ActionSheetProps } from './ActionSheet';

export type { ActionSheetAction, ActionSheetProps };

export function ActionSheet(props: ActionSheetProps): null {
  const { scheme } = useTheme();
  const latest = React.useRef({ props, scheme });
  React.useEffect(() => { latest.current = { props, scheme }; });

  React.useEffect(() => {
    if (!props.visible) return;
    const { title, actions, cancelLabel } = latest.current.props;
    const indexes = (match: (action: ActionSheetAction) => boolean | undefined): number[] => actions.flatMap((action, index) => (match(action) ? [index] : []));
    ActionSheetIOS.showActionSheetWithOptions({
      title,
      options: [...actions.map((action) => action.label), cancelLabel],
      cancelButtonIndex: actions.length,
      destructiveButtonIndex: indexes((action) => action.danger),
      disabledButtonIndices: indexes((action) => action.disabled),
      userInterfaceStyle: latest.current.scheme,
    }, (index) => {
      const picked = actions[index];
      if (picked) latest.current.props.onSelect(picked.key);
      else latest.current.props.onCancel();
    });
  }, [props.visible]);

  return null;
}
